# Water Endurance

A real-time 3D WebGL 2 ocean endurance and speedboat navigation game set on a continuous spherical sea planet. Built with Three.js, custom GLSL ocean shaders, spectral FFT wave synthesis, a GPU Shallow-Water Wave PDE wake solver, procedural sculpted islands and glacial icebergs, dynamic maritime hazards, and synthesized Web Audio.

---

## Gameplay & Features

- **Continuous Spherical Ocean Navigation**: Sail freely across an endless `R = 42` spherical globe using parallel-transport geodesic motion with zero seam or pole singularities.
- **Dynamic Environmental Hazards**:
  - Sculpted coastal sea stacks, emerging rock spires, and polar glacial icebergs with waterline surf interaction.
  - Glowing red maritime sea beacons bobbing physically on live waves with wave-facet specular reflections.
  - Predictive fiery meteors plunging from orbit with conformal ocean target reticles, flaming trails, underwater bubble plumes, and expanding shockwave rings.
- **7 Real-Time Ocean & Weather Modes**:
  - `Ocean Daylight`, `Tropical Crystal`, `Golden Sunset`, `Arctic Glacier`, `Stormy Atlantic`, `Calm Mirror`, and `Moonlit Night`.
  - Automatic biome switching (weathered basalt/granite coastal islands with meadow turf in warm/bright weather; translucent glacial icebergs with wind-packed snow in polar modes), plus manual override.
- **Live Water Studio**: Adjust 19+ physical and optical ocean parameters in real time — wave height, choppiness, speed, wind angle, swell scale, sun elevation/azimuth, glitter, reflections, roughness, clarity, subsurface scattering, foam, caustics, and spray.
- **Scalable Graphics & Resolution**: Four live-switchable quality presets (`Low`, `Medium` default, `High`, `Ultra` up to 4K supersampling) plus a `50%–150%` Resolution Scale slider and optional Adaptive FPS Guard.
- **Offline Portable & Android Ready**: Compiles into a single self-contained offline HTML file (`Water Endurance.html`) and includes an offline Android WebView wrapper in `android/`.

---

## Controls

| Platform | Steering | Boost (`65 → 100 km/h`) | Pause |
| --- | --- | --- | --- |
| **Keyboard** | `A` / `D` or `←` / `→` | Hold `W` or `↑` | `Esc` or `P` |
| **Mouse** | Left-click and drag left/right | Hold Right-click | Pause button |
| **Touch (Mobile)** | Zero-origin drag anywhere on screen (touch point = `0`, slide left/right to steer) | Hold yellow bolt button with second thumb | Pause button |

---

## Technical Architecture

### 1. Spectral FFT Ocean & 5-Octave Capillary Wave Cascade (`src/waves.js`, `src/water.js`)
- A custom CPU 2D inverse FFT ocean solver computes live directional Phillips-like wave spectra (`64²`, `128²`, or `256²` depending on quality tier) using a precomputed 4096-entry trigonometric LUT, outputting packed displacement, surface gradients, and Jacobian choppiness maps.
- In the ocean fragment shader, the spectral FFT normals blend with multi-scale triplanar wind ripples, cross-chop, capillary detail, and high-frequency solar micro-glint octaves with early-out triplanar weighting.

### 2. Spherical Shallow-Water Wave PDE & Wave Superposition (`src/gravity.js`, `src/wake.js`, `src/water.js`)
- A dedicated GPU render-target ping-pong solver integrates the 2D spherical wave equation ($\partial^2 h / \partial t^2 = c^2 \nabla^2 h + F$) around the moving vessel, handling hull displacement, carving chine waves, emerging obstacles, and meteor impact shockwaves.
- Boat wakes and meteor tsunamis physically superpose and interfere with ambient FFT swells in world space; constructive crest interference triggers cellular whitecap breaking foam, while stern propeller froth transitions organically from dense white aeration into lacy foam, turquoise underwater bubbles, and deep water.
- A watertight hull displacement pocket in `seaVert` depresses ocean vertices beneath the boat keel/cockpit so steep storm swells (`2.30x+`) remain flush around the hull exterior without clipping inside the deck.

### 3. Physically Inspired Optics, Reflections & Lighting (`src/water.js`, `src/mirror.js`, `src/view.js`)
- Real-time Schlick dielectric water Fresnel, Hammon height-correlated Smith-GGX specular highlights, Beer-Lambert depth absorption (`exp(-absorption * opticalDepth)`), crest subsurface scattering (SSS), interference caustics, and procedural PMREM sky environment maps.
- Planar-curved waterline mirror reflection pass (`src/mirror.js`) renders inverted reflections of the speedboat, islands/icebergs, instanced beacons, and meteors distorted by live wave slopes.
- Dynamic light sources (fiery meteors, red sea beacons, and boat navigation lamps) contribute strictly wave-facet GGX specular glints onto the sea surface.

