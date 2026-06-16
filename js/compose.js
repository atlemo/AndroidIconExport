/* compose.js — paints the icon onto a canvas at any pixel size. One code path
   feeds the live previews and every exported raster. Drawing happens in 108dp
   layer units via a canvas transform; `opts.viewport` renders the central 72dp
   region a launcher actually shows (so legacy/round/Play-Store rasters match the
   masked previews), otherwise the full 108dp layer (adaptive fg/bg). */
(function (global) {
  "use strict";

  var M = global.AIE.masks;
  var LAYER = M.LAYER, VIEWPORT = M.VIEWPORT, BLEED = M.BLEED;

  function drawBackground(ctx, st) {           // dp units (0..108)
    var bg = st.background;
    if (bg.kind === "image" && bg.img) {
      var nw = bg.natW || bg.img.naturalWidth || bg.img.width || LAYER;
      var nh = bg.natH || bg.img.naturalHeight || bg.img.height || LAYER;
      var ratio = Math.max(LAYER / nw, LAYER / nh);   // cover
      var w = nw * ratio, h = nh * ratio;
      ctx.drawImage(bg.img, (LAYER - w) / 2, (LAYER - h) / 2, w, h);
    } else {
      ctx.fillStyle = bg.color || "#ffffff";
      ctx.fillRect(0, 0, LAYER, LAYER);
    }
  }

  // Foreground placement, in 108dp layer units (size=108 => dp coords).
  function foregroundRect(size, st) {
    var fg = st.foreground;
    var k = size / LAYER;
    var box = st.scale * k;
    var cx = (LAYER / 2 + st.offX) * k;
    var cy = (LAYER / 2 + st.offY) * k;
    var nw = fg.natW || (fg.img && (fg.img.naturalWidth || fg.img.width)) || 1;
    var nh = fg.natH || (fg.img && (fg.img.naturalHeight || fg.img.height)) || 1;
    var ratio = Math.min(box / nw, box / nh);          // contain, preserve aspect
    var w = nw * ratio, h = nh * ratio;
    return { x: cx - w / 2, y: cy - h / 2, w: w, h: h };
  }

  function drawForeground(ctx, st) {           // dp units
    var fg = st.foreground;
    if (fg.kind === "none" || !fg.img) return;
    var r = foregroundRect(LAYER, st);
    ctx.drawImage(fg.img, r.x, r.y, r.w, r.h);
  }

  function newCanvas(size) {
    var c = document.createElement("canvas");
    c.width = size; c.height = size;
    return c;
  }

  global.AIE.compose = {
    foregroundRect: foregroundRect,

    /* Render to a fresh size×size canvas.
       opts.background / opts.foreground  toggle layers (default true)
       opts.mask        mask name to clip to
       opts.viewport    render the central 72dp viewport instead of the full
                        108dp layer (matches the masked preview cards) */
    layer: function (size, opts) {
      opts = opts || {};
      var st = global.AIE.state.get();
      var c = newCanvas(size);
      var ctx = c.getContext("2d");
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      var span = opts.viewport ? VIEWPORT : LAYER;   // dp width shown
      var origin = opts.viewport ? BLEED : 0;        // dp at the canvas's top-left
      var s = size / span;
      ctx.setTransform(s, 0, 0, s, -origin * s, -origin * s);   // dp -> px

      if (opts.background !== false) drawBackground(ctx, st);
      if (opts.foreground !== false) drawForeground(ctx, st);

      if (opts.mask && M.has(opts.mask)) {
        ctx.globalCompositeOperation = "destination-in";
        ctx.fillStyle = "#000";
        ctx.fill(new Path2D(M.path(opts.mask, origin, origin, span)));
        ctx.globalCompositeOperation = "source-over";
      }
      return c;
    },

    // Foreground-only canvas (transparent elsewhere) — the adaptive fg bitmap.
    foreground: function (size) { return this.layer(size, { background: false, foreground: true }); }
  };
})(window);
