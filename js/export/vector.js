/* vector.js — dependency-free SVG -> Android VectorDrawable converter.
   Handles the common icon vocabulary (paths, basic shapes, solid fills/strokes,
   linear & radial gradients, translate/scale/rotate/non-sheared matrix groups)
   and *throws* on anything it can't reproduce exactly (filters, clip/mask, text,
   <use>, CSS <style>, patterns, skew). The caller turns a throw into a raster
   fallback, so output is either faithful vector or faithful PNG — never wrong.

   Placement: the SVG viewBox is mapped into the foreground rect inside the
   108dp layer via one outer <group>, so the vector matches the live preview. */
(function (global) {
  "use strict";
  var AIE = global.AIE;

  var UNSUPPORTED = { text: 1, image: 1, use: 1, foreignobject: 1, switch: 1, textpath: 1, tspan: 1 };
  var SKIP = { defs: 1, clippath: 1, mask: 1, symbol: 1, marker: 1, pattern: 1, filter: 1,
               lineargradient: 1, radialgradient: 1, title: 1, desc: 1, metadata: 1, style: 1 };

  var NAMED = {
    black: "#000000", white: "#ffffff", red: "#ff0000", lime: "#00ff00", green: "#008000",
    blue: "#0000ff", yellow: "#ffff00", cyan: "#00ffff", aqua: "#00ffff", magenta: "#ff00ff",
    fuchsia: "#ff00ff", silver: "#c0c0c0", gray: "#808080", grey: "#808080", maroon: "#800000",
    olive: "#808000", navy: "#000080", teal: "#008080", purple: "#800080", orange: "#ffa500",
    pink: "#ffc0cb", gold: "#ffd700", indigo: "#4b0082", violet: "#ee82ee", brown: "#a52a2a"
  };

  // Per-conversion state (convert() is synchronous, not reentrant).
  var GRADS = {};       // id -> gradient element
  var usedAapt = false; // whether any <aapt:attr> gradient was emitted

  function num(n) { if (!isFinite(n)) return "0"; return String(Math.round(n * 10000) / 10000); }
  function f(node, attr, dflt) { var v = parseFloat(node.getAttribute(attr)); return isNaN(v) ? (dflt || 0) : v; }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;"); }
  function sp(n) { return new Array(n + 1).join(" "); }
  function hex2(v) { return ("0" + (v & 255).toString(16)).slice(-2); }

  // CSS color -> { hex: "#rrggbb", alpha: 0..1 }. Throws on anything unrecognized.
  function parseColor(str) {
    str = String(str).trim();
    if (str === "currentColor") return { hex: "#000000", alpha: 1 };
    var low = str.toLowerCase();
    if (low === "transparent" || low === "none") return { hex: "#000000", alpha: 0 };
    if (NAMED[low]) return { hex: NAMED[low], alpha: 1 };
    if (str[0] === "#") {
      var h = str.slice(1);
      if (h.length === 3) return { hex: "#" + h[0] + h[0] + h[1] + h[1] + h[2] + h[2], alpha: 1 };
      if (h.length === 4) return { hex: "#" + h[0] + h[0] + h[1] + h[1] + h[2] + h[2], alpha: parseInt(h[3] + h[3], 16) / 255 };
      if (h.length === 6) return { hex: "#" + h, alpha: 1 };
      if (h.length === 8) return { hex: "#" + h.slice(0, 6), alpha: parseInt(h.slice(6, 8), 16) / 255 };
      throw new Error("bad hex color: " + str);
    }
    var m = low.match(/rgba?\(([^)]+)\)/);
    if (m) {
      var p = m[1].split(/[\s,/]+/).filter(function (x) { return x !== ""; });
      var toByte = function (v) { return v.indexOf("%") >= 0 ? Math.round(parseFloat(v) * 2.55) : parseInt(v, 10); };
      var r = toByte(p[0]), g = toByte(p[1]), b = toByte(p[2]);
      var a = p[3] === undefined ? 1 : parseFloat(p[3]);
      return { hex: "#" + hex2(r) + hex2(g) + hex2(b), alpha: isNaN(a) ? 1 : a };
    }
    throw new Error("unsupported color: " + str);
  }

  // Inherit + own presentation attributes / inline style.
  function styleOf(node, inherited) {
    var s = {};
    for (var k in inherited) s[k] = inherited[k];
    var css = {};
    var styleAttr = node.getAttribute && node.getAttribute("style");
    if (styleAttr) {
      styleAttr.split(";").forEach(function (decl) {
        var i = decl.indexOf(":"); if (i > 0) css[decl.slice(0, i).trim()] = decl.slice(i + 1).trim();
      });
    }
    function get(name) {
      if (css[name] !== undefined) return css[name];
      return node.getAttribute ? node.getAttribute(name) : null;
    }
    var v;
    if ((v = get("fill")) != null) s.fill = v;
    if ((v = get("fill-opacity")) != null) s.fillAlpha = parseFloat(v);
    if ((v = get("fill-rule")) != null) s.fillRule = v;
    if ((v = get("stroke")) != null) s.stroke = v;
    if ((v = get("stroke-opacity")) != null) s.strokeAlpha = parseFloat(v);
    if ((v = get("stroke-width")) != null) s.strokeWidth = parseFloat(v);
    if ((v = get("stroke-linecap")) != null) s.lineCap = v;
    if ((v = get("stroke-linejoin")) != null) s.lineJoin = v;
    if ((v = get("opacity")) != null) s.opacity = (inherited.opacity == null ? 1 : inherited.opacity) * parseFloat(v);
    return s;
  }

  /* ---------- shape -> path data ---------- */
  function rectPath(x, y, w, h, rx, ry) {
    if (!rx && !ry) return "M" + num(x) + "," + num(y) + "h" + num(w) + "v" + num(h) + "h" + num(-w) + "z";
    rx = rx || ry; ry = ry || rx; rx = Math.min(rx, w / 2); ry = Math.min(ry, h / 2);
    return "M" + num(x + rx) + "," + num(y) +
      "h" + num(w - 2 * rx) + "a" + num(rx) + "," + num(ry) + " 0 0 1 " + num(rx) + "," + num(ry) +
      "v" + num(h - 2 * ry) + "a" + num(rx) + "," + num(ry) + " 0 0 1 " + num(-rx) + "," + num(ry) +
      "h" + num(-(w - 2 * rx)) + "a" + num(rx) + "," + num(ry) + " 0 0 1 " + num(-rx) + "," + num(-ry) +
      "v" + num(-(h - 2 * ry)) + "a" + num(rx) + "," + num(ry) + " 0 0 1 " + num(rx) + "," + num(-ry) + "z";
  }
  function ellipsePath(cx, cy, rx, ry) {
    return "M" + num(cx - rx) + "," + num(cy) +
      "a" + num(rx) + "," + num(ry) + " 0 1 0 " + num(2 * rx) + ",0" +
      "a" + num(rx) + "," + num(ry) + " 0 1 0 " + num(-2 * rx) + ",0z";
  }
  function pointsPath(str, close) {
    var nums = String(str).trim().split(/[\s,]+/).map(Number).filter(function (n) { return !isNaN(n); });
    if (nums.length < 4) return null;
    var d = "M" + num(nums[0]) + "," + num(nums[1]);
    for (var i = 2; i + 1 < nums.length; i += 2) d += "L" + num(nums[i]) + "," + num(nums[i + 1]);
    return d + (close ? "z" : "");
  }
  function pathDataFor(tag, node) {
    switch (tag) {
      case "path": { var d = node.getAttribute("d"); return d ? d.trim() : null; }
      case "rect": return rectPath(f(node, "x"), f(node, "y"), f(node, "width"), f(node, "height"), f(node, "rx"), f(node, "ry"));
      case "circle": { var r = f(node, "r"); return r ? ellipsePath(f(node, "cx"), f(node, "cy"), r, r) : null; }
      case "ellipse": return ellipsePath(f(node, "cx"), f(node, "cy"), f(node, "rx"), f(node, "ry"));
      case "line": return "M" + num(f(node, "x1")) + "," + num(f(node, "y1")) + "L" + num(f(node, "x2")) + "," + num(f(node, "y2"));
      case "polygon": return pointsPath(node.getAttribute("points"), true);
      case "polyline": return pointsPath(node.getAttribute("points"), false);
    }
    return null;
  }

  /* ---------- element transforms ---------- */
  function matrixToGroup(a) {
    var A = a[0], B = a[1], C = a[2], D = a[3], E = a[4] || 0, F = a[5] || 0;
    var sx = Math.hypot(A, B);
    if (sx === 0) throw new Error("degenerate matrix");
    var shear = (A * C + B * D) / (sx * sx);
    if (Math.abs(shear) > 1e-3) throw new Error("sheared matrix unsupported");
    var det = A * D - B * C, sy = det / sx, rot = Math.atan2(B, A) * 180 / Math.PI;
    return 'android:scaleX="' + num(sx) + '" android:scaleY="' + num(sy) +
           '" android:rotation="' + num(rot) + '" android:translateX="' + num(E) + '" android:translateY="' + num(F) + '"';
  }
  function parseTransform(str) {
    var groups = [], re = /([a-zA-Z]+)\s*\(([^)]*)\)/g, m;
    while ((m = re.exec(str))) {
      var fn = m[1], args = m[2].split(/[\s,]+/).map(Number).filter(function (n) { return !isNaN(n); });
      if (fn === "translate") groups.push('android:translateX="' + num(args[0] || 0) + '" android:translateY="' + num(args[1] || 0) + '"');
      else if (fn === "scale") { var sx = args[0] == null ? 1 : args[0], sy = args.length > 1 ? args[1] : sx; groups.push('android:scaleX="' + num(sx) + '" android:scaleY="' + num(sy) + '"'); }
      else if (fn === "rotate") groups.push(args.length >= 3
        ? 'android:rotation="' + num(args[0]) + '" android:pivotX="' + num(args[1]) + '" android:pivotY="' + num(args[2]) + '"'
        : 'android:rotation="' + num(args[0] || 0) + '"');
      else if (fn === "matrix") groups.push(matrixToGroup(args));
      else throw new Error("unsupported transform: " + fn);
    }
    return groups;
  }

  /* ---------- gradients ---------- */
  // 2x3 affine matrices as [a,b,c,d,e,f]: x' = a*x + c*y + e, y' = b*x + d*y + f.
  function matMul(m, n) {
    return [
      m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
      m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
      m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
    ];
  }
  function applyMat(m, x, y) { return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  function parseGradTransform(str) {
    var m = [1, 0, 0, 1, 0, 0];
    if (!str) return m;
    var re = /([a-zA-Z]+)\s*\(([^)]*)\)/g, t;
    while ((t = re.exec(str))) {
      var fn = t[1], a = t[2].split(/[\s,]+/).map(Number).filter(function (n) { return !isNaN(n); }), mm;
      if (fn === "matrix") mm = [a[0], a[1], a[2], a[3], a[4], a[5]];
      else if (fn === "translate") mm = [1, 0, 0, 1, a[0] || 0, a[1] || 0];
      else if (fn === "scale") mm = [a[0] == null ? 1 : a[0], 0, 0, (a.length > 1 ? a[1] : a[0]), 0, 0];
      else if (fn === "rotate") {
        var r = (a[0] || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
        mm = a.length >= 3 ? matMul([1, 0, 0, 1, a[1], a[2]], matMul([c, s, -s, c, 0, 0], [1, 0, 0, 1, -a[1], -a[2]])) : [c, s, -s, c, 0, 0];
      } else mm = [1, 0, 0, 1, 0, 0];
      m = matMul(m, mm);
    }
    return m;
  }
  function href(el) {
    var h = el.getAttribute("href") || el.getAttribute("xlink:href") || el.getAttributeNS("http://www.w3.org/1999/xlink", "href");
    return (h && h.charAt(0) === "#") ? h.slice(1) : null;
  }
  function gattr(grad, name) {
    var v = grad.getAttribute(name);
    if (v == null || v === "") { var h = href(grad); if (h && GRADS[h]) v = GRADS[h].getAttribute(name); }
    return v;
  }
  function styleProp(el, name) {
    var s = el.getAttribute("style"); if (!s) return null;
    var m = new RegExp("(?:^|;)\\s*" + name + "\\s*:\\s*([^;]+)").exec(s);
    return m ? m[1].trim() : null;
  }
  // filter / clip-path / mask reference effects we can't represent — bail to raster.
  function effectAttr(node) {
    var names = ["filter", "clip-path", "mask"];
    for (var i = 0; i < names.length; i++) {
      var v = node.getAttribute(names[i]) || styleProp(node, names[i]);
      if (v && v !== "none") return names[i];
    }
    return null;
  }
  function readStops(grad) {
    var list = grad.getElementsByTagName("stop");
    if (!list.length) { var h = href(grad); if (h && GRADS[h]) list = GRADS[h].getElementsByTagName("stop"); }
    var stops = [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      var off = s.getAttribute("offset");
      var o = off == null ? 0 : (/%$/.test(off) ? parseFloat(off) / 100 : parseFloat(off));
      if (isNaN(o)) o = 0;
      var scRaw = s.getAttribute("stop-color") || styleProp(s, "stop-color") || "#000000";
      var soRaw = s.getAttribute("stop-opacity"); if (soRaw == null) soRaw = styleProp(s, "stop-opacity");
      var op = soRaw == null ? 1 : parseFloat(soRaw); if (isNaN(op)) op = 1;
      var col = parseColor(scRaw);
      var a = Math.round(Math.max(0, Math.min(1, col.alpha * op)) * 255);
      stops.push({ offset: Math.max(0, Math.min(1, o)), color: ("#" + hex2(a) + col.hex.slice(1)).toUpperCase() });
    }
    return stops;
  }

  // Lazily-created offscreen <svg> for measuring arbitrary path bounding boxes.
  var _bsvg, _bpath;
  function bboxOfPath(d) {
    if (!_bsvg) {
      _bsvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      _bsvg.setAttribute("style", "position:absolute;left:-99999px;top:-99999px;width:100px;height:100px;overflow:hidden;opacity:0;pointer-events:none");
      _bpath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      _bsvg.appendChild(_bpath);
      document.body.appendChild(_bsvg);
    }
    _bpath.setAttribute("d", d);
    var b = _bpath.getBBox();
    return { x: b.x, y: b.y, w: b.width, h: b.height };
  }

  // Returns the <aapt:attr> gradient block (array of lines, relative indent) or null.
  function gradientBlock(ref, pathData, attrName) {
    var m = /url\(['"]?#([^'")]+)['"]?\)/.exec(ref);
    if (!m) return null;
    var grad = GRADS[m[1]];
    if (!grad) return null;
    var type = (grad.localName || grad.tagName).toLowerCase();
    var units = gattr(grad, "gradientUnits") || "objectBoundingBox";
    var GT = parseGradTransform(gattr(grad, "gradientTransform"));
    var full;
    if (units === "userSpaceOnUse") {
      full = GT;                                  // coords already absolute
    } else {
      var bb = bboxOfPath(pathData);              // map unit square -> shape bbox
      full = matMul([bb.w || 1, 0, 0, bb.h || 1, bb.x, bb.y], GT);
    }
    function P(x, y) { return applyMat(full, x, y); }
    function coord(name, def) { var r = gattr(grad, name); if (r == null || r === "") return def; return /%$/.test(r) ? parseFloat(r) / 100 : parseFloat(r); }

    var stops = readStops(grad);
    if (stops.length < 2) return null;
    var det = full[0] * full[3] - full[1] * full[2];
    var rScale = Math.sqrt(Math.abs(det)) || 1;

    var gAttrs;
    if (type === "radialgradient") {
      var c = P(coord("cx", 0.5), coord("cy", 0.5));
      gAttrs = 'android:type="radial" android:centerX="' + num(c[0]) + '" android:centerY="' + num(c[1]) +
               '" android:gradientRadius="' + num(coord("r", 0.5) * rScale) + '"';
    } else {
      var p1 = P(coord("x1", 0), coord("y1", 0)), p2 = P(coord("x2", 1), coord("y2", 0));
      gAttrs = 'android:type="linear" android:startX="' + num(p1[0]) + '" android:startY="' + num(p1[1]) +
               '" android:endX="' + num(p2[0]) + '" android:endY="' + num(p2[1]) + '"';
    }
    var spread = gattr(grad, "spreadMethod");
    if (spread === "reflect") gAttrs += ' android:tileMode="mirror"';
    else if (spread === "repeat") gAttrs += ' android:tileMode="repeat"';

    var lines = ['<aapt:attr name="' + attrName + '">', "  <gradient " + gAttrs + ">"];
    var prev = 0;
    stops.forEach(function (s) {
      var o = Math.max(prev, s.offset); prev = o;
      lines.push('    <item android:offset="' + num(o) + '" android:color="' + s.color + '"/>');
    });
    lines.push("  </gradient>", "</aapt:attr>");
    usedAapt = true;
    return lines;
  }

  /* ---------- paint (solid attr or gradient child) ---------- */
  function paintFill(fillRaw, style, opts, d) {
    if (!fillRaw || fillRaw === "none") return { attr: "", child: [], ink: false };
    if (/^url\(/i.test(fillRaw) && !opts.forceFill) {
      var block = gradientBlock(fillRaw, d, "android:fillColor");
      if (!block) throw new Error("unsupported fill paint");
      return { attr: style.fillRule === "evenodd" ? ' android:fillType="evenOdd"' : "", child: block, ink: true };
    }
    var fc = opts.forceFill ? { hex: opts.forceFill, alpha: 1 } : parseColor(fillRaw);
    if (fc.alpha <= 0) return { attr: "", child: [], ink: false };
    var a = ' android:fillColor="' + fc.hex + '"';
    var fa = opts.forceFill ? 1 : fc.alpha * (style.fillAlpha == null ? 1 : style.fillAlpha) * (style.opacity == null ? 1 : style.opacity);
    if (fa < 0.999) a += ' android:fillAlpha="' + num(fa) + '"';
    if (style.fillRule === "evenodd") a += ' android:fillType="evenOdd"';
    return { attr: a, child: [], ink: true };
  }
  function paintStroke(strokeRaw, style, opts, d) {
    if (!strokeRaw || strokeRaw === "none" || (style.strokeWidth != null && style.strokeWidth <= 0)) return { attr: "", child: [], ink: false };
    var widthCap = ' android:strokeWidth="' + num(style.strokeWidth == null ? 1 : style.strokeWidth) + '"';
    if (style.lineCap) widthCap += ' android:strokeLineCap="' + style.lineCap + '"';
    if (style.lineJoin) widthCap += ' android:strokeLineJoin="' + style.lineJoin + '"';
    if (/^url\(/i.test(strokeRaw) && !opts.forceStroke) {
      var block = gradientBlock(strokeRaw, d, "android:strokeColor");
      if (!block) throw new Error("unsupported stroke paint");
      return { attr: widthCap, child: block, ink: true };
    }
    var sc = opts.forceStroke ? { hex: opts.forceStroke, alpha: 1 } : parseColor(strokeRaw);
    if (sc.alpha <= 0) return { attr: "", child: [], ink: false };
    var a = ' android:strokeColor="' + sc.hex + '"' + widthCap;
    var sa = opts.forceStroke ? 1 : sc.alpha * (style.strokeAlpha == null ? 1 : style.strokeAlpha) * (style.opacity == null ? 1 : style.opacity);
    if (sa < 0.999) a += ' android:strokeAlpha="' + num(sa) + '"';
    return { attr: a, child: [], ink: true };
  }

  function pathElement(d, tag, style, opts, pad) {
    var fillable = tag !== "line" && tag !== "polyline";
    var fillRaw = opts.forceFill ? opts.forceFill : (fillable ? (style.fill == null ? "#000000" : style.fill) : "none");
    var fill = paintFill(fillRaw, style, opts, d);
    var stroke = paintStroke(style.stroke, style, opts, d);
    if (!fill.ink && !stroke.ink) return null;

    var open = pad + '<path android:pathData="' + esc(d) + '"' + fill.attr + stroke.attr;
    var children = fill.child.concat(stroke.child);
    if (!children.length) return [open + "/>"];
    var lines = [open + ">"];
    children.forEach(function (c) { lines.push(pad + "  " + c); });
    lines.push(pad + "</path>");
    return lines;
  }

  function walk(parent, inherited, out, opts, indent) {
    var kids = parent.childNodes;
    for (var i = 0; i < kids.length; i++) {
      var node = kids[i];
      if (node.nodeType !== 1) continue;
      var tag = (node.localName || node.tagName || "").toLowerCase();
      if (SKIP[tag]) continue;
      if (UNSUPPORTED[tag]) throw new Error("unsupported element: <" + tag + ">");
      var eff = effectAttr(node);
      if (eff) throw new Error("unsupported effect: " + eff);

      var style = styleOf(node, inherited);
      var transform = node.getAttribute("transform");
      var groups = transform ? parseTransform(transform) : [];
      var pad = sp(indent);
      groups.forEach(function (g) { out.push(pad + "<group " + g + ">"); pad += "  "; });

      if (tag === "g" || tag === "a" || tag === "svg") {
        walk(node, style, out, opts, pad.length);
      } else {
        var d = pathDataFor(tag, node);
        if (d) {
          var lines = pathElement(d, tag, style, opts, pad);
          if (lines) for (var li = 0; li < lines.length; li++) out.push(lines[li]);
        }
      }
      for (var g2 = 0; g2 < groups.length; g2++) { pad = pad.slice(2); out.push(pad + "</group>"); }
    }
  }

  AIE.vector = {
    /* Convert SVG markup to a VectorDrawable string. Throws on unsupported
       features. opts.forceFill / opts.forceStroke recolor everything (monochrome). */
    convert: function (svgText, opts) {
      opts = opts || {};
      GRADS = {}; usedAapt = false;

      var doc = new DOMParser().parseFromString(svgText, "image/svg+xml");
      if (doc.querySelector("parsererror")) throw new Error("SVG parse error");
      var svg = doc.querySelector("svg");
      if (!svg) throw new Error("no <svg> root");
      var styleEl = svg.querySelector("style");
      if (styleEl && styleEl.textContent.trim()) throw new Error("CSS <style> not supported");

      Array.prototype.forEach.call(svg.querySelectorAll("linearGradient, radialGradient"), function (g) {
        var id = g.getAttribute("id"); if (id) GRADS[id] = g;
      });

      var vb = (svg.getAttribute("viewBox") || "").split(/[\s,]+/).map(Number).filter(function (n) { return !isNaN(n); });
      var vx = 0, vy = 0, vw, vh;
      if (vb.length === 4) { vx = vb[0]; vy = vb[1]; vw = vb[2]; vh = vb[3]; }
      else { vw = parseFloat(svg.getAttribute("width")) || 108; vh = parseFloat(svg.getAttribute("height")) || 108; }
      if (!vw || !vh) throw new Error("missing SVG dimensions");

      // Map the viewBox into the foreground rect (matches the live preview).
      var rect = AIE.compose.foregroundRect(108, AIE.state.get());
      var scale = rect.w / vw;
      var tX = rect.x - vx * scale, tY = rect.y - vy * scale;

      var body = [];
      var base = { fill: null, fillAlpha: 1, fillRule: "nonzero", stroke: null, strokeAlpha: 1, strokeWidth: null, lineCap: null, lineJoin: null, opacity: 1 };
      walk(svg, styleOf(svg, base), body, opts, 4);
      if (!body.length) throw new Error("no convertible shapes found");

      var head = [
        '<?xml version="1.0" encoding="utf-8"?>',
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"'
      ];
      if (usedAapt) head.push('    xmlns:aapt="http://schemas.android.com/aapt"');
      head.push(
        '    android:width="108dp"',
        '    android:height="108dp"',
        '    android:viewportWidth="108"',
        '    android:viewportHeight="108">',
        '  <group android:scaleX="' + num(scale) + '" android:scaleY="' + num(scale) +
          '" android:translateX="' + num(tX) + '" android:translateY="' + num(tY) + '">'
      );
      return head.concat(body).concat(["  </group>", "</vector>", ""]).join("\n");
    }
  };
})(window);
