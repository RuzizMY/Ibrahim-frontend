/**
 * Ibrahim Support SDK — PLAN_10 Phase 2.
 *
 * Embeddable browser diagnostics + problem-report widget. Self-contained IIFE,
 * no dependencies, styles isolated in a shadow root.
 *
 *   <script src="https://your-ibrahim-host/support-sdk/support.js"></script>
 *   <script>
 *     IbrahimSupport.init({
 *       apiUrl: "https://api.your-ibrahim-host",   // ibrahim-service origin
 *       token: "ibr_...",                          // API token with scope ingest:support
 *       applicationId: "app-uuid",                 // optional — links reports to an app
 *       user: { id: "u1", email: "user@example.com", name: "Jane" },
 *       widgetId: "widget-uuid",                   // optional — a widget from
 *                                                  //   Support → Channels: adds
 *                                                  //   "My cases" and "Requests"
 *       userHash: "<hex>",                         // HMAC-SHA256(widget secret, user.id),
 *                                                  //   computed on YOUR server. Without
 *                                                  //   it the widget only reports.
 *       position: "bottom-right",                  // bottom-right | bottom-left
 *       color: "#6366f1",
 *       logoUrl: "https://.../logo.png",           // optional — defaults to the
 *                                                  //   logo on the origin this
 *                                                  //   script was served from;
 *                                                  //   pass "" to disable
 *       title: "Report a problem",
 *       buttonText: "?",                           // fallback when no logo
 *       windowMinutes: 5,                          // capture window for console/network
 *     });
 *   </script>
 *
 * Privacy: authorization headers, cookies, bearer/JWT-like tokens, credential
 * query params and card-number-shaped digit runs are redacted client-side
 * before anything leaves the page. The server redacts again on ingest.
 * Request/response bodies are never captured.
 *
 * Identity: the token is public — anybody can read it out of the page — so it
 * can file a report and nothing else. Listing a user's cases and submitting a
 * request (which starts a workflow) both need `userHash`, which only a server
 * holding the widget secret can produce. Never put that secret in the page.
 */
