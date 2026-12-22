/**
 * Ibrahim RUM — docs/ANALYTICS.md R1. Real-user monitoring for an application deployed on
 * Ibrahim: page views (including SPA navigations), errors, Web Vitals, slow requests,
 * actions and identify(), batched to the RUM ingest.
 *
 * SOURCE. The served file is `public/rum/rum.js`, minified from this one by
 * `npm run build:rum` — edit here, then rebuild (a test fails when the two drift).
 *
 *   <script src="https://<ibrahim>/rum/rum.js"></script>
 *   <script>
 *     Rum.init({
 *       key: "rum_…",                                   // public, origin-bound
 *       endpoint: "https://<ingest>/api/v1/rum/v1/events", // or "/_rum" behind your own proxy
 *       env: "production",
 *       version: "1.4.0",                                // the release you deployed
 *       sampleRate: 1,                                   // 0–1, decided once per session
 *       traceOrigins: ["https://api.example.com"],       // origins that get `traceparent`
 *     });
 *   </script>
 *
 * Backend trace of the page itself (R3): have the server that renders the HTML answer with
 *   Server-Timing: traceparent;desc="00-<trace id>-<span id>-01"
 * and the page view and its Web Vitals carry that trace. Requests to `traceOrigins` carry a
 * `traceparent` header of their own — their CORS must allow it.
 *
 * or, with no second script: <script src=".../rum.js" data-key="rum_…" data-endpoint="…"
 * data-env="production" data-version="1.4.0"></script>
 *
 * Privacy (§5.1): nothing persistent. The session lives in sessionStorage — one tab, gone
 * when the tab closes — and this file never touches local storage or cookies. Page URLs
 * leave without their fragment and without any query value outside `queryAllowList`
 * (default `utm_*`); request and response bodies are never read. The server scrubs again.
 *
 * Session replay (R4) is the SERVER's decision: the application's Real users → Install page
 * turns it on and sets the rates. This file asks `GET <endpoint root>/config` once per
 * session and, only when this session is drawn into a replay sample, loads `rum-replay.js`
 * from beside itself (or `replayScript`). `replay: false` / `data-replay="off"` opts a page
 * out. With replay off nothing is loaded and nothing is recorded.
 *
 * If your visitors need consent for monitoring, load this script only after they give it.
 * `Rum.consent()` is reserved for a later consent mode and does nothing yet.
 */
