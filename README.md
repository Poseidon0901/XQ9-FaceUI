# CatFace UI

A standalone, extensible 2D vector cat face engine for futuristic AI desktop companions, packaged with a native **Electron floating desktop avatar** runtime for Windows alongside the **browser-based Developer Playground**.

---

## Visual Philosophy

- **Pure `#000000` canvas** with crisp **rounded corners** (`22px` radius) in Electron windowed desktop mode (seamless edge-to-edge in fullscreen).
- **White line-art facial geometry** (`#ffffff` by default, configurable via `setColor`) with **soft layered CSS neon glow**.
- **Continuous parametric SVG contours** for ears, whiskers, eyes, and mouth—allowing smooth transitions between any two states without structural snaps.
- **Viewport-proportional scaling** via canonical SVG `viewBox="-220 -170 440 340"` coordinates.

---

## Project Architecture

```text
XQ9-FaceUI/
├── electron/
│   ├── main.js             # Electron app lifecycle, single-instance lock, IPC validation
│   ├── preload.js          # Secure contextBridge API (sandbox: true, contextIsolation: true)
│   ├── apiServer.js        # Localhost HTTP API Endpoint Server (default port 5432)
│   ├── windowManager.js    # Frameless transparent floating BrowserWindow & resize bounds
│   ├── trayManager.js      # Windows system tray icon & context menu
│   └── assets/             # App icon (.png / .ico) and system tray icon
├── src/
│   ├── index.js            # Standalone Face Engine library entry point (zero Electron/playground deps)
│   ├── main.js             # Playground + optional desktop toolbar bootstrap
│   ├── api/
│   │   ├── faceApiSchema.json  # Single-source-of-truth API command & parameter schema
│   │   └── commandDispatcher.js # Schema validator & automatic Face method dispatcher
│   ├── core/
│   │   ├── Face.js         # Public `Face` class and `createFace()` factory
│   │   ├── FaceController.js
│   │   ├── EventEmitter.js
│   │   ├── StateManager.js
│   │   └── expressions.js
│   ├── renderer/
│   │   ├── FaceRenderer.js
│   │   ├── EarRenderer.js    # Parametric geometric cat ear renderer
│   │   ├── WhiskerRenderer.js # Parametric geometric cat whiskers renderer
│   │   ├── EyeRenderer.js
│   │   ├── MouthRenderer.js
│   │   ├── TextRenderer.js   # Centered bottom neon text renderer
│   │   └── GlowRenderer.js
│   ├── animation/
│   │   ├── AnimationManager.js
│   │   ├── BlinkAnimation.js
│   │   ├── IdleAnimation.js
│   │   └── Transition.js
│   ├── playground/
│   │   ├── ControlPanel.js
│   │   └── Console.js
│   └── styles/
│       ├── face.css        # Standalone Face Engine styles
│       └── playground.css  # Playground + Electron desktop avatar styles
├── tests/
│   ├── verify.html         # Browser API verification host
│   ├── verify.js           # Core Face Engine API & lifecycle suite
│   ├── electron.test.mjs   # Electron window, transparency, IPC, & security suite
│   └── run-tests.mjs       # Unified test runner (`npm test`)
├── index.html
├── package.json
└── README.md
```

### Architectural Guarantees

