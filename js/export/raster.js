/* raster.js — turns the composited canvas into PNG bytes at each density.
   Adaptive layers render at 108dp (×1..×4); legacy icons at 48dp (×1..×4). */
(function (global) {
  "use strict";
  var AIE = global.AIE;

  var DENSITIES = [
    { dir: "mdpi",    legacy: 48,  layer: 108 },
    { dir: "hdpi",    legacy: 72,  layer: 162 },
    { dir: "xhdpi",   legacy: 96,  layer: 216 },
    { dir: "xxhdpi",  legacy: 144, layer: 324 },
    { dir: "xxxhdpi", legacy: 192, layer: 432 }
  ];

  // Canvas -> PNG Uint8Array. Prefers toBlob; falls back to a data-URL decode.
  function toBytes(canvas) {
    return new Promise(function (resolve, reject) {
      if (canvas.toBlob) {
        canvas.toBlob(function (blob) {
          if (!blob) { reject(new Error("toBlob returned null")); return; }
          var r = new FileReader();
          r.onload = function () { resolve(new Uint8Array(r.result)); };
          r.onerror = function () { reject(new Error("blob read failed")); };
          r.readAsArrayBuffer(blob);
        }, "image/png");
      } else {
        try {
          var b64 = canvas.toDataURL("image/png").split(",")[1];
          var bin = atob(b64), out = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
          resolve(out);
        } catch (e) { reject(e); }
      }
    });
  }

  AIE.raster = {
    DENSITIES: DENSITIES,
    toBytes: toBytes,

    // Adaptive foreground layer (108dp), transparent background.
    foreground: function (layerPx) { return toBytes(AIE.compose.foreground(layerPx)); },

    // Adaptive background layer as a bitmap (108dp) — only used for image backgrounds.
    background: function (layerPx) { return toBytes(AIE.compose.layer(layerPx, { foreground: false })); },

    // Legacy square icon: the visible 72dp viewport, masked to the chosen shape
    // (so it matches the preview cards, not the full-bleed layer).
    legacy: function (legacyPx, shape) { return toBytes(AIE.compose.layer(legacyPx, { viewport: true, mask: shape })); },

    // Legacy round icon, masked to a circle.
    round: function (legacyPx) { return toBytes(AIE.compose.layer(legacyPx, { viewport: true, mask: "circle" })); },

    // Themed-icon bitmap — full 108dp adaptive layer (the OS masks it).
    monochrome: function (layerPx) { return toBytes(AIE.monochrome.bitmap(layerPx)); },

    // Google Play listing icon, 512px, full square viewport (no mask; Google rounds it).
    playStore: function () { return toBytes(AIE.compose.layer(512, { viewport: true })); }
  };
})(window);
