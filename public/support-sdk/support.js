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
  var DEFAULT_LOGO = SDK_ORIGIN ? SDK_ORIGIN + "/logo_ibrahim.png" : "";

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

  // ── submit ───────────────────────────────────────────────────────────────

  function submitReport(description, screenshot) {
    var body = {
      description: redact(description || ""),
      applicationId: config.applicationId || null,
      user: config.user || {},
      page: pageInfo(),
      browser: browserInfo(),
      console: withinWindow(consoleBuf),
      errors: withinWindow(errorBuf),
      network: withinWindow(networkBuf),
      screenshot: screenshot || null,
      metadata: config.metadata || {},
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
      ".panel{position:fixed;bottom:80px;" + (right ? "right" : "left") + ":20px;width:320px;background:#1c1c22;color:#e7e7ea;border:1px solid #333;border-radius:12px;padding:16px;font-family:system-ui,sans-serif;font-size:13px;box-shadow:0 8px 30px rgba(0,0,0,.4);z-index:2147483000;display:none}" +
      ".panel.open{display:block}" +
      "h3{margin:0;font-size:14px}" +
      "textarea{width:100%;box-sizing:border-box;height:90px;background:#141418;color:#e7e7ea;border:1px solid #3a3a42;border-radius:8px;padding:8px;font-family:inherit;font-size:13px;resize:vertical}" +
      "label{display:flex;align-items:center;gap:6px;margin:10px 0;color:#b7b7bd;cursor:pointer}" +
      ".row{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}" +
      "button.act{border:none;border-radius:8px;padding:8px 14px;cursor:pointer;font-size:13px}" +
      ".send{background:" + color + ";color:#fff}" +
      ".cancel{background:transparent;color:#b7b7bd;border:1px solid #3a3a42}" +
      ".note{color:#8a8a92;font-size:11px;margin-top:8px}" +
      ".ok{color:#34d399}" +
      ".err{color:#f87171}" +
      "</style>" +
      '<button class="btn' + (hasLogo ? " logo" : "") + '" aria-label="' + esc(title) + '">' +
      (hasLogo ? '<img src="' + esc(logo) + '" alt="">' : esc(config.buttonText || "?")) +
      "</button>" +
      '<div class="panel">' +
      '<div class="head">' +
      (hasLogo ? '<img src="' + esc(logo) + '" alt="">' : "") +
      "<h3>" + esc(title) + "</h3></div>" +
      '<textarea placeholder="What happened?"></textarea>' +
      '<label><input type="checkbox" class="shot"> Include a screenshot</label>' +
      '<div class="row"><button class="act cancel">Cancel</button><button class="act send">Send report</button></div>' +
      '<div class="note">Diagnostics from the last ' + (config.windowMinutes || 5) + " minutes are attached. Sensitive data is removed automatically.</div>" +
      "</div>";

    var btn = shadow.querySelector(".btn");
    var panel = shadow.querySelector(".panel");
    var textarea = shadow.querySelector("textarea");
    var shot = shadow.querySelector(".shot");
    var send = shadow.querySelector(".send");
    var cancel = shadow.querySelector(".cancel");
    var note = shadow.querySelector(".note");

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

    btn.addEventListener("click", function () {
      panel.classList.toggle("open");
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
          note.textContent = "Sent — reference " + (res.caseKey || res.caseId);
          note.className = "note ok";
          textarea.value = "";
          setTimeout(function () {
            panel.classList.remove("open");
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
  };
})();
