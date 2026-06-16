/* bundle.js — assembles the res/ tree for the selected tier, zips it, and
   triggers the download. Inclusion rules:
     adaptive XML + foreground + background   always
     legacy + round PNGs (×5 densities)       Standard & Full
     monochrome themed layer                  when the toggle is on (any tier)
     512px Play Store icon                    Full only
   Foreground/background/monochrome reference forms switch between @drawable
   (vector) and @mipmap (bitmap) automatically. */
(function (global) {
  "use strict";
  var AIE = global.AIE;
  var DENS = AIE.raster.DENSITIES;

  // Coerce any input into a valid Android resource name: lowercase a-z/0-9/_,
  // starting with a letter. Falls back to "ic_launcher".
  function sanitizeName(raw) {
    var s = String(raw == null ? "" : raw).trim().toLowerCase()
      .replace(/[^a-z0-9_]+/g, "_")   // spaces, hyphens, anything else -> _
      .replace(/_+/g, "_")            // collapse runs
      .replace(/^_+|_+$/g, "");       // trim leading/trailing _
    if (!s || !/^[a-z]/.test(s)) s = s ? "ic_" + s : "ic_launcher";
    return s;
  }

  // Resolve everything export needs from the current state.
  function descriptor() {
    var st = AIE.state.get();
    var fgVector = !!st.foreground.vectorXml;
    return {
      name: sanitizeName(st.iconName),
      tier: st.tier,
      fgVector: fgVector,
      bgColor: st.background.kind === "color",
      bgColorHex: st.background.color,
      mono: !!st.monochrome,
      monoVector: fgVector,            // monochrome reuses the vector when we have one
      shape: st.legacyShape,
      roundIcon: st.roundIcon !== false, // emit the _round variant (Nougat legacy)
      // an uploaded SVG that failed to vectorize -> raster fallback worth flagging
      fallback: st.foreground.kind === "image" && !!st.foreground.svgText && !fgVector,
      svgText: st.foreground.svgText
    };
  }

  function each(fn) { DENS.forEach(fn); }
  function mip(dir, file) { return "res/mipmap-" + dir + "/" + file; }
  function anydpi(file) { return "res/mipmap-anydpi-v26/" + file; }

  // Just the paths, for the manifest preview.
  function plan() {
    var d = descriptor(), n = d.name, paths = [];
    paths.push(anydpi(n + ".xml"));
    if (d.roundIcon) paths.push(anydpi(n + "_round.xml"));

    if (d.fgVector) paths.push("res/drawable/" + n + "_foreground.xml");
    else each(function (dn) { paths.push(mip(dn.dir, n + "_foreground.png")); });

    if (d.bgColor) paths.push("res/values/" + n + "_background.xml");
    else each(function (dn) { paths.push(mip(dn.dir, n + "_background.png")); });

    if (d.tier !== "minimal") {
      each(function (dn) { paths.push(mip(dn.dir, n + ".png")); });
      if (d.roundIcon) each(function (dn) { paths.push(mip(dn.dir, n + "_round.png")); });
    }
    if (d.mono) {
      if (d.monoVector) paths.push("res/drawable/" + n + "_monochrome.xml");
      else each(function (dn) { paths.push(mip(dn.dir, n + "_monochrome.png")); });
    }
    if (d.tier === "full") paths.push(n + "-playstore.png");
    // wrap everything in a top-level folder named after the icon
    return paths.map(function (p) { return n + "/" + p; });
  }

  // Build the actual file bytes (async because rasters go through canvas.toBlob).
  function build() {
    var d = descriptor();
    var n = d.name;
    var st = AIE.state.get();
    var files = [], tasks = [];
    function pngTask(promise, name) {
      tasks.push(promise.then(function (bytes) { files.push({ name: name, data: bytes }); }));
    }

    var adaptive = AIE.xml.adaptiveIcon({
      name: n, foregroundVector: d.fgVector, backgroundColor: d.bgColor,
      monochrome: d.mono, monochromeVector: d.monoVector
    });
    files.push({ name: anydpi(n + ".xml"), data: adaptive });
    if (d.roundIcon) files.push({ name: anydpi(n + "_round.xml"), data: adaptive });

    // foreground
    if (d.fgVector) {
      files.push({ name: "res/drawable/" + n + "_foreground.xml", data: st.foreground.vectorXml });
    } else {
      each(function (dn) { pngTask(AIE.raster.foreground(dn.layer), mip(dn.dir, n + "_foreground.png")); });
    }

    // background
    if (d.bgColor) {
      files.push({ name: "res/values/" + n + "_background.xml", data: AIE.xml.colors(d.bgColorHex, n) });
    } else {
      each(function (dn) { pngTask(AIE.raster.background(dn.layer), mip(dn.dir, n + "_background.png")); });
    }

    // legacy + round (Standard & Full)
    if (d.tier !== "minimal") {
      each(function (dn) {
        pngTask(AIE.raster.legacy(dn.legacy, d.shape), mip(dn.dir, n + ".png"));
        if (d.roundIcon) pngTask(AIE.raster.round(dn.legacy), mip(dn.dir, n + "_round.png"));
      });
    }

    // monochrome themed layer
    if (d.mono) {
      var mv = d.monoVector ? AIE.monochrome.vector(d.svgText) : null;
      if (mv) files.push({ name: "res/drawable/" + n + "_monochrome.xml", data: mv });
      else each(function (dn) { pngTask(AIE.raster.monochrome(dn.layer), mip(dn.dir, n + "_monochrome.png")); });
    }

    // Play Store icon (Full)
    if (d.tier === "full") pngTask(AIE.raster.playStore(), n + "-playstore.png");

    return Promise.all(tasks).then(function () {
      // wrap everything under a top-level folder named after the icon
      files.forEach(function (f) { f.name = n + "/" + f.name; });
      // stable, readable ordering
      files.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0; });
      return { files: files, fallback: d.fallback, name: n };
    });
  }

  function download() {
    return build().then(function (res) {
      var bytes = AIE.zip.create(res.files);
      var blob = new Blob([bytes], { type: "application/zip" });
      var url = URL.createObjectURL(blob);
      var a = document.createElement("a");
      a.href = url;
      a.download = res.name + ".zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      return { fileCount: res.files.length, kb: Math.round(bytes.length / 1024), foregroundFallback: res.fallback };
    });
  }

  AIE.bundle = { descriptor: descriptor, plan: plan, build: build, download: download, sanitizeName: sanitizeName };
})(window);
