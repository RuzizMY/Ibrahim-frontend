/**
 * Ibrahim RUM session replay — docs/ANALYTICS.md R4 (§7.3 modes, §7.6 defaults).
 *
 * SOURCE. Bundled with the pinned `@rrweb/record` into `public/rum/rum-replay.js` by
 * `npm run build:rum`. Never added to a page by hand: `rum.js` loads it, and only when the
 * SERVER said replay is on for this application (`GET /rum/v1/config`) and this session was
 * drawn into a replay sample. With replay off this file is never fetched and no byte of a
 * recording exists.
 *
 * What a recording can hold (§7.6, none of it loosened here):
 *   - every text node and every input value masked IN THE BROWSER (`*` per character);
 *     `[data-rum-unmask]` shows a region as written only when the app's settings allow
 *     unmasking — and never a password, a card field or a one-time code;
 *   - attribute values outside a short allow-list masked, URLs cut to origin + path, event
 *     handler attributes dropped (`replay-sanitize.js`);
 *   - `[data-rum-block]`, canvas, video, audio, iframes and embeds recorded as an empty box;
 *   - no canvas pixels, no fonts, no inlined images, no console, no network bodies.
 *
 * Modes, decided once per session by rum.js: `f` records the whole session; `b` keeps the
 * last ~60 s in memory and uploads it only when an error happens, then records the rest of
 * the session. Segments go out every 10 s or 256 KB, gzipped; the last one of a page leaves
 * with sendBeacon. A session stops at the server's duration/size cap and says so.
 */
import { record } from "@rrweb/record";
import { sanitizeEvent, unmaskAllowed, maskText } from "./replay-sanitize.js";