(function () {
  "use strict";

  if (window.IbrahimSupport) return;

  // Origin this script was served from — the Ibrahim frontend. Used as the
  // default widget logo so an embed looks branded with no extra config.
  var SDK_ORIGIN = (function () {
    try {
      var src = document.currentScript && document.currentScript.src;
      if (src) return new URL(src, location.href).origin;
    } catch (e) {
      /* fall through */
    }
    return "";
  })();
  var DEFAULT_LOGO = SDK_ORIGIN ? SDK_ORIGIN + "/brand/svg/ibrahim-symbol.svg" : "";

  var config = null;
  var consoleBuf = [];
  var errorBuf = [];
  var networkBuf = [];
  var MAX_CONSOLE = 200;
  var MAX_ERRORS = 50;
  var MAX_NETWORK = 150;

  // ── redaction ────────────────────────────────────────────────────────────

  var PATTERNS = [
    [/\b(bearer|basic)\s+[a-z0-9._~+/=-]{8,}/gi, "$1 [REDACTED]"],
    [/\beyJ[a-zA-Z0-9_-]{8,}\.[a-zA-Z0-9_-]{4,}\.[a-zA-Z0-9_-]{4,}\b/g, "[REDACTED]"],
    [/\bibr_[a-zA-Z0-9_-]{8,}\b/g, "[REDACTED]"],
    [/([?&#;,\s](?:token|key|apikey|api_key|auth|password|secret|session|signature|sig)=)[^\s&#"']+/gi, "$1[REDACTED]"],
  ];

  function redact(text) {
    if (typeof text !== "string") return text;
    var out = text;
    for (var i = 0; i < PATTERNS.length; i++) out = out.replace(PATTERNS[i][0], PATTERNS[i][1]);
    out = out.replace(/\b(?:\d[ -]?){13,19}\b/g, function (m) {
      var digits = m.replace(/[^0-9]/g, "");
      return digits.length >= 13 && digits.length <= 19 ? "[REDACTED]" : m;
    });
    return out;
  }

  function redactUrl(url) {
    try {
      var u = new URL(String(url), location.href);
      var params = u.searchParams;
      var drop = ["token", "key", "apikey", "api_key", "auth", "password", "secret", "session", "signature", "sig", "access_token"];
      for (var i = 0; i < drop.length; i++) if (params.has(drop[i])) params.set(drop[i], "REDACTED");
      return u.toString();
    } catch (e) {
      return redact(String(url));
    }
  }

  function stringifyArg(a) {
    try {
      if (typeof a === "string") return a;
      if (a instanceof Error) return a.name + ": " + a.message;
      return JSON.stringify(a);
    } catch (e) {
      return String(a);
    }
  }

  function esc(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ── capture: console ─────────────────────────────────────────────────────

  function wrapConsole() {
    ["log", "info", "warn", "error"].forEach(function (level) {
      var original = console[level];
      console[level] = function () {
        try {
          var text = Array.prototype.slice.call(arguments).map(stringifyArg).join(" ");
          consoleBuf.push({ level: level, message: redact(text).slice(0, 500), ts: Date.now() });
          if (consoleBuf.length > MAX_CONSOLE) consoleBuf.shift();
        } catch (e) {
          /* capture must never break the page */
        }
        return original.apply(console, arguments);
      };
    });
  }

  // ── capture: errors ──────────────────────────────────────────────────────

  function wrapErrors() {
    window.addEventListener("error", function (ev) {
      errorBuf.push({
        message: redact(String(ev.message || "")).slice(0, 500),
        source: redactUrl(ev.filename || ""),
        line: ev.lineno || null,
        column: ev.colno || null,
        stack: ev.error && ev.error.stack ? redact(String(ev.error.stack)).slice(0, 2000) : null,
        ts: Date.now(),
      });
      if (errorBuf.length > MAX_ERRORS) errorBuf.shift();
    });
    window.addEventListener("unhandledrejection", function (ev) {
      var reason = ev.reason;
      errorBuf.push({
        message: "Unhandled rejection: " + redact(stringifyArg(reason)).slice(0, 500),
        stack: reason && reason.stack ? redact(String(reason.stack)).slice(0, 2000) : null,
        ts: Date.now(),
      });
      if (errorBuf.length > MAX_ERRORS) errorBuf.shift();
    });
  }

  // ── capture: network ─────────────────────────────────────────────────────

  function recordRequest(entry) {
    // never capture our own ingest calls
    if (config && entry.url.indexOf(config.apiUrl) === 0) return;
    networkBuf.push(entry);
    if (networkBuf.length > MAX_NETWORK) networkBuf.shift();
  }

  function wrapFetch() {
    var original = window.fetch;
    if (!original) return;
    window.fetch = function (input, init) {
      var started = Date.now();
      var method = (init && init.method) || (input && input.method) || "GET";
      var url = redactUrl(input && input.url ? input.url : String(input));
      return original.apply(window, arguments).then(
        function (res) {
          recordRequest({ method: method, url: url, status: res.status, durationMs: Date.now() - started, ts: started });
          return res;
        },
        function (err) {
          recordRequest({ method: method, url: url, status: 0, error: redact(String(err)).slice(0, 200), durationMs: Date.now() - started, ts: started });
          throw err;
        }
      );
    };
  }

  function wrapXhr() {
    var open = XMLHttpRequest.prototype.open;
    var send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__ibr = { method: method, url: redactUrl(url) };
      return open.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      var meta = this.__ibr;
      if (meta) {
        var started = Date.now();
        this.addEventListener("loadend", function () {
          recordRequest({ method: meta.method, url: meta.url, status: this.status, durationMs: Date.now() - started, ts: started });
        });
      }
      return send.apply(this, arguments);
    };
  }

  // ── metadata ─────────────────────────────────────────────────────────────

  function pageInfo() {
    return {
      url: redactUrl(location.href),
      route: location.pathname,
      title: document.title,
      referrer: redactUrl(document.referrer || ""),
      viewport: window.innerWidth + "x" + window.innerHeight,
      screen: screen.width + "x" + screen.height,
      timezone: (Intl.DateTimeFormat().resolvedOptions() || {}).timeZone || "",
      language: navigator.language,
      ts: new Date().toISOString(),
    };
  }

  function browserInfo() {
    return {
      userAgent: navigator.userAgent,
      platform: navigator.platform || "",
      vendor: navigator.vendor || "",
      cookiesEnabled: navigator.cookieEnabled,
      online: navigator.onLine,
      devicePixelRatio: window.devicePixelRatio || 1,
    };
  }

  function withinWindow(buf) {
    var cutoff = Date.now() - (config.windowMinutes || 5) * 60 * 1000;
    return buf.filter(function (e) {
      return e.ts >= cutoff;
    });
  }

  // ── screenshot (user-permitted, via display capture) ─────────────────────

  function captureScreenshot() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      return Promise.resolve(null);
    }
    return navigator.mediaDevices
      .getDisplayMedia({ video: { displaySurface: "browser" }, preferCurrentTab: true })
      .then(function (stream) {
        var track = stream.getVideoTracks()[0];
        var video = document.createElement("video");
        video.srcObject = stream;
        return video.play().then(function () {
          return new Promise(function (resolve) {
            setTimeout(function () {
              var canvas = document.createElement("canvas");
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              canvas.getContext("2d").drawImage(video, 0, 0);
              track.stop();
              resolve(canvas.toDataURL("image/jpeg", 0.7));
            }, 150);
          });
        });
      })
      .catch(function () {
        return null; // user declined — never block the report on it
      });
  }

  // ── real-user session (docs/ANALYTICS.md R3) ─────────────────────────────

  /**
   * When rum.js runs on the same page, the report names its session so the case links
   * to that session's timeline. Flushed first, so what the user just did is in it.
   * null when rum.js is absent or this session is not recorded.
   */
  function rumSessionId() {
    try {
      var R = window.Rum;
      if (!R || typeof R.getSessionId !== "function") return null;
      if (typeof R.flush === "function") R.flush();
      return R.getSessionId() || null;
    } catch (e) {
      return null;
    }
  }

  // ── submit ───────────────────────────────────────────────────────────────

  function submitReport(description, screenshot) {
    var body = {
      description: redact(description || ""),
      applicationId: config.applicationId || null,
      widgetId: config.widgetId || null,
      userHash: config.userHash || null,
      user: config.user || {},
      page: pageInfo(),
      browser: browserInfo(),
      console: withinWindow(consoleBuf),
      errors: withinWindow(errorBuf),
      network: withinWindow(networkBuf),
      screenshot: screenshot || null,
      metadata: config.metadata || {},
      rumSessionId: rumSessionId(),
    };
    return fetch(config.apiUrl.replace(/\/$/, "") + "/api/v1/support/diagnostics/browser", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + config.token,
      },
      body: JSON.stringify(body),
    }).then(function (res) {
      if (!res.ok) throw new Error("report failed: " + res.status);
      return res.json();
    });
  }

  // ── widget doors: my requests + suggestions ──────────────────────────────

  function widgetCall(path, extra) {
    var body = { widgetId: config.widgetId, user: config.user || {}, userHash: config.userHash || null };
    for (var k in extra || {}) body[k] = extra[k];
    return fetch(config.apiUrl.replace(/\/$/, "") + "/api/v1/support/diagnostics/widget/" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + config.token,
      },
      body: JSON.stringify(body),
    }).then(function (res) {
      return res
        .json()
        .catch(function () {
          return {};
        })
        .then(function (data) {
          if (!res.ok) {
            var err = new Error((data && data.error && data.error.message) || "request failed: " + res.status);
            err.status = res.status;
            throw err;
          }
          return data;
        });
    });
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function shortDate(iso) {
    try {
      return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
    } catch (e) {
      return "";
    }
  }

  var STATUS_TEXT = { received: "received", in_progress: "in progress", waiting_on_you: "needs your reply", resolved: "resolved", closed: "closed" };
  var RUN_TEXT = { queued: "queued", running: "running", success: "done", failed: "failed", cancelled: "cancelled" };

  // ── widget UI (shadow DOM) ───────────────────────────────────────────────

  function buildWidget() {
    var host = document.createElement("div");
    host.id = "ibrahim-support-widget";
    var shadow = host.attachShadow({ mode: "closed" });
    var color = config.color || "#6366f1";
    var right = (config.position || "bottom-right") === "bottom-right";
    var logo = config.logoUrl === undefined || config.logoUrl === null ? DEFAULT_LOGO : config.logoUrl;
    var hasLogo = typeof logo === "string" && logo.length > 0;
    var title = config.title || "Report a problem";

    shadow.innerHTML =
      "<style>" +
      ":host{all:initial}" +
      ".btn{position:fixed;bottom:20px;" + (right ? "right" : "left") + ":20px;width:52px;height:52px;padding:0;border-radius:50%;border:none;overflow:hidden;display:flex;align-items:center;justify-content:center;cursor:pointer;background:" + color + ";color:#fff;font-size:20px;font-family:system-ui,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.25);transition:transform .12s ease,box-shadow .12s ease;z-index:2147483000}" +
      ".btn:hover{transform:translateY(-1px);box-shadow:0 6px 20px rgba(0,0,0,.32)}" +
      ".btn:active{transform:translateY(0)}" +
      ".btn.logo{background:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25),0 0 0 1px rgba(0,0,0,.08)}" +
      ".btn img{width:100%;height:100%;border-radius:50%;object-fit:cover;display:block}" +
      ".head{display:flex;align-items:center;gap:8px;margin:0 0 10px}" +
      ".head img{width:26px;height:26px;border-radius:50%;object-fit:cover;background:#fff;flex:none}" +
      ".panel{position:fixed;bottom:80px;" + (right ? "right" : "left") + ":20px;width:340px;max-width:calc(100vw - 40px);box-sizing:border-box;background:#1c1c22;color:#e7e7ea;border:1px solid #333;border-radius:12px;padding:16px;font-family:system-ui,sans-serif;font-size:13px;box-shadow:0 8px 30px rgba(0,0,0,.4);z-index:2147483000;display:none}" +
      ".panel.open{display:block}" +
      "h3{margin:0;font-size:14px}" +
      "h4{margin:0 0 4px;font-size:13px}" +
      "textarea,input.in,select.in{width:100%;box-sizing:border-box;background:#141418;color:#e7e7ea;border:1px solid #3a3a42;border-radius:8px;padding:8px;font-family:inherit;font-size:13px}" +
      "textarea{height:90px;resize:vertical}" +
      "textarea.sm{height:60px}" +
      "label{display:flex;align-items:center;gap:6px;margin:10px 0;color:#b7b7bd;cursor:pointer}" +
      ".row{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}" +
      "button.act{border:none;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:13px;font-family:inherit}" +
      "button.act:disabled{opacity:.6;cursor:default}" +
      ".send{background:" + color + ";color:#fff}" +
      ".cancel{background:transparent;color:#b7b7bd;border:1px solid #3a3a42}" +
      ".note{color:#8a8a92;font-size:11px;margin-top:8px}" +
      ".ok{color:#34d399}" +
      ".err{color:#f87171}" +
      ".tabs{display:none;gap:4px;margin:0 0 12px;padding:3px;background:#141418;border-radius:9px}" +
      ".tabs.on{display:flex}" +
      ".tab{flex:1;border:none;background:transparent;color:#8a8a92;border-radius:7px;padding:6px 4px;font-size:12px;font-family:inherit;cursor:pointer}" +
      ".tab.on{background:#2a2a32;color:#e7e7ea}" +
      ".view{display:none}" +
      ".view.on{display:block}" +
      ".list{max-height:320px;overflow-y:auto;display:flex;flex-direction:column;gap:6px}" +
      ".item{border:1px solid #33333a;border-radius:8px;padding:9px 10px;background:#18181d}" +
      "button.item{display:block;width:100%;text-align:left;color:inherit;font-family:inherit;font-size:13px;cursor:pointer}" +
      "button.item:hover{border-color:#4a4a55}" +
      ".top{display:flex;align-items:center;justify-content:space-between;gap:8px}" +
      ".key{color:#8a8a92;font-size:11px;font-variant-numeric:tabular-nums}" +
      ".pill{font-size:11px;padding:1px 7px;border-radius:999px;background:#2a2a32;color:#b7b7bd;white-space:nowrap}" +
      ".pill.resolved,.pill.closed,.pill.success{background:rgba(52,211,153,.12);color:#34d399}" +
      ".pill.waiting_on_you,.pill.queued,.pill.running{background:rgba(251,191,36,.12);color:#fbbf24}" +
      ".pill.failed{background:rgba(248,113,113,.12);color:#f87171}" +
      ".ttl{margin:4px 0 2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
      ".sub{color:#8a8a92;font-size:11px;white-space:pre-wrap;word-break:break-word}" +
      ".link{border:none;background:none;padding:0;margin-top:6px;color:" + color + ";font-size:12px;font-family:inherit;cursor:pointer}" +
      ".fl{margin:10px 0 4px;color:#b7b7bd;font-size:12px}" +
      ".req{color:#f87171}" +
      "</style>" +
      '<button class="btn' + (hasLogo ? " logo" : "") + '" aria-label="' + esc(title) + '">' +
      (hasLogo ? '<img src="' + esc(logo) + '" alt="">' : esc(config.buttonText || "?")) +
      "</button>" +
      '<div class="panel">' +
      '<div class="head">' +
      (hasLogo ? '<img src="' + esc(logo) + '" alt="">' : "") +
      "<h3>" + esc(title) + "</h3></div>" +
      '<div class="tabs">' +
      '<button class="tab on" data-view="report">Report</button>' +
      '<button class="tab" data-view="actions">Requests</button>' +
      '<button class="tab" data-view="cases">My cases</button>' +
      "</div>" +
      '<div class="view on" data-view="report">' +
      '<textarea placeholder="What happened?"></textarea>' +
      '<label><input type="checkbox" class="shot"> Include a screenshot</label>' +
      '<div class="row"><button class="act cancel">Cancel</button><button class="act send">Send report</button></div>' +
      '<div class="note">Diagnostics from the last ' + (config.windowMinutes || 5) + " minutes are attached. Sensitive data is removed automatically.</div>" +
      "</div>" +
      '<div class="view" data-view="actions"></div>' +
      '<div class="view" data-view="cases"></div>' +
      "</div>";

    var btn = shadow.querySelector(".btn");
    var panel = shadow.querySelector(".panel");
    var textarea = shadow.querySelector("textarea");
    var shot = shadow.querySelector(".shot");
    var send = shadow.querySelector(".send");
    var cancel = shadow.querySelector(".cancel");
    var note = shadow.querySelector(".note");
    var tabs = shadow.querySelector(".tabs");
    var actionsView = shadow.querySelector('.view[data-view="actions"]');
    var casesView = shadow.querySelector('.view[data-view="cases"]');

    if (hasLogo) {
      var imgs = shadow.querySelectorAll("img");
      for (var i = 0; i < imgs.length; i++) {
        imgs[i].addEventListener("error", function () {
          var parent = this.parentNode;
          parent.removeChild(this);
          if (parent.classList.contains("btn")) {
            parent.classList.remove("logo");
            parent.textContent = config.buttonText || "?";
          }
        });
      }
    }

    // ── tabs: only a configured widget with a verified user grows them ─────

    var widget = null; // the /config answer
    var widgetAsked = false;
    var casesPromise = null;

    function show(view) {
      var all = shadow.querySelectorAll(".view,.tab");
      for (var j = 0; j < all.length; j++) {
        all[j].classList.toggle("on", all[j].getAttribute("data-view") === view);
      }
      if (view === "actions") renderSuggestions();
      if (view === "cases") renderCases();
    }

    function loadCases(fresh) {
      if (fresh || !casesPromise) {
        casesPromise = widgetCall("cases", { applicationId: config.applicationId || null }).then(function (res) {
          return res.items || [];
        });
        casesPromise.catch(function () {
          casesPromise = null;
        });
      }
      return casesPromise;
    }

    function loadWidget() {
      if (widgetAsked || !config.widgetId) return;
      widgetAsked = true;
      widgetCall("config")
        .then(function (res) {
          widget = res;
          if (!res.enabled || !res.verified) return;
          tabs.classList.add("on");
          if (!res.suggestions || res.suggestions.length === 0) {
            shadow.querySelector('.tab[data-view="actions"]').style.display = "none";
          }
        })
        .catch(function () {
          widgetAsked = false; // the plain report still works; try again on the next open
        });
    }

    function findSuggestion(id) {
      var list = (widget && widget.suggestions) || [];
      for (var j = 0; j < list.length; j++) if (list[j].id === id) return list[j];
      return null;
    }

    function renderSuggestions() {
      actionsView.textContent = "";
      var list = el("div", "list");
      ((widget && widget.suggestions) || []).forEach(function (s) {
        var item = el("button", "item");
        item.appendChild(el("div", "", s.label));
        if (s.description) item.appendChild(el("div", "sub", s.description));
        item.addEventListener("click", function () {
          renderForm(s, null);
        });
        list.appendChild(item);
      });
      actionsView.appendChild(list);
    }

    /** `from` is one of the reporter's earlier cases — its values prefill the form. */
    function renderForm(s, from) {
      actionsView.textContent = "";
      var inputs = {};
      var replicateOf = from ? from.id : null;

      actionsView.appendChild(el("h4", "", s.label));
      if (s.description) actionsView.appendChild(el("div", "sub", s.description));

      function fill(values) {
        for (var name in inputs) {
          var v = values && values[name];
          inputs[name].value = v === undefined || v === null ? "" : String(v);
        }
      }

      // earlier requests of the same kind — pick one and the form is filled in
      var copyWrap = el("div");
      actionsView.appendChild(copyWrap);
      loadCases(false)
        .then(function (items) {
          var same = items.filter(function (c) {
            return c.suggestion && c.suggestion.id === s.id;
          });
          if (same.length === 0) return;
          copyWrap.appendChild(el("div", "fl", "Same as an earlier request"));
          var pick = el("select", "in");
          pick.appendChild(el("option", "", "Start from scratch")).value = "";
          same.forEach(function (c) {
            var values = [];
            for (var name in c.suggestion.input) values.push(c.suggestion.input[name]);
            var opt = el("option", "", c.key + " · " + shortDate(c.createdAt) + (values.length ? " · " + values.join(", ").slice(0, 40) : ""));
            opt.value = c.id;
            pick.appendChild(opt);
          });
          if (replicateOf) pick.value = replicateOf;
          pick.addEventListener("change", function () {
            replicateOf = pick.value || null;
            var chosen = same.filter(function (c) {
              return c.id === pick.value;
            })[0];
            fill(chosen ? chosen.suggestion.input : {});
          });
          copyWrap.appendChild(pick);
        })
        .catch(function () {
          /* the form works without the shortcut */
        });

      s.fields.forEach(function (f) {
        var label = el("div", "fl", f.label);
        if (f.required) label.appendChild(el("span", "req", " *"));
        actionsView.appendChild(label);
        var input;
        if (f.type === "select") {
          input = el("select", "in");
          input.appendChild(el("option", "", "Choose…")).value = "";
          f.options.forEach(function (o) {
            input.appendChild(el("option", "", o)).value = o;
          });
        } else if (f.type === "textarea") {
          input = el("textarea", "sm");
        } else {
          input = el("input", "in");
          input.type = f.type === "number" ? "number" : "text";
          if (f.type === "number") input.step = "any";
        }
        if (f.placeholder && f.type !== "select") input.placeholder = f.placeholder;
        inputs[f.name] = input;
        actionsView.appendChild(input);
      });
      if (from) fill(from.suggestion.input);

      var row = el("div", "row");
      var back = el("button", "act cancel", "Back");
      var submit = el("button", "act send", "Submit");
      row.appendChild(back);
      row.appendChild(submit);
      actionsView.appendChild(row);
      var status = el("div", "note");
      actionsView.appendChild(status);

      back.addEventListener("click", renderSuggestions);
      submit.addEventListener("click", function () {
        var input = {};
        for (var name in inputs) input[name] = inputs[name].value;
        submit.disabled = true;
        status.className = "note";
        status.textContent = "Sending…";
        widgetCall("run", {
          suggestionId: s.id,
          applicationId: config.applicationId || null,
          input: input,
          replicateOf: replicateOf,
        })
          .then(function (res) {
            casesPromise = null;
            actionsView.textContent = "";
            actionsView.appendChild(el("h4", "", s.label));
            actionsView.appendChild(
              el(
                "div",
                "note ok",
                res.runStatus === "skipped"
                  ? "Received — reference " + res.caseKey + ". It will be handled shortly."
                  : "Submitted — reference " + res.caseKey + "."
              )
            );
            var done = el("div", "row");
            var again = el("button", "act cancel", "Another request");
            var mine = el("button", "act send", "My cases");
            again.addEventListener("click", renderSuggestions);
            mine.addEventListener("click", function () {
              show("cases");
            });
            done.appendChild(again);
            done.appendChild(mine);
            actionsView.appendChild(done);
          })
          .catch(function (err) {
            // 4xx messages are written for the person filling the form ("Amount must be a number")
            status.className = "note err";
            status.textContent = err.status >= 400 && err.status < 500 && err.status !== 401 ? err.message : "Could not submit. Please try again.";
            submit.disabled = false;
          });
      });
    }

    function renderCases() {
      casesView.textContent = "";
      casesView.appendChild(el("div", "note", "Loading…"));
      loadCases(true)
        .then(function (items) {
          casesView.textContent = "";
          if (items.length === 0) {
            casesView.appendChild(el("div", "note", "Nothing submitted yet."));
            return;
          }
          var list = el("div", "list");
          items.forEach(function (c) {
            var item = el("div", "item");
            var top = el("div", "top");
            top.appendChild(el("span", "key", c.key + " · " + shortDate(c.createdAt)));
            top.appendChild(el("span", "pill " + c.status, STATUS_TEXT[c.status] || String(c.status).replace(/_/g, " ")));
            item.appendChild(top);
            var ttl = el("div", "ttl", c.title);
            ttl.title = c.title;
            item.appendChild(ttl);
            if (c.suggestion) {
              var parts = [];
              for (var name in c.suggestion.input) parts.push(name + ": " + c.suggestion.input[name]);
              if (parts.length) item.appendChild(el("div", "sub", parts.join("\n")));
              if (c.suggestion.runStatus) {
                var run = el("div", "sub");
                run.style.marginTop = "5px";
                run.appendChild(el("span", "pill " + c.suggestion.runStatus, RUN_TEXT[c.suggestion.runStatus] || c.suggestion.runStatus));
                item.appendChild(run);
              }
            } else if (c.description && c.description !== c.title) {
              item.appendChild(el("div", "sub", String(c.description).slice(0, 200)));
            }
            if (c.resolutionSummary) item.appendChild(el("div", "sub", "Resolution: " + c.resolutionSummary));
            var s = c.suggestion && c.suggestion.available ? findSuggestion(c.suggestion.id) : null;
            if (s) {
              var again = el("button", "link", "Use again");
              again.addEventListener("click", function () {
                show("actions");
                renderForm(s, c);
              });
              item.appendChild(again);
            }
            list.appendChild(item);
          });
          casesView.appendChild(list);
        })
        .catch(function () {
          casesView.textContent = "";
          casesView.appendChild(el("div", "note err", "Could not load your cases."));
        });
    }

    var tabButtons = shadow.querySelectorAll(".tab");
    for (var t = 0; t < tabButtons.length; t++) {
      tabButtons[t].addEventListener("click", function () {
        show(this.getAttribute("data-view"));
      });
    }

    btn.addEventListener("click", function () {
      panel.classList.toggle("open");
      if (panel.classList.contains("open")) loadWidget();
    });
    cancel.addEventListener("click", function () {
      panel.classList.remove("open");
    });
    send.addEventListener("click", function () {
      send.disabled = true;
      note.textContent = "Sending…";
      note.className = "note";
      var flow = shot.checked ? captureScreenshot() : Promise.resolve(null);
      flow
        .then(function (screenshot) {
          return submitReport(textarea.value, screenshot);
        })
        .then(function (res) {
          casesPromise = null;
          note.textContent = "Sent — reference " + (res.caseKey || res.caseId);
          note.className = "note ok";
          textarea.value = "";
          setTimeout(function () {
            // a widget with tabs stays open: the reference is one tab away
            if (!tabs.classList.contains("on")) panel.classList.remove("open");
            note.className = "note";
            note.textContent = "";
          }, 4000);
        })
        .catch(function () {
          note.textContent = "Could not send the report. Please try again.";
          note.className = "note err";
        })
        .then(function () {
          send.disabled = false;
        });
    });

    document.body.appendChild(host);
  }

  // ── public API ───────────────────────────────────────────────────────────

  function needWidget() {
    if (!config) return Promise.reject(new Error("IbrahimSupport.init first"));
    if (!config.widgetId) return Promise.reject(new Error("IbrahimSupport: widgetId is required for this call"));
    return null;
  }

  window.IbrahimSupport = {
    init: function (options) {
      if (config) return; // idempotent
      if (!options || !options.apiUrl || !options.token) {
        // eslint-disable-next-line no-console
        console.warn("[IbrahimSupport] init requires apiUrl and token");
        return;
      }
      config = options;
      wrapConsole();
      wrapErrors();
      wrapFetch();
      wrapXhr();
      if (document.body) buildWidget();
      else document.addEventListener("DOMContentLoaded", buildWidget);
    },
    /** Programmatic report — for apps that render their own button. */
    report: function (description, opts) {
      if (!config) return Promise.reject(new Error("IbrahimSupport.init first"));
      var flow = opts && opts.screenshot ? captureScreenshot() : Promise.resolve(null);
      return flow.then(function (screenshot) {
        return submitReport(description, screenshot);
      });
    },
    /** The signed-in user's own cases through this widget. Needs widgetId + userHash. */
    cases: function () {
      return (
        needWidget() ||
        widgetCall("cases", { applicationId: config.applicationId || null }).then(function (res) {
          return res.items || [];
        })
      );
    },
    /** Submit a suggestion by id — `input` is { fieldName: value }. Needs widgetId + userHash. */
    request: function (suggestionId, input, opts) {
      return (
        needWidget() ||
        widgetCall("run", {
          suggestionId: suggestionId,
          applicationId: config.applicationId || null,
          input: input || {},
          replicateOf: (opts && opts.replicateOf) || null,
        })
      );
    },
  };
})();
