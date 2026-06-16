/* preview.js — renders the live hero (108dp design canvas) and the four
   launcher-mask cards as inline SVG. Masks use <clipPath>; the same path data
   that drives them here drives the raster export, so what you see matches what
   ships. The mask cards crop to the central 72dp viewport (what a launcher
   actually shows); the hero shows the full 108dp layer with guides. */
(function (global) {
  "use strict";

  var AIE = global.AIE;
  var SVGNS = 'xmlns="http://www.w3.org/2000/svg"';

  function f(n) { return Math.round(n * 100) / 100; }
  function attr(s) { return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"); }

  /* ---------- themed-icon (Android 13+) preview ---------- */
  function hexToHsl(hex) {
    hex = String(hex || "#6750A4").replace("#", "");
    if (hex.length === 3) hex = hex.split("").map(function (c) { return c + c; }).join("");
    var r = parseInt(hex.substr(0, 2), 16) / 255, g = parseInt(hex.substr(2, 2), 16) / 255, b = parseInt(hex.substr(4, 2), 16) / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b), h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
  }
  // Derive launcher surface + icon tones from the accent (Material You-ish):
  // light theme = pale surface + deep icon; dark theme = dark surface + light icon.
  function tones(st) {
    var c = hexToHsl(st.themeColor);
    if (st.themeDark) {
      return { bg: "hsl(" + c.h + "," + Math.min(c.s, 36) + "%,26%)", fg: "hsl(" + c.h + "," + Math.min(c.s, 50) + "%,86%)" };
    }
    return { bg: "hsl(" + c.h + "," + Math.min(c.s, 40) + "%,90%)", fg: "hsl(" + c.h + "," + Math.min(c.s, 55) + "%,34%)" };
  }
  // Flatten the foreground to a solid tinted silhouette using its own alpha —
  // the same shape the monochrome layer exports, the way the OS tints it.
  function monoFilter(id, tint) {
    return '<filter id="' + id + '" x="-20%" y="-20%" width="140%" height="140%">' +
      '<feFlood flood-color="' + tint + '"/>' +
      '<feComposite in2="SourceAlpha" operator="in"/></filter>';
  }

  function backgroundMarkup(st) {
    if (st.themePreview) return '<rect x="0" y="0" width="108" height="108" fill="' + tones(st).bg + '"/>';
    if (st.background.kind === "image" && st.background.src) {
      return '<image href="' + attr(st.background.src) + '" x="0" y="0" width="108" height="108" preserveAspectRatio="xMidYMid slice"/>';
    }
    return '<rect x="0" y="0" width="108" height="108" fill="' + attr(st.background.color) + '"/>';
  }

  function foregroundMarkup(st, filterId) {
    var fg = st.foreground;
    if (fg.kind === "none" || !fg.src) return "";
    var r = AIE.compose.foregroundRect(108, st); // size 108 -> dp units
    var filt = (st.themePreview && filterId) ? ' filter="url(#' + filterId + ')"' : "";
    return '<image href="' + attr(fg.src) + '" x="' + f(r.x) + '" y="' + f(r.y) +
           '" width="' + f(r.w) + '" height="' + f(r.h) + '" preserveAspectRatio="xMidYMid meet"' + filt + '/>';
  }

  function guidesMarkup(st, withViewport) {
    var g = "";
    if (withViewport && st.guides.viewport) {
      g += '<rect x="18" y="18" width="72" height="72" fill="none" stroke="#fff" stroke-opacity="0.45" stroke-width="0.7" stroke-dasharray="3 2.5"/>';
    }
    if (st.guides.safe) {
      g += '<circle cx="54" cy="54" r="33" fill="none" stroke="#fff" stroke-opacity="0.7" stroke-width="0.7" stroke-dasharray="3 2"/>';
    }
    return g;
  }

  function emptyHintMarkup(st) {
    if (AIE.state.hasForeground()) return "";
    return '<text x="54" y="55" text-anchor="middle" dominant-baseline="central" ' +
           'fill="#fff" fill-opacity="0.55" font-size="6" font-family="sans-serif">add foreground art</text>';
  }

  function heroSVG(st) {
    var defs = st.themePreview ? "<defs>" + monoFilter("mf-hero", tones(st).fg) + "</defs>" : "";
    return '<svg viewBox="0 0 108 108" ' + SVGNS + '>' + defs +
      backgroundMarkup(st) + foregroundMarkup(st, "mf-hero") +
      emptyHintMarkup(st) + guidesMarkup(st, true) +
      '</svg>';
  }

  function maskSVG(st, name) {
    var id = "clip-" + name, fid = "mf-" + name; // mask names are unique across the grid
    var filt = st.themePreview ? monoFilter(fid, tones(st).fg) : "";
    return '<svg viewBox="18 18 72 72" ' + SVGNS + '>' +
      '<defs><clipPath id="' + id + '"><path d="' + AIE.masks.path(name, 18, 18, 72) + '"/></clipPath>' + filt + "</defs>" +
      '<g clip-path="url(#' + id + ')">' + backgroundMarkup(st) + foregroundMarkup(st, fid) + "</g>" +
      guidesMarkup(st, false) +
      "</svg>";
  }

  var hero, grid;

  function render() {
    var st = AIE.state.get();
    hero.innerHTML = heroSVG(st);

    var html = "";
    AIE.masks.order.forEach(function (name) {
      html += '<div class="mask-card"><div class="stage">' + maskSVG(st, name) +
              '</div><span class="label">' + AIE.masks.labels[name] + "</span></div>";
    });
    grid.innerHTML = html;
  }

  AIE.preview = {
    mount: function () {
      hero = document.getElementById("hero-stage");
      grid = document.getElementById("mask-grid");
      AIE.state.subscribe(render);
      render();
    }
  };
})(window);