(function (w, d) {
  var R = w.Rum && w.Rum._rp;
  if (!R || R.started) return;
  R.started = true;

  var SEGMENT_MS = 10e3;
  var SEGMENT_BYTES = 256 * 1024;
  var CHECKOUT_MS = 30e3; // buffer mode keeps the two newest checkouts: 30–60 s
  var BEACON_MAX = 63 * 1024;

  var conf = R.conf;
  var allowUnmask = !!conf.allowUnmask;
  var mode = R.mode; // "f" | "b"
  var sid = R.sid();
  var stopFn = null;
  var buf = []; // events not yet uploaded
  var bufBytes = 0;
  var groups = [[]]; // buffer mode: events split at each checkout
  var timer = 0;
  var dead = false;
  var sending = Promise.resolve();

  function unmaskedEl(el) {
    return allowUnmask && unmaskAllowed(el);
  }

  function unmaskedId(id) {
    if (!allowUnmask) return false;
    try {
      var n = record.mirror.getNode(id);
      var el = n && (n.nodeType === 1 ? n : n.parentElement);
      return !!el && unmaskAllowed(el);
    } catch (e) {
      return false;
    }
  }

  function seq() {
    var n = R.get("q") || 0;
    R.set("q", n + 1);
    return n;
  }

  function url(n, enc, final, stop) {
    return (
      R.root + "/replay?key=" + encodeURIComponent(R.key) + "&session=" + encodeURIComponent(sid) + "&seq=" + n +
      "&enc=" + enc + (final ? "&final=1" : "") + (stop ? "&stop=" + stop : "")
    );
  }

  function gzip(text) {
    if (!w.CompressionStream) return Promise.resolve(null);
    var s = new Blob([text]).stream().pipeThrough(new w.CompressionStream("gzip"));
    return new Response(s).arrayBuffer();
  }

  /** a refusal is final for this session: replay turned off, quota spent, key revoked */
  function refused(status) {
    if (status === 404 || status === 429 || status === 401 || status === 403 || status === 413) {
      R.set("m", "x");
      halt();
    }
  }

  function overCap(extra) {
    var start = R.get("t") || Date.now();
    if (Date.now() - start >= conf.maxDurationMs) return "duration";
    if ((R.get("b") || 0) + (extra || 0) >= conf.maxBytes) return "size";
    return null;
  }

  /** upload what is buffered; `exit` = the page is leaving, so no time for gzip */
  function flush(exit, stop) {
    clearTimeout(timer);
    timer = 0;
    if (!buf.length || (dead && !stop) || R.sid() !== sid) {
      buf = [];
      bufBytes = 0;
      return;
    }
    var events = buf;
    buf = [];
    bufBytes = 0;
    var text = JSON.stringify(events);
    var final = !!stop;
    if (exit) {
      var n = seq();
      R.set("b", (R.get("b") || 0) + text.length);
      var u = url(n, "none", final, stop);
      // a string beacon is text/plain — no preflight for the last segment of a closing page
      if (text.length <= BEACON_MAX && w.navigator.sendBeacon && w.navigator.sendBeacon(u, text)) return R.active();
      try {
        fetch(u, { method: "POST", body: text, keepalive: text.length <= BEACON_MAX, credentials: "omit", headers: { "content-type": "text/plain" } });
        R.active();
      } catch (e) {
        /* the page is gone */
      }
      return;
    }
    sending = sending.then(function () {
      return gzip(text).then(function (gz) {
        var body = gz || text;
        var enc = gz ? "gzip" : "none";
        var size = gz ? gz.byteLength : text.length;
        var n = seq();
        R.set("b", (R.get("b") || 0) + size);
        return fetch(url(n, enc, final, stop), {
          method: "POST",
          body: body,
          keepalive: size <= BEACON_MAX,
          credentials: "omit",
          headers: { "content-type": "text/plain" },
        }).then(
          function (r) {
            if (r.status === 201 || r.status === 202) R.active();
            else refused(r.status);
          },
          function () {
            /* a lost segment is a gap the player marks — never a retry loop */
          }
        );
      });
    });
  }

  function schedule() {
    if (!timer) timer = setTimeout(tick, SEGMENT_MS);
  }

  function tick() {
    timer = 0;
    var stop = overCap(0);
    if (stop) return finish(stop);
    flush(false);
  }

  function emit(ev, isCheckout) {
    if (dead) return;
    var clean = sanitizeEvent(ev, unmaskedId);
    if (!clean) return;
    if (mode === "b") {
      if (isCheckout) {
        groups.push([]);
        if (groups.length > 2) groups.shift();
      }
      groups[groups.length - 1].push(clean);
      return;
    }
    var size = JSON.stringify(clean).length;
    buf.push(clean);
    bufBytes += size;
    if (bufBytes >= SEGMENT_BYTES) {
      var stop = overCap(bufBytes);
      if (stop) return finish(stop);
      flush(false);
    } else schedule();
  }

  function start() {
    if (stopFn || dead) return;
    if (mode === "b") {
      // a restarted recorder opens with a full snapshot: a new group, like a checkout
      groups.push([]);
      if (groups.length > 2) groups.shift();
    }
    stopFn = record({
      emit: emit,
      checkoutEveryNms: mode === "b" ? CHECKOUT_MS : undefined,
      maskAllInputs: true,
      maskInputOptions: { password: true, color: true, date: true, "datetime-local": true, email: true, month: true, number: true, range: true, search: true, tel: true, text: true, time: true, url: true, week: true, textarea: true, select: true },
      maskTextSelector: "*",
      maskTextFn: function (text, el) {
        return el && unmaskedEl(el) ? text : maskText(text);
      },
      maskInputFn: function (text, el) {
        return el && unmaskedEl(el) ? text : maskText(text);
      },
      blockSelector: "[data-rum-block],canvas,video,audio,iframe,object,embed",
      recordCanvas: false,
      collectFonts: false,
      inlineImages: false,
      inlineStylesheet: true,
      recordCrossOriginIframes: false,
      slimDOMOptions: { script: true, comment: true, headFavicon: true, headWhitespace: true, headMetaSocial: true, headMetaRobots: true, headMetaHttpEquiv: true, headMetaAuthorship: true, headMetaVerification: true },
      sampling: { mousemove: 50, scroll: 150, input: "last" },
    });
  }

  function pause() {
    if (stopFn) {
      stopFn();
      stopFn = null;
    }
  }

  function halt() {
    dead = true;
    pause();
    clearTimeout(timer);
    buf = [];
    groups = [[]];
  }

  function finish(reason) {
    if (dead) return;
    pause();
    dead = true;
    R.set("m", "x");
    if (!buf.length) buf.push({ type: 5, timestamp: Date.now(), data: { tag: "rum-stop", payload: { reason: reason } } });
    flush(false, reason);
  }

  /** buffer mode: an error happened — upload the last minute, record the rest of the session */
  function onError() {
    if (dead || mode !== "b") return;
    var events = [];
    for (var i = 0; i < groups.length; i++) events = events.concat(groups[i]);
    groups = [[]];
    mode = "f";
    R.set("m", "f");
    if (!R.get("t")) R.set("t", Date.now());
    pause();
    for (var j = 0; j < events.length; j++) {
      buf.push(events[j]);
    }
    bufBytes = 0;
    flush(false);
    start(); // a fresh recorder without checkouts: a full snapshot, then changes
  }

  R.onError = onError;

  if (mode === "f" && !R.get("t")) R.set("t", Date.now());
  if (mode === "f") {
    var already = overCap(0);
    if (already) {
      R.set("m", "x");
      return;
    }
  }

  d.addEventListener("visibilitychange", function () {
    if (dead) return;
    if (d.visibilityState === "hidden") {
      // §7.3: no recording while nobody can see the page
      // beacon, not gzip: a hidden page may be discarded before a compression finishes
      pause();
      if (mode === "f") flush(true);
    } else if (R.sid() === sid) start();
  });
  w.addEventListener("pagehide", function () {
    if (dead) return;
    pause();
    if (mode === "f") flush(true);
  });

  if (d.visibilityState !== "hidden") start();
})(window, document);
