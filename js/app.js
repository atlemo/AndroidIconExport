/* app.js — wires the DOM controls to state, handles uploads/monogram/drag-drop,
   and triggers export. Export-module calls are guarded so the previewer works
   even before those modules load. */
(function (global) {
  "use strict";

  var AIE = global.AIE;
  var $ = function (id) { return document.getElementById(id); };

  // Once the user edits the name field we stop auto-filling it from uploads.
  var nameTouched = false;
  function deriveName(filename) {
    var base = String(filename || "").replace(/\.[^.]+$/, "");
    return AIE.bundle.sanitizeName(base);
  }

  /* ---------- small utilities ---------- */
  function loadImage(src) {
    return new Promise(function (res, rej) {
      var img = new Image();
      img.onload = function () { res(img); };
      img.onerror = function () { rej(new Error("image load failed")); };
      img.src = src;
    });
  }
  function svgDataUrl(svgText) {
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgText);
  }
  function xmlEscape(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function parseSvgSize(svgText) {
    try {
      var doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
      if (doc.querySelector("parsererror")) return { w: 108, h: 108 };
      var svg = doc.querySelector("svg");
      var w = parseFloat(svg.getAttribute("width"));
      var h = parseFloat(svg.getAttribute("height"));
      var vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number).filter(function (n) { return !isNaN(n); });
      if ((!w || !h) && vb.length === 4) { w = vb[2]; h = vb[3]; }
      if (!w || !h) { w = h = 108; }
      return { w: w, h: h };
    } catch (e) { return { w: 108, h: 108 }; }
  }
  function tryVector(svgText) {
    try { return (AIE.vector && svgText) ? AIE.vector.convert(svgText) : null; }
    catch (e) { return null; }
  }
  // SVGs decode into an <img> at their intrinsic size, so drawing them large
  // upscales a tiny bitmap (pixelated). Force a big intrinsic size (preserving
  // aspect) so every canvas draw is a crisp downscale.
  function highResSvg(svgText, target) {
    target = target || 1024;
    try {
      var doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
      if (doc.querySelector("parsererror")) return svgText;
      var svg = doc.querySelector("svg");
      var vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number).filter(function (n) { return !isNaN(n); });
      var w0 = parseFloat(svg.getAttribute("width")), h0 = parseFloat(svg.getAttribute("height"));
      var aw, ah;
      if (vb.length === 4) { aw = vb[2]; ah = vb[3]; }
      else if (w0 && h0) { aw = w0; ah = h0; }
      if (!aw || !ah) { aw = ah = target; }
      // A viewBox is required for width/height to actually scale the content —
      // without one, enlarging width/height leaves the art at its original size.
      if (vb.length !== 4) svg.setAttribute("viewBox", "0 0 " + aw + " " + ah);
      var k = target / Math.max(aw, ah);
      svg.setAttribute("width", Math.round(aw * k));
      svg.setAttribute("height", Math.round(ah * k));
      return new XMLSerializer().serializeToString(svg);
    } catch (e) { return svgText; }
  }

  // Rasterize an SVG to a high-res canvas ONCE so exported bitmaps stay crisp in
  // every browser. Safari/Firefox cache an SVG <img> at its intrinsic size and
  // upscale on draw; a pre-rendered raster canvas downscales cleanly everywhere.
  // The original SVG data URL is still used for the (vector) live preview.
  function svgToCanvas(svgText) {
    var size = parseSvgSize(svgText);
    var TARGET = 1024;
    var k = TARGET / Math.max(size.w, size.h);
    var rw = Math.max(1, Math.round(size.w * k)), rh = Math.max(1, Math.round(size.h * k));
    return loadImage(svgDataUrl(highResSvg(svgText, TARGET))).then(function (img) {
      var c = document.createElement("canvas");
      c.width = rw; c.height = rh;
      var ctx = c.getContext("2d");
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, rw, rh);
      return { canvas: c, w: size.w, h: size.h };
    });
  }

  var toastTimer;
  function toast(msg, isError) {
    var el = $("toast");
    if (!el) { el = document.createElement("div"); el.id = "toast"; el.className = "toast"; document.body.appendChild(el); }
    el.textContent = msg;
    el.className = "toast show" + (isError ? " error" : "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = "toast" + (isError ? " error" : ""); }, 3200);
  }

  /* ---------- monogram & sample art ---------- */
  function monogramSVG(text, color) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
      '<text x="50" y="54" text-anchor="middle" dominant-baseline="middle" ' +
      'font-family="-apple-system, Segoe UI, Roboto, sans-serif" font-weight="700" ' +
      'font-size="60" fill="' + color + '">' + xmlEscape(text) + "</text></svg>";
  }
  var SAMPLE_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">' +
    '<path fill="#ffffff" d="M54 22c11 0 19 13 19 30 0 7-2 14-5 20H40c-3-6-5-13-5-20 0-17 8-30 19-30z"/>' +
    '<circle cx="54" cy="44" r="8" fill="#3ddc84"/>' +
    '<path fill="#e9eef2" d="M35 64l-9 9v11l13-8z"/>' +
    '<path fill="#e9eef2" d="M73 64l9 9v11l-13-8z"/>' +
    '<path fill="#ffd166" d="M47 74h14l-7 14z"/></svg>';

  /* ---------- foreground setters ---------- */
  function setSvgForeground(svgText, name) {
    svgToCanvas(svgText).then(function (r) {
      AIE.state.set({ foreground: {
        kind: "image", img: r.canvas, src: svgDataUrl(svgText), svgText: svgText,
        vectorXml: tryVector(svgText), natW: r.w, natH: r.h, name: name || "foreground.svg"
      } });
      onForegroundChanged();
    }).catch(function () { toast("Could not load that SVG", true); });
  }
  function setRasterForeground(dataUrl, name) {
    loadImage(dataUrl).then(function (img) {
      AIE.state.set({ foreground: {
        kind: "image", img: img, src: dataUrl, svgText: null, vectorXml: null,
        natW: img.naturalWidth, natH: img.naturalHeight, name: name || "foreground.png"
      } });
      onForegroundChanged();
      if (Math.max(img.naturalWidth, img.naturalHeight) < 512) {
        toast("Low-res foreground (" + img.naturalWidth + "×" + img.naturalHeight +
          ") — it'll look soft at high densities. Use an SVG or a ≥512px image.", true);
      }
    }).catch(function () { toast("Could not load that image", true); });
  }
  function clearForeground() {
    AIE.state.set({ foreground: { kind: "none", img: null, src: null, svgText: null, vectorXml: null, natW: 0, natH: 0, name: "" } });
    $("monogram-toggle").checked = false;
    $("monogram-fields").hidden = true;
    $("fg-dropzone").classList.remove("has-file");
    onForegroundChanged();
  }
  function applyMonogram() {
    var text = ($("monogram-text").value || "").trim() || "A";
    var color = $("monogram-color").value;
    var svg = monogramSVG(text, color);
    svgToCanvas(svg).then(function (r) {
      AIE.state.set({
        monogram: { text: text, color: color },
        foreground: { kind: "monogram", img: r.canvas, src: svgDataUrl(svg), svgText: svg, vectorXml: null, natW: r.w, natH: r.h, name: "foreground.svg" }
      });
      onForegroundChanged();
    });
  }
  function handleForegroundFile(file) {
    if (!file) return;
    if (!nameTouched) {
      var nm = deriveName(file.name);
      $("icon-name").value = nm;
      AIE.state.set({ iconName: nm });
    }
    $("monogram-toggle").checked = false;
    $("monogram-fields").hidden = true;
    $("fg-dropzone").classList.add("has-file");
    var isSvg = /svg/i.test(file.type) || /\.svg$/i.test(file.name);
    var reader = new FileReader();
    if (isSvg) {
      reader.onload = function () { setSvgForeground(reader.result, file.name); };
      reader.readAsText(file);
    } else {
      reader.onload = function () { setRasterForeground(reader.result, file.name); };
      reader.readAsDataURL(file);
    }
  }

  /* ---------- background image ---------- */
  function setBackgroundImage(file) {
    if (!file) return;
    var isSvg = /svg/i.test(file.type) || /\.svg$/i.test(file.name);
    var reader = new FileReader();
    reader.onload = function () {
      var srcOrText = reader.result;
      if (isSvg) {
        svgToCanvas(srcOrText).then(function (r) {
          AIE.state.set({ background: { kind: "image", img: r.canvas, src: svgDataUrl(srcOrText), svgText: srcOrText, natW: r.w, natH: r.h } });
          $("bg-dropzone").classList.add("has-file");
          onSettingsChanged();
        });
      } else {
        loadImage(srcOrText).then(function (img) {
          AIE.state.set({ background: { kind: "image", img: img, src: srcOrText, svgText: null, natW: img.naturalWidth, natH: img.naturalHeight } });
          $("bg-dropzone").classList.add("has-file");
          onSettingsChanged();
        });
      }
    };
    if (isSvg) reader.readAsText(file); else reader.readAsDataURL(file);
  }

  /* ---------- derived UI (badge, export state, xml, manifest) ---------- */
  function effectiveName() {
    var st = AIE.state.get();
    return (AIE.bundle && AIE.bundle.sanitizeName) ? AIE.bundle.sanitizeName(st.iconName) : (st.iconName || "ic_launcher");
  }
  function exportOpts() {
    var st = AIE.state.get();
    return {
      name: effectiveName(),
      foregroundVector: !!st.foreground.vectorXml,
      backgroundColor: st.background.kind === "color",
      monochrome: !!st.monochrome,
      shape: st.legacyShape,
      tier: st.tier
    };
  }
  function onForegroundChanged() { onSettingsChanged(); }
  function onSettingsChanged() {
    var st = AIE.state.get();
    var has = AIE.state.hasForeground();

    $("export-btn").disabled = !has;
    $("export-hint").textContent = has
      ? "Bundles a res/ folder ready to drop into your Android project."
      : "Add a foreground or pick a monogram to enable export.";

    var fmt = "—", cls = "badge";
    if (has) {
      if (st.foreground.vectorXml) { fmt = "vector (SVG)"; cls = "badge vector"; }
      else {
        var ms = Math.max(st.foreground.natW || 0, st.foreground.natH || 0);
        var lowRes = st.foreground.kind === "image" && !st.foreground.svgText && ms > 0 && ms < 512;
        fmt = lowRes ? "raster · low-res" : "raster (PNG)";
        cls = "badge raster";
      }
    }
    var badge = $("format-badge");
    badge.textContent = "foreground: " + fmt;
    badge.className = cls;

    var eff = effectiveName();
    $("name-hint").innerHTML = 'Files use <code>' + eff + '</code> — e.g. <code>' + eff +
      '.xml</code>, <code>' + eff + '_foreground</code>.';

    if (AIE.xml) {
      $("xml-preview").textContent = AIE.xml.adaptiveIcon(exportOpts());
    }
    updateManifest();
  }
  function updateManifest() {
    var list = $("manifest-list");
    if (!list || !AIE.bundle || !AIE.bundle.plan) return;
    var files = AIE.bundle.plan(exportOpts());
    list.innerHTML = files.map(function (p) {
      var isDir = /\/$/.test(p);
      return '<li class="' + (isDir ? "dir" : "") + '">' + p + "</li>";
    }).join("");
  }

  /* ---------- export ---------- */
  function doExport() {
    if (!AIE.bundle || !AIE.bundle.download) { toast("Export module not loaded", true); return; }
    var btn = $("export-btn");
    btn.disabled = true;
    var label = btn.textContent;
    btn.textContent = "Building…";
    AIE.bundle.download().then(function (info) {
      if (info.foregroundFallback) {
        toast("Exported " + info.fileCount + " files — foreground saved as PNG (this SVG can't be a vector drawable)");
      } else {
        toast("Exported " + info.fileCount + " files (" + info.kb + " KB)");
      }
    }).catch(function (e) {
      console.error(e);
      toast("Export failed: " + (e && e.message ? e.message : e), true);
    }).then(function () {
      btn.textContent = label;
      onSettingsChanged();
    });
  }

  /* ---------- drag & drop helper ---------- */
  function wireDropzone(zone, input, onFile) {
    zone.addEventListener("click", function () { input.click(); });
    zone.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); }
    });
    input.addEventListener("change", function () { if (input.files[0]) onFile(input.files[0]); input.value = ""; });
    ["dragenter", "dragover"].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.add("drag"); });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      zone.addEventListener(ev, function (e) { e.preventDefault(); zone.classList.remove("drag"); });
    });
    zone.addEventListener("drop", function (e) {
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) onFile(file);
    });
  }

  /* ---------- init ---------- */
  function init() {
    AIE.preview.mount();

    // Icon name
    $("icon-name").addEventListener("input", function () {
      nameTouched = true;
      AIE.state.set({ iconName: this.value });
      onSettingsChanged();
    });

    // Foreground
    wireDropzone($("fg-dropzone"), $("fg-input"), handleForegroundFile);
    $("fg-sample").addEventListener("click", function () { setSvgForeground(SAMPLE_SVG, "sample-rocket.svg"); });
    $("fg-clear").addEventListener("click", clearForeground);
    $("monogram-toggle").addEventListener("change", function () {
      var on = this.checked;
      $("monogram-fields").hidden = !on;
      if (on) { $("fg-dropzone").classList.remove("has-file"); applyMonogram(); }
      else { clearForeground(); }
    });
    $("monogram-text").addEventListener("input", function () { if ($("monogram-toggle").checked) applyMonogram(); });
    $("monogram-color").addEventListener("input", function () { if ($("monogram-toggle").checked) applyMonogram(); });

    // Placement
    $("scale").addEventListener("input", function () {
      AIE.state.set({ scale: +this.value }); $("scale-val").textContent = this.value + "dp";
    });
    $("offx").addEventListener("input", function () { AIE.state.set({ offX: +this.value }); $("offx-val").textContent = this.value; });
    $("offy").addEventListener("input", function () { AIE.state.set({ offY: +this.value }); $("offy-val").textContent = this.value; });

    // Background
    function setBgType(kind) {
      $("bg-type-color").classList.toggle("active", kind === "color");
      $("bg-type-image").classList.toggle("active", kind === "image");
      $("bg-color-field").hidden = kind !== "color";
      $("bg-dropzone").hidden = kind !== "image";
      AIE.state.set({ background: { kind: kind } });
      onSettingsChanged();
    }
    $("bg-type-color").addEventListener("click", function () { setBgType("color"); });
    $("bg-type-image").addEventListener("click", function () { setBgType("image"); });
    $("bg-color").addEventListener("input", function () { AIE.state.set({ background: { color: this.value } }); onSettingsChanged(); });
    wireDropzone($("bg-dropzone"), $("bg-input"), setBackgroundImage);

    // Options
    $("mono-toggle").addEventListener("change", function () { AIE.state.set({ monochrome: this.checked }); onSettingsChanged(); });
    $("guide-safe").addEventListener("change", function () { AIE.state.set({ guides: { safe: this.checked } }); });
    $("guide-viewport").addEventListener("change", function () { AIE.state.set({ guides: { viewport: this.checked } }); });

    // Themed-icon preview (preview-only; doesn't affect export)
    $("theme-preview").addEventListener("change", function () {
      $("theme-fields").hidden = !this.checked;
      AIE.state.set({ themePreview: this.checked });
    });
    $("theme-color").addEventListener("input", function () { AIE.state.set({ themeColor: this.value }); });
    function setThemeMode(dark) {
      $("theme-light").classList.toggle("active", !dark);
      $("theme-dark").classList.toggle("active", dark);
      AIE.state.set({ themeDark: dark });
    }
    $("theme-light").addEventListener("click", function () { setThemeMode(false); });
    $("theme-dark").addEventListener("click", function () { setThemeMode(true); });

    // Export
    Array.prototype.forEach.call(document.getElementsByName("tier"), function (radio) {
      radio.addEventListener("change", function () {
        var patch = { tier: this.value };
        AIE.state.set(patch);
        if (this.value === "full") { $("mono-toggle").checked = true; AIE.state.set({ monochrome: true }); }
        onSettingsChanged();
      });
    });
    $("legacy-shape").addEventListener("change", function () { AIE.state.set({ legacyShape: this.value }); onSettingsChanged(); });
    $("round-toggle").addEventListener("change", function () { AIE.state.set({ roundIcon: this.checked }); onSettingsChanged(); });
    $("export-btn").addEventListener("click", doExport);
    $("copy-xml").addEventListener("click", function () {
      var txt = $("xml-preview").textContent;
      if (navigator.clipboard) {
        navigator.clipboard.writeText(txt).then(function () { toast("Copied ic_launcher.xml"); }, function () { toast("Copy failed", true); });
      } else { toast("Clipboard unavailable", true); }
    });

    onSettingsChanged();
  }

  AIE.app = { init: init, toast: toast };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(window);
