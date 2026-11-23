# ASCII Rotoscope Studio

An ultra-fast, zero-dependency WebGL 2 ASCII Rotoscope Studio built with 100% pure Vanilla JavaScript (ES6+), GLSL fragment shaders, HTML5, and CSS3.

**No npm packages. No frameworks. No external libraries.**

Open `index.html` directly or serve it with any local static server.

---

## Quick Start

### Option A — Open directly (simplest)
1. Navigate to `C:\Users\RADHE\Desktop\Rotoscoping_ASCII`
2. Double-click `index.html`
3. The app loads with an animated procedural demo immediately.

> **Note:** For live webcam and WebM video recording, open the page through a local server (see Option B). Browsers block `getUserMedia` and `canvas.captureStream()` on `file://` URLs unless granted special permissions.

### Option B — Local static server (recommended for full features)

**Windows PowerShell:**
```powershell
cd "C:\Users\RADHE\Desktop\Rotoscoping_ASCII"
python -m http.server 8080
# Then open: http://localhost:8080/index.html
```

**Any shell with Python:**
```bash
cd "C:\Users\RADHE\Desktop\Rotoscoping_ASCII"
python -m http.server 8080
```

**Node.js (if installed):**
```bash
cd "C:\Users\RADHE\Desktop\Rotoscoping_ASCII"
npx serve .
# or: npx http-server
```

Then open `http://localhost:8080/index.html` in Chrome, Edge, Firefox, or Safari.

---

## One-Click Launcher (Windows)

Run `setup.bat` to start a local server and open the app in your default browser:

```
setup.bat
```

It does the following:
1. Checks for Python
2. Starts `python -m http.server 8080` in the project folder
3. Opens `http://localhost:8080/index.html` in your default browser

---

## Controls

| Section | Control | What it does |
|---------|---------|--------------|
| **Input Source** | Upload Image / Video | Drag & drop or click to select PNG, JPG, WebP, MP4, WebM |
| | Live Webcam | Toggles your webcam as the live rotoscope source |
| **Grid & Edges** | Grid Columns | 20–240 columns (rows auto-calc from aspect ratio × 0.55) |
| | Edge Threshold | Sensitivity for edge detection (0–1) |
| | Contrast | Contrast applied around the mid-point before Sobel |
| | Luma Key | Removes background pixels brighter than this value |
| | Invert Luma Key | Removes darker pixels instead of brighter ones |
| **Rotoscope Mode** | Edges Only | Pure line-art rotoscope (no fill) |
| | Edges + Shading | Fills non-edge cells with the density ramp |
| **Color Preset** | What it does |
|------------------|--------------|
| Terminal Green | Phosphor green characters on black (default) |
| Neon Red | Bright red characters |
| Electric Blue | Bright blue characters |
| Cyan | Light blue-green characters |
| Magenta | Pink-purple characters |
| Yellow | Bright yellow characters |
| Orange | Orange characters |
| Purple | Violet characters |
| White | White characters |
| Custom Tint | Pick any color with the color picker |
| Source Color | Characters take their color from the source image |
| Ink on Paper | Black ink on white paper (high contrast) |
| Rainbow (animated) | Hue shifts continuously over time and position |
| Gradient (dual colour) | Blends between two colours by luminance or position |

| **Edge / Fill Colour** | What it does |
|------------------------|--------------|
| Edge Colour | Colour used for edge (rotoscope) glyphs |
| Fill Colour | Colour used for fill (shading) glyphs |
| Edge & Fill Different Colours | When checked, edges and fill use their own separate colours instead of the preset |

| **Gradient Options** (shown when Gradient preset is selected) | What it does |
|---------------------------------------------------------------|--------------|
| Gradient Start | Starting colour of the gradient |
| Gradient End | Ending colour of the gradient |
| Gradient By | Luminance / X Position / Y Position — controls how the gradient blends across the image |
| **Typography** | Glyph Set | Characters used in the atlas (updates live as you type) |
| | Density Ramp | Dark→light ramp used in fill mode |
| **Export** | Copy ASCII Text | Copies exact ASCII art to clipboard |
| | Download .TXT | Saves ASCII art as a text file |
| | Export Crisp PNG | Saves the WebGL canvas at native resolution |
| | Record WebM | Records 60 FPS WebM video of the preview |

### Drag & Drop
Drag any image or video file directly onto the right-hand viewport to load it instantly.

---

## Keyboard Characters

The app ships with a default glyph set that includes all required rotoscope symbols:

```
 @%#+=-.:*;!1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz|/\<>[](){}?&$
```

You can edit the **Glyph Set** box live — the atlas rebuilds on every input event. Required characters (` @%#+=-.|/\`) are added automatically if missing.

The **Density Ramp** (`@%#+=-. ` by default) maps luminance to characters in *Edges + Shading* mode, from darkest (`@`) to lightest (space).

---

## File Structure

```
Rotoscoping_ASCII/
├── index.html          # HTML structure
├── style.css           # Dark studio UI styling
├── app.js              # Main controller (sources, controls, export, loop)
├── rendererwebglAscii.js   # WebGL 2 renderer + single-pass GLSL shader
├── renderertextExporter.js # CPU ASCII text exporter
├── README.md           # This file
└── setup.bat           # One-click Windows launcher
```

---

## Performance

- Single-pass WebGL 2 fragment shader — one draw call per frame
- Glyph atlas uploaded once; only the source texture is refreshed each frame
- CPU text exporter runs on a tiny downscaled canvas (~2 ms)
- Verified at **60 FPS** with rolling FPS/frame-time telemetry shown live in the top-left corner

---

## Browser Support

Requires **WebGL 2** support:
- Chrome / Edge 56+
- Firefox 51+
- Safari 14.1+

For the best experience, use Chrome or Edge with hardware acceleration enabled.

---

## License

Zero-dependency, free to use and modify.