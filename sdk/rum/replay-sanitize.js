/**
 * docs/ANALYTICS.md R4 §7.6 — the second masking pass over every rrweb event, run in the
 * browser before an event is buffered. rrweb masks text and input VALUES; it records every
 * ATTRIBUTE as written, and attributes carry personal data too (title, alt, placeholder,
 * aria-label, data-*, a URL with a token in its query, <meta content>). This pass is an
 * allow-list: an attribute it does not know keeps its NAME (CSS selectors still match) and
 * loses its VALUE; event-handler attributes are dropped outright; URLs keep origin + path.
 *
 * Pure and dependency-free, so `lib/rum-replay-sanitize.test.ts` can run it in node.
 *
 * `unmasked(id)` says whether the live element behind a serialized node id sits inside a
 * `[data-rum-unmask]` region the app allowed — only then are its attributes kept as written.
 */

// rrweb's enums, inlined so this file needs no import
var FULL_SNAPSHOT = 2;
var INCREMENTAL = 3;
var META = 4;
var SRC_MUTATION = 0;
var SRC_INPUT = 5;
var NODE_DOCUMENT = 0;
var NODE_ELEMENT = 2;
var NODE_COMMENT = 5;

/** kept as written: they shape layout and selectors, and carry no text a person typed */
var KEEP = {
  class: 1, id: 1, style: 1, type: 1, rel: 1, role: 1, dir: 1, lang: 1, width: 1, height: 1,
  colspan: 1, rowspan: 1, span: 1, cols: 1, rows: 1, size: 1, tabindex: 1, disabled: 1,
  hidden: 1, open: 1, selected: 1, multiple: 1, readonly: 1, required: 1, draggable: 1,
  media: 1, sizes: 1, viewbox: 1, d: 1, fill: 1, stroke: 1, "stroke-width": 1, x: 1, y: 1,
  cx: 1, cy: 1, r: 1, rx: 1, ry: 1, points: 1, transform: 1, xmlns: 1, "xmlns:xlink": 1,
  "aria-hidden": 1, "aria-expanded": 1, "aria-selected": 1, "aria-checked": 1, "aria-disabled": 1,
  // rrweb's own: the size of a blocked element, so the box replays at the right size
  rr_width: 1, rr_height: 1, rr_mediastate: 1, rr_scrollleft: 1, rr_scrolltop: 1,
  // rrweb's inlined stylesheet text — CSS, not the page's words
  _csstext: 1,
};

/** URLs: origin + path, no query, no fragment (tokens live there) */
var URLS = { href: 1, src: 1, action: 1, poster: 1, "xlink:href": 1, rr_src: 1, formaction: 1 };

/** never carried at all */
var DROP = { srcset: 1, rr_dataurl: 1, value: 1, checked: 1, content: 1, integrity: 1, nonce: 1 };

export function maskText(s) {
  return String(s).replace(/\S/g, "*");
}

export function reduceUrl(v) {
  var s = String(v || "");
  if (!s || /^(data|blob|javascript|vbscript):/i.test(s.trim())) return "";
  var m = /^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)?([^?#]*)/i.exec(s.trim());
  return m ? (m[1] || "") + (m[2] || "") : "";
}

/** one attribute → the value to keep, or undefined to drop it */
export function cleanAttr(name, value, keepAll) {
  var n = String(name).toLowerCase();
  if (n.indexOf("on") === 0) return undefined; // event handlers never leave the page
  if (DROP[n]) return undefined;
  if (value == null || typeof value !== "string") return value === null ? null : value === true ? true : undefined;
  if (URLS[n]) return reduceUrl(value);
  if (KEEP[n] || keepAll) return value;
  return maskText(value);
}

function cleanAttrs(attrs, keepAll) {
  var out = {};
  for (var k in attrs) {
    if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
    var v = cleanAttr(k, attrs[k], keepAll);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function cleanNode(node, unmasked) {
  if (!node || typeof node !== "object") return node;
  if (node.type === NODE_ELEMENT) {
    node.attributes = cleanAttrs(node.attributes || {}, unmasked(node.id));
    if (node.tagName === "script") node.childNodes = [];
  } else if (node.type === NODE_COMMENT) {
    node.textContent = "";
  }
  if (node.childNodes) for (var i = 0; i < node.childNodes.length; i++) cleanNode(node.childNodes[i], unmasked);
  return node;
}

/**
 * Sanitize one event in place and return it (null = drop it). The Meta event's href keeps
 * origin + path; an input event never says whether a box is ticked (rrweb records `isChecked`
 * unmasked — a ticked "I have a condition" box is personal data too).
 */
export function sanitizeEvent(ev, unmasked) {
  var u = unmasked || function () {
    return false;
  };
  if (!ev || typeof ev !== "object") return null;
  if (ev.type === META) {
    if (ev.data) ev.data.href = reduceUrl(ev.data.href);
    return ev;
  }
  if (ev.type === FULL_SNAPSHOT) {
    if (ev.data && ev.data.node && ev.data.node.type === NODE_DOCUMENT) cleanNode(ev.data.node, u);
    else if (ev.data) cleanNode(ev.data.node, u);
    return ev;
  }
  if (ev.type === INCREMENTAL && ev.data) {
    var d = ev.data;
    if (d.source === SRC_MUTATION) {
      for (var i = 0; d.adds && i < d.adds.length; i++) cleanNode(d.adds[i].node, u);
      for (var j = 0; d.attributes && j < d.attributes.length; j++) {
        var a = d.attributes[j];
        var keep = u(a.id);
        var next = {};
        for (var k in a.attributes) {
          if (!Object.prototype.hasOwnProperty.call(a.attributes, k)) continue;
          var val = a.attributes[k];
          // a style diff arrives as an object of properties — CSS, kept
          if (k === "style" && val && typeof val === "object") {
            next[k] = val;
            continue;
          }
          var c = cleanAttr(k, val, keep);
          if (c !== undefined) next[k] = c;
        }
        a.attributes = next;
      }
      return ev;
    }
    if (d.source === SRC_INPUT) {
      if ("isChecked" in d) d.isChecked = false;
      return ev;
    }
    return ev;
  }
  // custom / plugin events are never produced by our recorder; anything else is dropped
  if (ev.type === 0 || ev.type === 1) return ev;
  return null;
}

/** `[data-rum-unmask]` applies, but never to a password, a card field or `[data-rum-mask]` */
export function unmaskAllowed(el) {
  if (!el || !el.closest) return false;
  if (!el.closest("[data-rum-unmask]") || el.closest("[data-rum-mask]")) return false;
  var type = String((el.getAttribute && el.getAttribute("type")) || "").toLowerCase();
  var ac = String((el.getAttribute && el.getAttribute("autocomplete")) || "").toLowerCase();
  if (type === "password" || type === "hidden") return false;
  if (/(^|\s)(cc-|one-time-code|current-password|new-password)/.test(ac)) return false;
  return true;
}
