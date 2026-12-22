/**
 * Ibrahim session replay player — docs/ANALYTICS.md R4. Bundled with the pinned
 * `@rrweb/replay` and INLINED into `public/rum/player.html` by `npm run build:rum`; that page
 * carries a Content-Security-Policy whose only allowed script is this bundle (by hash), with
 * `connect-src 'none'`, no remote images/styles/fonts and `form-action 'none'`. rrweb then
 * rebuilds the recording inside its own iframe with `sandbox="allow-same-origin"` and no
 * `allow-scripts`. Two independent layers, so a `<script>` or an `onerror=` somebody's page
 * recorded can never run in the reader's browser — and the player cannot fetch anything:
 * the Ibrahim page that embeds it fetches the segments (an audited grant), decompresses them
 * and hands the events over with postMessage.
 *
 *   parent → player: {type:"load", events, gaps}, {type:"play"}, {type:"pause"},
 *                    {type:"seek", at (epoch ms)}, {type:"speed", speed}
 *   player → parent: {type:"ready"}, {type:"meta", startTime, endTime},
 *                    {type:"time", at}, {type:"state", playing}, {type:"error", message}
 */
import { Replayer } from "@rrweb/replay";

(function (w, d) {
  var stage = d.getElementById("stage");
  var player = null;
  var meta = null;
  var raf = 0;
  var lastSent = 0;

  function post(msg) {
    if (w.parent && w.parent !== w) w.parent.postMessage(msg, w.location.origin);
  }

  function fit() {
    if (!player) return;
    var frame = player.iframe;
    var vw = parseFloat(frame.getAttribute("width")) || frame.offsetWidth || 1;
    var vh = parseFloat(frame.getAttribute("height")) || frame.offsetHeight || 1;
    var s = Math.min(stage.clientWidth / vw, stage.clientHeight / vh, 1);
    var wrap = player.wrapper;
    wrap.style.transform = "scale(" + s + ")";
    wrap.style.left = Math.max(0, (stage.clientWidth - vw * s) / 2) + "px";
    wrap.style.top = Math.max(0, (stage.clientHeight - vh * s) / 2) + "px";
  }

  function loop() {
    raf = 0;
    if (!player || !meta) return;
    var at = meta.startTime + player.getCurrentTime();
    if (Math.abs(at - lastSent) >= 200) {
      lastSent = at;
      post({ type: "time", at: at });
    }
    if (player.isPlaying && player.isPlaying()) raf = w.requestAnimationFrame(loop);
  }

  function load(events) {
    if (player) {
      player.destroy();
      player = null;
    }
    stage.textContent = "";
    if (!Array.isArray(events) || events.length < 2) {
      post({ type: "error", message: "This recording has no full page snapshot to start from." });
      return;
    }
    events.sort(function (a, b) {
      return a.timestamp - b.timestamp;
    });
    try {
      player = new Replayer(events, {
        root: stage,
        skipInactive: true,
        showWarning: false,
        showDebug: false,
        mouseTail: false,
        triggerFocus: false,
        UNSAFE_replayCanvas: false,
        pauseAnimation: true,
        useVirtualDom: false,
      });
    } catch (e) {
      post({ type: "error", message: "The recording could not be rebuilt." });
      return;
    }
    player.disableInteract();
    player.on("resize", fit);
    player.on("finish", function () {
      post({ type: "state", playing: false });
    });
    meta = player.getMetaData();
    post({ type: "meta", startTime: meta.startTime, endTime: meta.endTime });
    player.pause(0);
    fit();
    post({ type: "time", at: meta.startTime });
  }

  w.addEventListener("message", function (ev) {
    // only the Ibrahim page that framed us, never another window or origin
    if (ev.source !== w.parent || ev.origin !== w.location.origin) return;
    var m = ev.data || {};
    if (m.type === "load") return load(m.events);
    if (!player || !meta) return;
    if (m.type === "play") {
      var off = player.getCurrentTime();
      if (off >= meta.totalTime) off = 0;
      player.play(off);
      post({ type: "state", playing: true });
      if (!raf) raf = w.requestAnimationFrame(loop);
    } else if (m.type === "pause") {
      player.pause();
      post({ type: "state", playing: false });
    } else if (m.type === "seek") {
      var t = Math.max(0, Math.min(meta.totalTime, +m.at - meta.startTime));
      var playing = player.isPlaying && player.isPlaying();
      if (playing) player.play(t);
      else player.pause(t);
      post({ type: "time", at: meta.startTime + t });
    } else if (m.type === "speed") {
      player.setConfig({ speed: Math.max(0.5, Math.min(8, +m.speed || 1)) });
    }
  });

  w.addEventListener("resize", fit);
  post({ type: "ready" });
})(window, document);
