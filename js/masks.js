/* masks.js — launcher mask geometry, shared by previews (SVG clipPath) and
   raster export (Path2D). All paths are generated for a square box (x, y, side)
   so the same definitions work at any size and coordinate space. */
(function (global) {
  "use strict";

  // Rounded rectangle with independent corner radii [tl, tr, br, bl].
  function roundRect(x, y, s, r) {
    var tl = r[0], tr = r[1], br = r[2], bl = r[3];
    return [
      "M", x + tl, y,
      "H", x + s - tr,
      "A", tr, tr, 0, 0, 1, x + s, y + tr,
      "V", y + s - br,
      "A", br, br, 0, 0, 1, x + s - br, y + s,
      "H", x + bl,
      "A", bl, bl, 0, 0, 1, x, y + s - bl,
      "V", y + tl,
      "A", tl, tl, 0, 0, 1, x + tl, y,
      "Z"
    ].join(" ");
  }

  // Superellipse |x/a|^n + |y/a|^n = 1, sampled to a smooth closed path.
  // n=4 gives the classic "squircle" (between a circle n=2 and a square n=∞).
  function superellipse(x, y, s, n) {
    var cx = x + s / 2, cy = y + s / 2, a = s / 2, steps = 96, out = [];
    for (var i = 0; i <= steps; i++) {
      var t = (i / steps) * 2 * Math.PI;
      var ct = Math.cos(t), st = Math.sin(t);
      var px = cx + a * Math.sign(ct) * Math.pow(Math.abs(ct), 2 / n);
      var py = cy + a * Math.sign(st) * Math.pow(Math.abs(st), 2 / n);
      out.push((i === 0 ? "M" : "L") + px.toFixed(3) + " " + py.toFixed(3));
    }
    return out.join(" ") + " Z";
  }

  var defs = {
    circle:   function (x, y, s) { var r = s / 2;      return roundRect(x, y, s, [r, r, r, r]); },
    squircle: function (x, y, s) {                     return superellipse(x, y, s, 4); },
    rounded:  function (x, y, s) { var r = s * 0.18;   return roundRect(x, y, s, [r, r, r, r]); },
    teardrop: function (x, y, s) { var b = s / 2, sm = s * 0.08; return roundRect(x, y, s, [sm, b, b, b]); },
    square:   function (x, y, s) { var r = s * 0.04;   return roundRect(x, y, s, [r, r, r, r]); }
  };

  global.AIE = global.AIE || {};
  global.AIE.masks = {
    // Adaptive-icon geometry, in dp (108dp layer space).
    LAYER: 108,     // full layer canvas
    VIEWPORT: 72,   // central region the launcher actually shows
    SAFE: 66,       // safe-zone diameter — keep key art inside this
    BLEED: 18,      // (LAYER - VIEWPORT) / 2, reserved for parallax

    order: ["circle", "squircle", "rounded", "teardrop"],
    labels: {
      circle: "Circle", squircle: "Squircle", rounded: "Rounded square",
      teardrop: "Teardrop", square: "Square"
    },
    has: function (name) { return Object.prototype.hasOwnProperty.call(defs, name); },
    // SVG path data for a square box. Defaults to squircle for unknown names.
    path: function (name, x, y, s) { return (defs[name] || defs.squircle)(x, y, s); }
  };
})(window);