1. **Engine Independence**: `src/core/`, `src/renderer/`, `src/animation/`, `src/api/`, and `src/styles/face.css` have zero dependency on Electron or the Playground.
2. **Electron Process Isolation**:
   - **Main Process** (`electron/main.js`, `apiServer.js`, `windowManager.js`, `trayManager.js`): Owns window creation, transparent frameless bounds, tray lifecycle, the optional localhost HTTP API server, navigation lockdown, and strict IPC validation.
   - **Preload Process** (`electron/preload.js`): Uses `contextBridge` with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`—never exposing `ipcRenderer` or Node primitives.
   - **Renderer Process**: Runs the unmodified CatFace UI Face Engine + Playground UI.
3. **Zero Idle CPU Waste**: `AnimationManager` automatically stops scheduling `requestAnimationFrame` whenever no transitions, blinks, speech, or idle animations are active.

---

## Installation & Development

### Prerequisites

- **Node.js** (LTS v20+ / v26+) and **npm**
- Windows 10 / 11 (for native transparent frameless Electron desktop window & system tray)

### Setup

```powershell
npm install
```

### Commands

| Command | Description |
| :--- | :--- |
| `npm start` | Launch the standalone floating Electron desktop avatar |
| `npm run dev` | Launch Electron with detached DevTools for debugging |
| `npm test` | Run both the Browser Face Engine API suite (headless Chrome) and Electron integration/security tests |
| `npm run build` | Package the portable Windows desktop application (`dist/`) via `electron-builder` |

### Browser Playground (No Electron Required)

The browser-based Playground remains independently usable over any local HTTP server:

```powershell
python -m http.server 8080
```

Open `http://127.0.0.1:8080/index.html` (or `/tests/verify.html` for the browser test suite).

---

## Desktop Interaction Controls

When running inside Electron:

- **Move Window**: Drag anywhere on the face canvas (windowed mode).
- **Resize Window**: Drag any window edge or corner (minimum `240 × 200`).
- **Auto-Hiding Floating Bar** (top-right corner, excluded from drag; hides automatically after 3 seconds when the cursor moves away and reappears when hovered):
  - **Pin**: Toggle Always-on-Top mode.
  - **Full / Exit**: Toggle Fullscreen mode (`F11` to toggle, `Esc` to exit).
  - **Controls / Avatar**: Toggle between compact avatar mode and the full Playground workbench (auto-resizes window cleanly and restores compact bounds).
  - **Hide**: Hide the avatar to the Windows system tray.
  - **×**: Quit the application cleanly.
- **Windows System Tray**:
  - **Left-click tray icon**: Toggle Show / Hide Avatar.
  - **Context Menu**:
    - `Show Avatar` / `Hide Avatar`
    - `Always on Top` (synced with floating Pin button)
    - `Fullscreen` (synced with `Full` / `Exit` button & `F11`)
    - `Open Playground Controls` / `Compact Avatar Mode`
    - `Reload Window`
    - `Quit Application`

---

## Embedding Standalone

Include `src/styles/face.css` and import from `src/index.js`:

```html
<link rel="stylesheet" href="./src/styles/face.css" />
<div id="companion-face" style="width: 360px; height: 280px;"></div>

<script type="module">
  import { createFace } from './src/index.js';

  const face = createFace('#companion-face', {
    color: '#ffffff',
    glowIntensity: 0.82,
    glowRadius: 18,
    scale: 1.0,
    expression: 'neutral',
    idle: true,
  });

  await face.expression('happy');
  face.lookAt(0.4, -0.2);
  face.talk(0.65);
</script>
```

---

## Public JavaScript API (`face`)

### Eyes
- `face.blink(options?)` — `{ eye?: 'both' | 'left' | 'right', duration?: number, intensity?: number }`
- `face.blinkBoth(options?)` — Symmetric blink of both eyes
- `face.configureBlink(options)` — `{ minInterval, maxInterval, duration, doubleBlinkChance }`
- `face.setEyes(state, options?)` — Preset name (`'open'`, `'neutral'`, `'closed'`, `'squint'`, `'wide'`, `'happy'`, `'sad'`, `'angry'`, `'surprised'`, `'sleepy'`, `'curious'`, `'winkLeft'`, `'winkRight'`, `'wink_left'`, `'wink_right'`), numeric openness (`0..1.4`), partial descriptor, or `{ left, right }`
- `face.lookAt(x, y, options?)` — Normalized gaze coordinates clamped to `[-1, 1]`
- `face.setEyeSize(size, options?)` — Eye size multiplier (`[0.4, 2.0]`)
- `face.setEyeSpacing(spacing, options?)` — Horizontal spacing multiplier (`[0.5, 1.8]`)

