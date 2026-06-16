/* monochrome.js — derives the Android 13+ themed-icon ("monochrome") layer from
   the foreground. The launcher tints this layer to match the user's theme, so
   the art just needs to be a solid silhouette. Vector when the foreground
   converted to a vector; otherwise a black-on-alpha bitmap. */
(function (global) {
  "use strict";
  var AIE = global.AIE;

  AIE.monochrome = {
    // Reuse the vector path data, forcing a single fill color.
    vector: function (svgText) {
      if (!AIE.vector || !svgText) return null;
      try { return AIE.vector.convert(svgText, { forceFill: "#FF000000", forceStroke: "#FF000000" }); }
      catch (e) { return null; }
    },

    // Flatten the foreground alpha into a solid black silhouette.
    bitmap: function (size) {
      var fg = AIE.compose.foreground(size);
      var c = document.createElement("canvas");
      c.width = size; c.height = size;
      var ctx = c.getContext("2d");
      ctx.drawImage(fg, 0, 0);
      ctx.globalCompositeOperation = "source-in";
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, size, size);
      return c;
    }
  };
})(window);