(function (w, d) {
  "use strict";
  if (!w || (w.Rum && w.Rum.v)) return;

  var VERSION = "1.2.0";
  var STORE = "_ibr_rum";
  var IDLE_MS = 30 * 60e3; // §5.3: new session after 30 min idle …
  var MAX_AGE_MS = 4 * 3600e3; // … or 4 h in total
  var BATCH = 50; // events per request (server allows 200)
  var BYTES = 60000; // under the 64 KB sendBeacon / server ceiling
  var QUEUE_MAX = 500; // offline queue cap, in memory only
  var FLUSH_MS = 5000;
  var ERRORS_PER_VIEW = 25;

  var cfg = null;
  var url = "";
  var base = "";
  var session = null;
  var memory = null; // where the session lives when sessionStorage is unavailable
  var queue = [];
  var timer = 0;
  var retryAt = 0;
  var backoff = 0;
  var disabled = false;
  var view = null;
  var errors = 0;
  var navT = null; // the backend trace of the HTML response (R3), for the hard navigation only
  var nav = w.navigator || {};
  var perf = w.performance;
  var origFetch = w.fetch;
  var me = d && d.currentScript; // only defined while this file is being evaluated
  var mySrc = (me && me.src) || "";
  var root = ""; // the endpoint without `/events`: `/config` and `/replay` live beside it
  var key = "";
  var rp = null; // the replay add-on's handle, once loaded

  // ---- ids ------------------------------------------------------------------------------

  function hex(bytes) {
    var a = new Uint8Array(bytes);
    w.crypto.getRandomValues(a);
    var s = "";
    for (var i = 0; i < a.length; i++) s += (a[i] < 16 ? "0" : "") + a[i].toString(16);
    return s;
  }

  /** UUID v7: 48-bit ms timestamp, then random — sortable, and the server's dedup key */
  function uuid7() {
    var t = ("000000000000" + Date.now().toString(16)).slice(-12);
    var r = hex(10);
    return (
      t.slice(0, 8) + "-" + t.slice(8) + "-7" + r.slice(0, 3) + "-" +
      ((parseInt(r[3], 16) & 3) | 8).toString(16) + r.slice(4, 7) + "-" + r.slice(7, 19)
    );
  }

  // ---- session (sessionStorage only) ----------------------------------------------------

  function load() {
    try {
      return JSON.parse(w.sessionStorage.getItem(STORE) || "null") || memory;
    } catch (e) {
      return memory;
    }
  }

  function save(s) {
    memory = s;
    try {
      w.sessionStorage.setItem(STORE, JSON.stringify(s));
    } catch (e) {
      /* private mode, quota — the in-memory copy carries this page */
    }
  }

  /** The live session, rotated per §5.3; sampling is decided once per session (§7.2). */
  function getSession() {
    var t = Date.now();
    var s = session || load();
    if (!s || !s.id || t - s.last > IDLE_MS || t - s.start > MAX_AGE_MS) {
      if (session && queue.length) flush(); // the old session's events leave under its id
      s = { id: hex(16), start: t, last: t, on: Math.random() < cfg.sampleRate, user: s && s.user };
    }
    s.last = t;
    session = s;
    save(s);
    return s;
  }

  // ---- URLs -----------------------------------------------------------------------------

  function allowed(name) {
    var k = name.toLowerCase();
    for (var i = 0; i < cfg.queryAllowList.length; i++) {
      var r = String(cfg.queryAllowList[i]).toLowerCase();
      if (r.charAt(r.length - 1) === "*" ? k.indexOf(r.slice(0, -1)) === 0 : k === r) return true;
    }
    return false;
  }

  /** absolute, no fragment, only allow-listed query keys */
  function clean(raw) {
    var u;
    try {
      u = new URL(raw, w.location.href);
    } catch (e) {
      return "";
    }
    var kept = [];
    u.searchParams.forEach(function (v, k) {
      if (allowed(k)) kept.push(encodeURIComponent(k) + "=" + encodeURIComponent(v));
    });
    return u.origin + u.pathname + (kept.length ? "?" + kept.join("&") : "");
  }

  function pageCtx() {
    var p = { url: clean(w.location.href) };
    if (cfg.route) {
      try {
        var r = cfg.route(w.location);
        if (r) p.route = String(r);
      } catch (e) {
        /* the app's router helper failed — the path is still there */
      }
    }
    return p;
  }

  // ---- queue + transport ----------------------------------------------------------------

  function push(type, f) {
    if (disabled || !cfg) return;
    var s = getSession();
    if (!s.on) return;
    var e = f || {};
    e.id = uuid7();
    e.type = type;
    e.ts = Date.now();
    if (!e.page && view) e.page = view.page;
    if (s.user) e.user = { id: s.user };
    queue.push(e);
    if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
    if (queue.length >= BATCH) flush();
    else if (!timer) timer = setTimeout(flush, FLUSH_MS);
  }

  function body(events) {
    var b = { session: { id: session.id }, app: { env: cfg.env, version: cfg.version }, events: events };
    if (session.r && session.r.a) b.session.replay = true;
    if (nav.webdriver) b.context = { webdriver: true };
    return JSON.stringify(b);
  }

  /** split into requests the server and sendBeacon both accept */
  function chunks(events) {
    var out = [];
    var cur = [];
    var size = 0;
    for (var i = 0; i < events.length; i++) {
      var n = JSON.stringify(events[i]).length + 1;
      if (cur.length && (cur.length >= BATCH || size + n > BYTES)) {
        out.push(cur);
        cur = [];
        size = 0;
      }
      if (n > BYTES) continue; // one event bigger than a request is never sendable
      cur.push(events[i]);
      size += n;
    }
    if (cur.length) out.push(cur);
    return out;
  }

  /**
   * `exit` = the page is going away: sendBeacon first (the browser finishes it after the
   * page is gone), then fetch with keepalive. Otherwise fetch, with backoff on failure.
   */
  function flush(exit) {
    clearTimeout(timer);
    timer = 0;
    if (!queue.length || disabled || !session) return;
    if (!exit && Date.now() < retryAt) {
      timer = setTimeout(flush, retryAt - Date.now());
      return;
    }
    var all = queue;
    queue = [];
    var parts = chunks(all);
    for (var i = 0; i < parts.length; i++) send(parts[i], exit);
  }

  function send(events, exit) {
    var data = body(events);
    if (exit && nav.sendBeacon) {
      try {
        // a string is sent as text/plain — the one type that needs no CORS preflight
        if (nav.sendBeacon(url, data)) return;
      } catch (e) {
        /* fall through to fetch */
      }
    }
    if (!origFetch) return;
    try {
      origFetch(url, {
        method: "POST",
        body: data,
        keepalive: true,
        credentials: "omit",
        headers: { "content-type": "text/plain" },
      }).then(
        function (r) {
          if (r.status === 401 || r.status === 403) disabled = true; // revoked key / origin not allowed
          else if (r.status === 429 || r.status >= 500) retry(events, r.headers.get("retry-after"));
          else backoff = 0;
        },
        function () {
          retry(events);
        }
      );
    } catch (e) {
      retry(events);
    }
  }

  function retry(events, after) {
    backoff = Math.min(backoff ? backoff * 2 : 2000, 60000);
    var wait = after && +after > 0 ? +after * 1000 : backoff;
    retryAt = Date.now() + wait;
    queue = events.concat(queue);
    if (queue.length > QUEUE_MAX) queue.splice(0, queue.length - QUEUE_MAX);
    clearTimeout(timer);
    timer = setTimeout(flush, wait);
  }

  // ---- views ----------------------------------------------------------------------------

  function startView(first) {
    view = { page: pageCtx(), start: Date.now() };
    errors = 0;
    var p = { url: view.page.url };
    if (view.page.route) p.route = view.page.route;
    if (first && d.referrer) p.referrer = d.referrer;
    push("page_view", first && navT ? { page: p, trace: navT } : { page: p });
  }

  function endView() {
    if (!view) return;
    push("view_end", { page: view.page, view: { duration_ms: Date.now() - view.start } });
    view = null;
  }

  function onRoute() {
    if (view && clean(w.location.href) === view.page.url) return; // a hash or filtered query change
    endView();
    startView(false);
  }

  // ---- errors ---------------------------------------------------------------------------

  function error(e, msg, source, props) {
    if (errors++ >= ERRORS_PER_VIEW) return;
    var err = { message: String(msg || (e && e.message) || "Error").slice(0, 2000), source: source };
    if (e && e.name) err.type = String(e.name);
    if (e && e.stack) err.stack = String(e.stack).slice(0, 16000);
    if (rp && rp.onError) rp.onError(); // on-error replay: upload the last minute
    push("error", props ? { error: err, props: props } : { error: err });
  }

  // ---- Web Vitals (PerformanceObserver; the web-vitals thresholds) ----------------------

  var LIMITS = { LCP: [2500, 4000], INP: [200, 500], CLS: [0.1, 0.25], FCP: [1800, 3000], TTFB: [800, 1800] };

  function vitals() {
    if (!w.PerformanceObserver || !perf) return;
    var page = view && view.page;
    var observers = [];
    var lcp = 0;
    var fcp = 0;
    var cls = 0;
    var win = 0;
    var winStart = 0;
    var winLast = 0;
    var clsSeen = false;
    var inter = {};
    var done = false;
    var nav0 = perf.getEntriesByType && perf.getEntriesByType("navigation")[0];
    var act = (nav0 && nav0.activationStart) || 0; // prerendered pages count from activation

    function watch(type, cb, extra) {
      try {
        var o = new w.PerformanceObserver(function (l) {
          l.getEntries().forEach(cb);
        });
        var opts = { type: type, buffered: true };
        for (var k in extra) opts[k] = extra[k];
        o.observe(opts);
        observers.push([o, cb]);
      } catch (e) {
        /* entry type unsupported in this browser */
      }
    }

    watch("paint", function (e) {
      if (e.name === "first-contentful-paint") fcp = Math.max(0, e.startTime - act);
    });
    watch("largest-contentful-paint", function (e) {
      lcp = Math.max(0, e.startTime - act);
    });
    watch("layout-shift", function (e) {
      clsSeen = true;
      if (e.hadRecentInput) return;
      // session windows: < 1 s apart, ≤ 5 s long; CLS is the largest window
      if (win && e.startTime - winLast < 1000 && e.startTime - winStart < 5000) win += e.value;
      else {
        win = e.value;
        winStart = e.startTime;
      }
      winLast = e.startTime;
      if (win > cls) cls = win;
    });
    function interaction(e) {
      if (e.interactionId) inter[e.interactionId] = Math.max(inter[e.interactionId] || 0, e.duration);
    }
    watch("event", interaction, { durationThreshold: 40 });
    watch("first-input", interaction);

    function report(name, value) {
      var r = LIMITS[name];
      value = name === "CLS" ? Math.round(value * 10000) / 10000 : Math.round(value);
      var f = {
        page: page,
        vital: { name: name, value: value, rating: value <= r[0] ? "good" : value <= r[1] ? "needs-improvement" : "poor" },
      };
      if (navT) f.trace = navT; // vitals describe the hard navigation, so they share its trace
      push("vital", f);
    }

    /** once, at the first hide: the values are final for a hard navigation */
    return function () {
      if (done) return;
      done = true;
      for (var i = 0; i < observers.length; i++) {
        try {
          observers[i][0].takeRecords().forEach(observers[i][1]);
          observers[i][0].disconnect();
        } catch (e) {
          /* ignore */
        }
      }
      if (nav0 && nav0.responseStart > 0) report("TTFB", Math.max(0, nav0.responseStart - act));
      if (fcp) report("FCP", fcp);
      if (lcp) report("LCP", lcp);
      if (clsSeen) report("CLS", cls);
      var ds = [];
      for (var id in inter) ds.push(inter[id]);
      if (ds.length) {
        ds.sort(function (a, b) {
          return b - a;
        });
        // INP: the worst interaction, ignoring one in every 50 as an outlier
        report("INP", ds[Math.min(ds.length - 1, Math.floor(ds.length / 50))]);
      }
    };
  }

  /**
   * R3 — the trace the server answered the HTML with. The browser cannot send a traceparent
   * on a navigation, so the backend says which trace it was in a response header:
   *   Server-Timing: traceparent;desc="00-<trace id>-<span id>-01"
   * which reaches us on the navigation entry. Without that header there is nothing to link.
   */
  function navTrace() {
    try {
      var n = perf.getEntriesByType("navigation")[0];
      var st = (n && n.serverTiming) || [];
      for (var i = 0; i < st.length; i++) {
        var m = st[i].name === "traceparent" && /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/.exec(st[i].description || "");
        if (m && !/^0+$/.test(m[1])) return { id: m[1], span_id: m[2] };
      }
    } catch (e) {
      /* no navigation timing in this browser */
    }
    return null;
  }

  // ---- requests: slow / failed fetch + XHR, traceparent ---------------------------------

  function origin(u) {
    try {
      return new URL(u, w.location.href).origin;
    } catch (e) {
      return "";
    }
  }

  function traced(u) {
    var o = origin(u);
    var list = cfg.traceOrigins;
    for (var i = 0; o && i < list.length; i++) {
      if (list[i] instanceof RegExp ? list[i].test(o) : list[i] === o) return true;
    }
    return false;
  }

  function traceparent() {
    var t = { id: hex(16), span: hex(8) };
    t.header = "00-" + t.id + "-" + t.span + "-01";
    return t;
  }

  function finished(method, u, status, start, kind, t) {
    var abs = clean(u);
    if (!abs || abs.indexOf(base) === 0) return; // never report ourselves
    var ms = Math.round(perf.now() - start);
    if (ms < cfg.slowRequestMs && status > 0 && status < 500) return;
    var f = {
      resource: { url: abs, method: String(method || "GET").toUpperCase(), status: status, duration_ms: ms, kind: kind },
    };
    if (t) f.trace = { id: t.id, span_id: t.span };
    push("resource", f);
  }

  function patchFetch() {
    if (!origFetch) return;
    w.fetch = function (input, init) {
      var req = typeof Request !== "undefined" && input instanceof Request ? input : null;
      var u = req ? req.url : String(input);
      var method = (init && init.method) || (req && req.method) || "GET";
      var t = traced(u) ? traceparent() : null;
      if (t) {
        try {
          var h = new Headers((init && init.headers) || (req && req.headers) || undefined);
          if (!h.has("traceparent")) h.set("traceparent", t.header);
          var next = {};
          for (var k in init) next[k] = init[k];
          next.headers = h;
          init = next;
        } catch (e) {
          t = null;
        }
      }
      var start = perf.now();
      return origFetch.call(this, input, init).then(
        function (r) {
          finished(method, u, r.status, start, "fetch", t);
          return r;
        },
        function (e) {
          if (!e || e.name !== "AbortError") finished(method, u, 0, start, "fetch", t);
          throw e;
        }
      );
    };
  }

  function patchXhr() {
    var X = w.XMLHttpRequest && w.XMLHttpRequest.prototype;
    if (!X) return;
    var open = X.open;
    var sendX = X.send;
    X.open = function (m, u) {
      this._rum = { m: m, u: String(u) };
      return open.apply(this, arguments);
    };
    X.send = function () {
      var x = this;
      var r = x._rum;
      if (r) {
        r.t = traced(r.u) ? traceparent() : null;
        if (r.t) {
          try {
            x.setRequestHeader("traceparent", r.t.header);
          } catch (e) {
            r.t = null;
          }
        }
        r.s = perf.now();
        x.addEventListener("loadend", function () {
          if (x.status || !r.aborted) finished(r.m, r.u, x.status, r.s, "xhr", r.t);
        });
        x.addEventListener("abort", function () {
          r.aborted = true;
        });
      }
      return sendX.apply(this, arguments);
    };
  }

  // ---- replay (R4): server-decided, loaded only when this session is sampled ------------

  function rget(k) {
    var r = getSession().r;
    return r ? r[k] : undefined;
  }

  function rset(k, v) {
    var s = getSession();
    if (!s.r) s.r = {};
    s.r[k] = v;
    save(s);
  }

  function boot(r) {
    var src = cfg.replayScript || (/rum(\.min)?\.js(\?.*)?$/.test(mySrc) ? mySrc.replace(/rum(\.min)?\.js(\?.*)?$/, "rum-replay.js") : "");
    if (!src || !d.createElement) return;
    rp = {
      root: root,
      key: key,
      mode: r.m,
      conf: r.c,
      sid: function () {
        return getSession().id;
      },
      get: rget,
      set: rset,
      active: function () {
        if (!rget("a")) rset("a", 1);
      },
      onError: null,
    };
    w.Rum._rp = rp;
    var el = d.createElement("script");
    el.async = true;
    el.src = src;
    (d.head || d.documentElement).appendChild(el);
  }

  /** mode per session: f = whole session, b = buffer until an error, x = none */
  function replay() {
    var r = getSession().r;
    if (r && r.m) {
      if (r.m !== "x") boot(r);
      return;
    }
    if (!origFetch) return;
    origFetch(root + "/config?key=" + encodeURIComponent(key), { credentials: "omit" })
      .then(function (res) {
        return res.ok ? res.json() : null;
      })
      .then(function (j) {
        var c = j && j.replay;
        if (!c) return; // unreachable: ask again on the next page
        var m = !c.enabled ? "x" : Math.random() < +c.sampleRate ? "f" : Math.random() < +c.onErrorSampleRate ? "b" : "x";
        var s = getSession();
        s.r = { m: m, c: { allowUnmask: !!c.allowUnmask, maxDurationMs: +c.maxDurationMs, maxBytes: +c.maxBytes } };
        save(s);
        if (m !== "x") boot(s.r);
      })
      .catch(function () {});
  }

  // ---- init -----------------------------------------------------------------------------

  function init(o) {
    if (cfg) return;
    if (!o || !o.key || !o.endpoint || !w.crypto || !w.crypto.getRandomValues || !w.JSON) {
      if (w.console) w.console.warn("Rum.init: key and endpoint are required");
      return;
    }
    cfg = {
      env: o.env,
      version: o.version,
      sampleRate: o.sampleRate == null ? 1 : +o.sampleRate,
      traceOrigins: o.traceOrigins || [],
      queryAllowList: o.queryAllowList || ["utm_*"],
      slowRequestMs: o.slowRequestMs == null ? 1000 : +o.slowRequestMs,
      route: o.route,
      replay: o.replay !== false && o.replay !== "off",
      replayScript: o.replayScript,
    };
    base = clean(o.endpoint);
    url = base + (base.indexOf("?") < 0 ? "?" : "&") + "key=" + encodeURIComponent(o.key);
    key = o.key;
    root = base.replace(/\?.*$/, "").replace(/\/events$/, "");
    if (!getSession().on) return; // this session is not sampled: install nothing
    navT = navTrace();

    patchFetch();
    patchXhr();
    ["pushState", "replaceState"].forEach(function (m) {
      var orig = w.history[m];
      w.history[m] = function () {
        var r = orig.apply(this, arguments);
        onRoute();
        return r;
      };
    });
    w.addEventListener("popstate", onRoute);
    w.addEventListener("error", function (ev) {
      error(ev.error, ev.message, "error");
    });
    w.addEventListener("unhandledrejection", function (ev) {
      var r = ev.reason;
      error(r instanceof Error ? r : null, r instanceof Error ? r.message : String(r), "unhandledrejection");
    });
    // actions: only elements the app named — never element text (§7.2)
    d.addEventListener(
      "click",
      function (ev) {
        var el = ev.target && ev.target.closest && ev.target.closest("[data-rum-name]");
        if (!el) return;
        var name = String(el.getAttribute("data-rum-name")).slice(0, 128);
        push("action", { name: name, action: { target: '[data-rum-name="' + name + '"]' } });
      },
      true
    );

    startView(true);
    if (cfg.replay) replay();
    var endVitals = vitals();
    d.addEventListener("visibilitychange", function () {
      if (d.visibilityState !== "hidden") return;
      if (endVitals) endVitals();
      flush(true);
    });
    w.addEventListener("pagehide", function () {
      if (endVitals) endVitals();
      endView();
      flush(true);
    });
    // back/forward cache restore: the page did not load again, but it is a new view
    w.addEventListener("pageshow", function (ev) {
      if (ev.persisted) startView(false);
    });
    w.addEventListener("online", function () {
      retryAt = 0;
      flush();
    });
  }

  w.Rum = {
    v: VERSION,
    init: init,
    /** an action as a debugging breadcrumb: Rum.track("checkout_submit", { items: 3 }) */
    track: function (name, props) {
      push("action", props ? { name: String(name), props: props } : { name: String(name) });
    },
    /** report a caught error */
    error: function (e, props) {
      error(e, e && e.message, "custom", props);
    },
    /** stamp later events with your user id, so support can find this person's sessions; null clears */
    identify: function (id) {
      if (!cfg) return;
      var s = getSession();
      s.user = id == null || id === "" ? undefined : String(id).slice(0, 128);
      save(s);
      if (s.user) push("identify", {});
    },
    /** null when this session is not recorded (sampled out) — an id with no events behind it links nowhere */
    getSessionId: function () {
      if (!cfg) return null;
      var s = getSession();
      return s.on ? s.id : null;
    },
    /** reserved for a consent mode (§5.1); a no-op in v1 */
    consent: function () {},
    flush: function () {
      flush();
    },
  };

  // <script src="rum.js" data-key="rum_…" data-endpoint="…"> initialises itself
  if (me && me.getAttribute("data-key")) {
    init({
      key: me.getAttribute("data-key"),
      endpoint: me.getAttribute("data-endpoint"),
      env: me.getAttribute("data-env") || undefined,
      version: me.getAttribute("data-version") || undefined,
      sampleRate: me.getAttribute("data-sample-rate") || undefined,
      replay: me.getAttribute("data-replay") || undefined,
    });
  }
})(typeof window !== "undefined" ? window : null, typeof document !== "undefined" ? document : null);
