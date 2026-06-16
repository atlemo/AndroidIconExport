/* xml.js — string templates for the Android XML resources. Reference forms
   (@drawable vs @mipmap, @color vs @mipmap) adapt to whether the foreground is
   a vector or bitmap and whether the background is a solid color or an image.
   opts.name is the base resource name (e.g. "gradient_1"); layers get
   "<name>_foreground", "<name>_background", "<name>_monochrome". */
(function (global) {
  "use strict";

  function base(opts) { return opts.name || "ic_launcher"; }
  function fgRef(opts) { return (opts.foregroundVector ? "@drawable/" : "@mipmap/") + base(opts) + "_foreground"; }
  function bgRef(opts) { return opts.backgroundColor ? ("@color/" + base(opts) + "_background") : ("@mipmap/" + base(opts) + "_background"); }
  function monoVector(opts) { return opts.monochromeVector !== undefined ? opts.monochromeVector : opts.foregroundVector; }
  function monoRef(opts) { return (monoVector(opts) ? "@drawable/" : "@mipmap/") + base(opts) + "_monochrome"; }

  function adaptiveIcon(opts) {
    opts = opts || {};
    var lines = [
      '<?xml version="1.0" encoding="utf-8"?>',
      '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">',
      '    <background android:drawable="' + bgRef(opts) + '"/>',
      '    <foreground android:drawable="' + fgRef(opts) + '"/>'
    ];
    if (opts.monochrome) {
      lines.push('    <monochrome android:drawable="' + monoRef(opts) + '"/>');
    }
    lines.push("</adaptive-icon>", "");
    return lines.join("\n");
  }

  function colors(hex, name) {
    return [
      '<?xml version="1.0" encoding="utf-8"?>',
      "<resources>",
      '    <color name="' + (name || "ic_launcher") + '_background">' + String(hex).toUpperCase() + "</color>",
      "</resources>",
      ""
    ].join("\n");
  }

  global.AIE = global.AIE || {};
  global.AIE.xml = { adaptiveIcon: adaptiveIcon, colors: colors };
})(window);
