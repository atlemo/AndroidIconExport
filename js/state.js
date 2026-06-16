/* state.js — single source of truth for the icon, with a tiny pub/sub so the
   previews and export read from one place and repaint on any change. */
(function (global) {
  "use strict";

  var listeners = [];

  var state = {
    foreground: {
      kind: "none",   // "none" | "image" | "monogram"
      img: null,      // decoded HTMLImageElement, ready to draw
      src: null,      // data URL (used as <image href> in SVG previews)
      svgText: null,  // raw SVG markup when an SVG was uploaded (for vector export)
      natW: 0,
      natH: 0,
      name: ""        // original filename, for nicer UI
    },
    monogram: { text: "A", color: "#ffffff" },

    iconName: "ic_launcher", // base resource name; layers get "<name>_foreground" etc.

    scale: 74,        // foreground size in dp inside the 108dp layer
    offX: 0,
    offY: 0,

    background: {
      kind: "color",  // "color" | "image"
      color: "#3ddc84",
      img: null,
      src: null,
      svgText: null,
      natW: 0,
      natH: 0
    },

    monochrome: false,         // export a themed-icon layer
    guides: { safe: true, viewport: false },

    // themed-icon (Android 13+) preview — does not affect export
    themePreview: false,
    themeColor: "#6750A4",     // accent the system would theme from
    themeDark: false,          // light vs dark surface

    tier: "standard",          // "minimal" | "standard" | "full"
    legacyShape: "squircle",   // mask used for legacy/round PNG masking
    roundIcon: true            // emit the round-icon variant (_round.xml/_round.png)
  };

  function deepMerge(target, patch) {
    Object.keys(patch).forEach(function (key) {
      var val = patch[key];
      if (val && typeof val === "object" && !Array.isArray(val) &&
          !(val instanceof Node) &&   // DOM nodes (img/canvas) are leaf values
          target[key] && typeof target[key] === "object") {
        deepMerge(target[key], val);
      } else {
        target[key] = val;
      }
    });
  }

  function notify() {
    for (var i = 0; i < listeners.length; i++) listeners[i](state);
  }

  global.AIE = global.AIE || {};
  global.AIE.state = {
    get: function () { return state; },
    set: function (patch) { deepMerge(state, patch); notify(); },
    subscribe: function (fn) { listeners.push(fn); return fn; },

    // Convenience: is there anything renderable in the foreground?
    hasForeground: function () {
      return state.foreground.kind === "image" ||
             (state.foreground.kind === "monogram" && state.monogram.text.trim() !== "");
    }
  };
})(window);