### 4. Sculpted Procedural Terrain & Instanced Rendering (`src/ice.js`, `src/beacons.js`)
- Islands and glacial icebergs are procedurally sculpted into indexed multi-ring organic meshes with 3D ridged multifractal noise, columnar cliff fluting, tidal notches, summit domes, perimeter boulders/floes, and baked curvature/AO attributes.
- Fragment shading uses zero-stretch triplanar sampling with screen-space derivative micro-bump relief (`dFdx`/`dFdy`) and front-face culling (`FrontSide`).
- All maritime sea beacons share two merged vertex-colored `InstancedMesh` draw calls (`bodyInst` + `lampInst`), keeping draw call overhead minimal on mobile GPUs.

### 5. Critically-Damped Multi-Contact Buoyancy & Synthesized Audio (`src/buoyancy.js`, `src/sound.js`)
- Hull heave, pitch, and roll are solved across 7 surface contact points on the live wave field using exact analytical critically-damped springs stable from 30 Hz to 120 Hz.
- All sound effects (engine exhaust harmonics, throttle-linked hull spray, crash bursts, UI feedback, and deep acoustic ocean meteor plunges) are synthesized procedurally via the Web Audio API with zero external audio assets.

---

## Development & Build

Requires **Node.js 18+**.

```bash
# Install dependencies
npm ci

# Start local development server
npm run dev

# Run unit test suite (buoyancy, course generation, spherical physics, beacons, meteors, water presets)
npm test

# Production build (outputs dist/ and self-contained offline Water Endurance.html)
npm run build

# Preview production build
npm run preview
```

### Automated Browser Verification
After running `npm run build`, execute the headless browser check (requires Chrome/Chromium; optionally set `CHROME_PATH`):

```bash
node tools/browser-check.mjs
```

### Android Release Shell (`android/`)
An offline-capable Android WebView wrapper is located under `android/` with a helper release script at `tools/android-release.ps1` (requires JDK 17+, Android SDK, and Gradle 8.11.1).

---

## Project Structure

```text
├── index.html               # Entry HTML, HUD, Water Studio drawer & SVG vector assets
├── src/
│   ├── main.js              # Game loop, zero-origin touch/mouse/keyboard input & state machine
│   ├── run.js               # Spherical geodesic navigation, collision & predictive meteor director
│   ├── course.js            # Geodesic obstacle distribution & dynamic difficulty pacing
│   ├── buoyancy.js          # 7-contact critically-damped hull suspension solver
│   ├── waves.js             # Real-time 2D spectral FFT ocean solver with LUT optimization
│   ├── gravity.js           # GPU spherical 2D Shallow-Water Wave PDE wake & shockwave solver
│   ├── water.js             # 5-octave ocean shaders, watertight hull pocket, optical shading & foam
│   ├── wake.js              # World-space motor prop-wash trail & ballistic spray particles
│   ├── mirror.js            # Curved waterline reflection render pass
│   ├── ice.js               # Procedural sculpted coastal islands & glacial icebergs + shore foam
│   ├── beacons.js           # Instanced maritime sea beacons & wave rings
│   ├── meteors.js           # Fiery orbital meteors, fire trail, target reticles & water splashes
│   ├── view.js              # Three.js scene graph, boat navigation lights & live Quality/Resolution engine
│   ├── sound.js             # Procedural Web Audio synthesizer
│   ├── waterConfig.js       # 7 ocean presets, 4 graphics quality tiers & persistent config
│   ├── waterUI.js           # Live Water Studio settings drawer controller
│   └── style.css            # Responsive landscape HUD & mobile-scrollable drawer styles
├── public/
│   ├── art/                 # Water ripple noise & icon assets
│   └── models/              # Speedboat GLB mesh & CC0 asset attribution
├── tests/                   # Node native test suite
├── tools/                   # Standalone offline bundler, browser verification & Android release script
└── android/                 # Native Android WebView shell (Gradle project)
```

---

## Credits

- Base speedboat geometry derived from [Tevy Speedboat (CC0 1.0)](https://tevy.dev/models/speedboat); modifications are documented in [public/models/credits.txt](public/models/credits.txt).
- Built with [Three.js](https://threejs.org/) and [Vite](https://vitejs.dev/).
