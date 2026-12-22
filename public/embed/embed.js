/**
 * Ibrahim dashboard embed — PLAN_12 D4 §18.
 *
 * A thin loader, not an SDK. It creates the iframe, keeps its height in step
 * with the dashboard inside it, and forwards filter changes in. Everything that
 * decides what the viewer may SEE happens on our server, against the token your
 * backend signed — this script cannot widen it and is not trusted to try.
 *
 *   <script src="https://your-ibrahim-host/embed/embed.js"></script>
 *   <div id="report"></div>
 *   <script>
 *     IbrahimEmbed.mount("#report", {
 *       url: "https://your-ibrahim-host/embed/dashboards",
 *       token: "<token your backend signed with the embed's key>",
 *     });
 *   </script>
 *
 * Minting the token (your backend, HS256, any JWT library):
 *
 *   header  { alg: "HS256", typ: "JWT", kid: "<embedId>" }
 *   payload { embedId: "<embedId>", exp: <unix seconds>, filters: { branch: "KL" } }
 *
 * `filters` PINS values the viewer cannot change — that claim is what makes one
 * dashboard safe to show to each of your customers. Keep `exp` short; tokens
 * are refused beyond 24 hours, and the point is that you re-mint per page load
 * rather than handing anyone a lasting credential.
 */
(function () {
  "use strict";

  if (window.IbrahimEmbed) return;

  var instances = [];

  function resolveTarget(target) {
    if (typeof target === "string") return document.querySelector(target);
    return target || null;
  }

  function mount(target, options) {
    var el = resolveTarget(target);
    if (!el) throw new Error("IbrahimEmbed.mount: no element matched " + target);
    if (!options || !options.url || !options.token) {
      throw new Error("IbrahimEmbed.mount: url and token are both required");
    }

    var base = String(options.url).replace(/[?#].*$/, "");
    // The token rides in the FRAGMENT: fragments are not sent to servers, so it
    // stays out of access logs and out of the Referer header on any link the
    // dashboard opens.
    var src = base + "#token=" + encodeURIComponent(options.token);

    var frame = document.createElement("iframe");
    frame.src = src;
    frame.title = options.title || "Dashboard";
    frame.setAttribute("loading", "lazy");
    frame.style.width = "100%";
    frame.style.border = "0";
    frame.style.display = "block";
    frame.style.height = (options.height || 600) + "px";
    if (options.background) frame.style.background = options.background;

    el.appendChild(frame);

    var origin;
    try {
      origin = new URL(base, window.location.href).origin;
    } catch (e) {
      origin = "*";
    }

    var autoHeight = options.autoHeight !== false;

    function onMessage(event) {
      // Only listen to the frame we made, on the origin we loaded it from.
      if (origin !== "*" && event.origin !== origin) return;
      if (event.source !== frame.contentWindow) return;
      var data = event.data;
      if (!data || data.type !== "ibrahim-embed:height") return;
      if (autoHeight && typeof data.height === "number" && data.height > 0) {
        frame.style.height = Math.ceil(data.height) + "px";
      }
    }

    window.addEventListener("message", onMessage);

    var instance = {
      frame: frame,
      /**
       * Ask the dashboard to apply filter values. The server still decides:
       * anything the token or the embed pinned wins over what is sent here, so
       * this narrows the view for the viewer and never widens it.
       */
      setFilters: function (filters) {
        frame.contentWindow &&
          frame.contentWindow.postMessage({ type: "ibrahim-embed:filters", filters: filters }, origin);
      },
      destroy: function () {
        window.removeEventListener("message", onMessage);
        if (frame.parentNode) frame.parentNode.removeChild(frame);
        var i = instances.indexOf(instance);
        if (i >= 0) instances.splice(i, 1);
      },
    };

    instances.push(instance);
    return instance;
  }

  window.IbrahimEmbed = {
    mount: mount,
    instances: function () {
      return instances.slice();
    },
  };
})();