### Whiskers
- `face.setWhiskers(shape, options?)` — Numeric length multiplier (`0..2.5`), descriptor object (`{ length?, droop?, spread?, angle? }`), or per-cheek mapping (`{ left?, right? }`)

### Mouth & Text
- `face.setMouth(shape, options?)` — `'w'` (`'cat'`), `'neutral'`, `'smile'` (`'happy'`), `'frown'` (`'sad'`), `'angry'`, `'open'` (`'surprised'`, `'o'`), `'curious'` (`'smirk'`), `'flat'` (`'line'`), `'sleepy'`, or custom descriptor (`{ curvature, width, open, asym, roundness, catness }`)
- `face.setMouthOpen(value, options?)` — Baseline opening clamped to `[0, 1]`
- `face.talk(level = 0.6)` — Organic speech modulation (`[0, 1]`)
- `face.stopTalking()` — Ease mouth closed smoothly
- `face.showText(msg, duration = 1000, color?, speak = true)` — Displays a centered bottom neon HUD caption (`bottom: clamp(12px, 8.5%, 38px)`) with a countdown bar and voice-wave indicator for `duration` ms (`[50, 60000]`; skips if `msg` is empty); automatically selects monospace for English/ASCII and `Noto Sans` for non-English scripts, defaults text color to the face color, and optionally plays talking animation until `duration` ends

### Expressions
- `face.expression(name, options?)` — `'neutral'`, `'happy'`, `'sad'`, `'angry'`, `'surprised'`, `'curious'`, `'sleepy'` (`{ duration, easing, preserveEyes, preserveMouth }`)

### Animation & Lifecycle
- `face.idle(enabled = true)`
- `face.sleep(options?)` / `face.wake(options?)`
- `face.stopAnimation()`
- `face.reset(options?)` — (`{ immediate?, idle?, duration?, easing? }`)
- `face.getState()` / `face.destroy()`

### Appearance
- `face.setColor(color)`
- `face.setGlow(intensity, options?)` (`[0, 2]`)
- `face.setGlowRadius(radius, options?)` (`[0, 80]`)
- `face.setScale(scale, options?)` (`[0.25, 2.5]`)

### Events
- `face.on(event, callback)` / `face.once(event, callback)` / `face.off(event, callback)` / `face.emit(event, data)`
- Events: `blink`, `expressionChange`, `animationStart`, `animationComplete`, `stateChange`, `talkStart`, `talkStop`, `textStart`, `textEnd`, `sleep`, `wake`, `warning`

---

## Local HTTP API Endpoint Server & Extensible Schema

Inside **Controls → API Endpoint Server**, you can configure the editable **Host** (default `127.0.0.1`) and **Port** (default `5432`) and start/stop the HTTP API server:

- `GET /health` (or `GET /`) — Server status, host, port, and schema version
- `GET /schema` (or `GET /api/schema`) — Full machine-readable command & parameter schema ([faceApiSchema.json](src/api/faceApiSchema.json))
- `GET /state` (or `GET /api/state`) — Current `face.getState()` snapshot
- `POST /api/:action` — Invoke any action directly with JSON params (e.g. `POST /api/expression` with `{"name":"happy","options":{"duration":300}}`) or `?wait=false`
- `POST /api/call` — Unified RPC call (`{"action":"showText","params":{"msg":"Hello!","duration":1500}}` or `"args":[...]`)
- `POST /api/batch` — Execute multiple validated steps in `"sequence"` or `"parallel"` mode (`stopOnError` supported)

### Adding New Functions in the Future

All API validation, endpoint routing, `/schema` introspection, and `face` method invocation are driven by [src/api/faceApiSchema.json](src/api/faceApiSchema.json) and [src/api/commandDispatcher.js](src/api/commandDispatcher.js). To expose a new method:
1. Implement the method on `FaceController` and `Face`.
2. Add one entry under `"actions"` in [src/api/faceApiSchema.json](src/api/faceApiSchema.json) describing its `method`, `async`, and ordered `params`.

No changes are required in `electron/apiServer.js`, `electron/main.js`, `electron/preload.js`, or `commandDispatcher.js`.
