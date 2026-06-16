# Adaptive Icon Studio

Preview Android adaptive launcher icons under every OEM mask **and export the
real `res/` asset bundle** — adaptive‑icon XML, density PNGs, and vector
drawables — entirely in your browser. No backend, no build step, works offline.

It's like the usual adaptive‑icon previewers, except it actually produces the
files a developer drops into an Android project.

**▶ Live demo: <https://atlemo.github.io/AndroidIconExport/>**

## Run it

Use the [live demo](https://atlemo.github.io/AndroidIconExport/), or run it
locally — it's plain HTML/CSS/JS with zero dependencies:

- **Double‑click `index.html`** (opens via `file://`), or
- Serve the folder: `python3 -m http.server 8123` then open <http://localhost:8123>

## Use it

1. **Icon name** — the base resource name (e.g. `gradient_1`). Every asset is
   named after it: `gradient_1.xml`, `gradient_1_foreground`, `gradient_1_background`,
   `gradient_1_monochrome`, `gradient_1-playstore.png`, and the zip itself. It's
   auto‑filled from the first file you upload and sanitized to a valid Android
   resource name (lowercase, digits, underscores).
1. **Foreground** — drop a PNG or SVG, or toggle a monogram placeholder.
2. **Placement** — set the foreground size (dp) and nudge X/Y. Keep key art
   inside the 66dp safe‑zone ring so no launcher mask clips it.
3. **Background** — pick a solid color (most common) or upload an image.
4. **Preview** — see it live under circle, squircle, rounded‑square and teardrop
   masks (the mask cards show the central 72dp the launcher actually renders).
5. **Themed icon preview** (optional) — tick *Preview as themed icon*, pick a
   theme color and Light/Dark to simulate how Android 13+ tints the monochrome
   silhouette with the user's wallpaper theme. Preview‑only; it doesn't change
   the export.
6. **Export** — choose a tier and download the zip.

## Export tiers

| Asset | Minimal | Standard | Full |
|---|:--:|:--:|:--:|
| `mipmap-anydpi-v26/ic_launcher.xml` + `_round.xml` | ✓ | ✓ | ✓ |
| foreground (vector **or** PNG ×5 densities) | ✓ | ✓ | ✓ |
| background (`colors.xml` **or** PNG ×5) | ✓ | ✓ | ✓ |
| legacy `ic_launcher.png` + `ic_launcher_round.png` ×5 | – | ✓ | ✓ |
| monochrome themed‑icon layer | toggle | toggle | toggle |
| `playstore-icon.png` (512²) | – | – | ✓ |

Selecting **Full** also enables the monochrome layer by default. The monochrome
toggle works in any tier.

**Generate round icon (Nougat legacy)** — on by default. Emits the `_round`
variant (`<name>_round.xml` + `<name>_round.png` ×5) for the manifest's
`android:roundIcon`. The round adaptive XML is identical to the regular one
(adaptive icons are masked by the launcher); the meaningful difference is the
legacy `_round.png`, which is circle-masked for Nougat round-icon launchers.
Turn it off if your manifest doesn't use `android:roundIcon`.

Densities: mdpi/hdpi/xhdpi/xxhdpi/xxxhdpi → adaptive layers at
108/162/216/324/432 px, legacy icons at 48/72/96/144/192 px.

Exported bitmaps stay crisp from SVG input: the SVG is pre-rasterized once to a
high-resolution canvas, then downscaled per density (Safari/Firefox otherwise
cache an SVG `<img>` at its small intrinsic size and upscale it, which looks
pixelated).

## Vector vs raster foreground

When you upload an **SVG**, it's converted to an Android **VectorDrawable**
(`@drawable/<name>_foreground`) when it converts cleanly — scalable and tiny.
Supported: paths and basic shapes, solid fills/strokes, **linear & radial
gradients** (emitted as `<aapt:attr>` + `<gradient>`, including `objectBoundingBox`/
`userSpaceOnUse` units and `gradientTransform`), and translate/scale/rotate/matrix
groups. If the SVG uses features that can't be represented faithfully (filters,
clip-path/mask, `<text>`, embedded images, patterns, sheared transforms, CSS
`<style>` blocks), it **automatically falls back to raster PNGs** (`@mipmap/...`)
at all densities. The badge in the header shows which path was taken. PNG uploads
always rasterize.

**Foreground resolution matters for raster input.** Vectors (and the SVG→canvas
path) stay crisp at any size, but a bitmap can't be sharpened past its own
resolution — a small PNG upscaled to xxxhdpi/Play-Store sizes looks soft. Use an
**SVG** or a **≥512px (ideally 1024px) PNG**. The app warns and the badge shows
`raster · low-res` when a foreground is under 512px.

The exported vector bakes your current size/nudge into a wrapping `<group>`, so
the drawable matches the preview exactly.

## Drop into Android Studio

Unzipping gives a `<name>/` folder containing `res/` and (Full tier) a
`<name>-playstore.png`. Merge that `res/` into your module's `src/main/res/`.
Upload the Play Store icon to the Play Console; don't ship it in `res/`. Builds
for API 26+ use the adaptive icon; older devices fall back to the legacy
`<name>.png`.

The legacy/round/Play‑Store rasters render the central 72dp viewport — i.e. what
a launcher actually shows — so they match the masked preview cards. The adaptive
`<name>_foreground` layer is the full 108dp layer (art sits at your chosen size
on a transparent field); the OS masks its central 72dp at runtime, so on‑device
it matches the previews too.

## Project layout

```
index.html            three‑panel UI (controls · preview · export)
css/styles.css
js/
  masks.js            mask path geometry (shared by preview + export)
  state.js            reactive icon model
  compose.js          canvas compositor (background + foreground + mask)
  preview.js          live SVG previews
  app.js              control wiring, uploads, monogram, drag‑drop
  lib/minizip.js      dependency‑free ZIP writer (STORE + CRC32)
  export/
    vector.js         SVG → VectorDrawable (with raster fallback)
    raster.js         density PNG rendering
    monochrome.js     themed‑icon layer derivation
    xml.js            ic_launcher.xml / colors.xml templates
    bundle.js         tier assembly → zip → download
```

Everything runs client‑side; your artwork never leaves the page.
