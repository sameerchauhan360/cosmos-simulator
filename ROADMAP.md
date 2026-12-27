# COSMOS — v2 Roadmap & Implementation Guide

Detailed documentation of every optional cosmic object, live data feed, real binary dataset, and physics/rendering upgrade **not yet added** to COSMOS, along with concrete, file-by-file instructions for adding each one to the existing codebase.

---

## Architecture Quick Reference

| Area | File | Role |
| :--- | :--- | :--- |
| Ephemeris & moons | [`src/engine/ephemeris.ts`](src/engine/ephemeris.ts) | `JPL_J2000_PLANETS`, `IAU_POLE_DATA`, `MAJOR_MOON_SPECS`, `REAL_RADII_AU`, `REAL_ROTATION_HOURS`, `solveKepler` / `solveHyperbolicKepler` |
| System builders | [`src/presets/presets.ts`](src/presets/presets.ts) | Solar System bodies, Kirkwood-gapped Asteroid Belt, Jupiter/Neptune Trojans, `black_hole_lab`, `trappist1`, `binary_stars`, `stellar_evolution` |
| Sky coordinates | [`src/universe/skyCoords.ts`](src/universe/skyCoords.ts) | `REAL_SKY_CATALOG` (J2000 RA/Dec/distLy), `equatorialToEclipticThree`, `galacticToEclipticThree`, `skyToCosmosXYZ` |
| Unified cosmos | [`src/universe/CosmosEngine.ts`](src/universe/CosmosEngine.ts) | `StarSystemRegion`, `NebulaStructure`, `ClusterStructure`, `GalaxyStructure`, `ExoticStructure`, `setCosmicDrift`, `setSolarSystemDate` |
| Shaders & textures | [`src/renderer/textures.ts`](src/renderer/textures.ts), [`src/renderer/shaders.ts`](src/renderer/shaders.ts), [`src/renderer/blackHoleShader.ts`](src/renderer/blackHoleShader.ts) | 2K NASA/Solar System Scope `TextureLoader`, fBM nebula puffs, planet/ring/star/BH GLSL |
| Exotic shaders | [`src/universe/exoticEffects.ts`](src/universe/exoticEffects.ts) | GW ripples, HL Tauri proto-disk, Einstein ring, Planck-inspired CMB, animated TDE stream |
| 3D scene & render loop | [`src/universe/SeamlessRenderer.ts`](src/universe/SeamlessRenderer.ts) | Three.js WebGL2 floating-origin scene, `syncAndRender`, `createBodyVisual`, `createGalaxyVisual`, `createExoticVisual`, `createNebulaVisual` |
| UI & controls | [`index.html`](index.html), [`src/main.ts`](src/main.ts) | HUD drawers, toggles, time slider, ephemeris date picker |

---

## Part 1 — Extra Cosmic Objects (Optional Content)

### 1.1 Solar System Additions

| Item | Real Properties | Where & How to Add |
| :--- | :--- | :--- |
| **`2012 VP113` (Biden)** | Sednoid ETNO: `a ≈ 262 AU`, `e ≈ 0.69`, `i ≈ 24.05°`, `q ≈ 80.5 AU` | Add J2000 entry to `JPL_J2000_PLANETS` in `ephemeris.ts` (with `LDot = 36000 / a^1.5`). Add `createOrbitingBody(...)` in `presets.ts` and push to `bodies`. Map to `'mars'` or `'pluto'` in `resolvePlanetTextureKind()`. |
| **`Leleākūhonua` (2015 TG387)** | Extreme TNO: `a ≈ 1,090 AU`, `e ≈ 0.94`, `i ≈ 11.67°`, `q ≈ 65 AU` | Same pattern as `Sedna`. Note: keep `orbitRing` clip limit (`rr < 480` in `SeamlessRenderer.ts`) or increase it so the giant aphelion ellipse renders cleanly when zoomed out. |
| **`Ixion` & `Varuna`** | Plutino (`a ≈ 39.7 AU`, `e ≈ 0.24`, `i ≈ 19.6°`) and classical cubewano (`a ≈ 43.1 AU`, `e ≈ 0.05`, `i ≈ 17.2°`) | Add entries to `JPL_J2000_PLANETS`, `REAL_RADII_AU`, `REAL_ROTATION_HOURS`, and `presets.ts`. Add to `setSolarSystemDate` automatically via `JPL_J2000_PLANETS`. |
| **Hilda asteroids** | 3:2 resonance with Jupiter (`a ≈ 3.97 AU`, triangular distribution opposite Jupiter + L4/L5) | In `presets.ts` right after Neptune Trojans, spawn ~36 test particles (`isTestParticle: true`) around `a = 3.97 ± 0.12 AU`, `e = 0.07–0.22`, clustered at 3 longitudes spaced `120°` apart aligned with Jupiter's phase. |
| **Kreutz sungrazing comets** | Very small perihelion (`q ≈ 0.005–0.01 AU`, `e ≈ 0.9999`, `i ≈ 144°`) | Add as `kind: 'comet'`, `isTestParticle: true` with `q` close to Sun. **Important:** Guard against extreme perihelion velocities in `SimulationWorld.ts` (`maxSafeSubDt`) or update analytically via `computePlanetStateJ2000` like `Moon` so they don't eject during high-speed playback. |
| **Zodiacal light** | Faint sunlit interplanetary dust wedge concentrated in the Ecliptic plane inside `~3 AU` | In `SeamlessRenderer.ts` (`buildKuiperAndOort()`), add a flat radial disc `RingGeometry(0.8, 22, 64)` with a custom additive `ShaderMaterial` fading with `1 / r^1.3` and `opacity ≈ 0.04` in the Ecliptic plane (`Y = 0`). |
| **Solar prominences & CMEs** | Magnetic plasma loops arching above the Sun's chromosphere | In `createBodyVisual` (`isStar && isSol`), add 3–5 animated `TubeGeometry` arched loops (`CatmullRomCurve3`) using a soft additive Fresnel orange-gold `ShaderMaterial` (`uTime` pulsing knots along the loop). Add an optional periodic expanding translucent CME cone. |
| **Ring shepherd moons (`Prometheus`, `Pandora`, `Daphnis`)** | Saturn's F-ring & Keeler-gap shepherds (`orbitR ≈ 2.28–2.34` visual, `nDegDay ≈ 587.3, 572.8, 606.2`) | Append 3 entries to `MAJOR_MOON_SPECS` in `ephemeris.ts` with `hostId: 'saturn'`, `radiusScale: 0.025–0.035`, `irregular: true`. Ensure Saturn's `occ` shadow filter keeps skipping them (`radiusScale < 0.107`). |
| **`ISS` & `Cassini` tracks** | `ISS`: LEO ~408 km (~93 min period). `Cassini`: heritage Saturn grand-finale polar ellipse (ended 2017) | Add `ISS` as a tiny glowing sprite attached to Earth's `bv.group` (visible only up close, `camDist < 6`) orbiting at `r = 1.07 * R_earth`. For `Cassini`, add a faint dashed/thin polar `THREE.Line` orbit loop around Saturn with a small marker sprite. |

---

### 1.2 Exoplanets, Stars & Star-Forming Regions

#### Exoplanet Systems (New `StarSystemRegion` builders in `CosmosEngine.ts`)
Use `buildK218()` and `buildPsrB1257()` as templates:
1. Add exact `{ ra, dec, distLy }` to `REAL_SKY_CATALOG` in `skyCoords.ts`.
2. Write `private build<Name>(): StarSystemRegion` in `CosmosEngine.ts` using `makeStarBody()` + `makeOrbiting()`.
3. Push it inside `this.regions` in `buildUnifiedCosmos()`.
4. Add custom texture routing in `resolvePlanetTextureKind()` in `SeamlessRenderer.ts` if needed.

| System / Object | Key Parameters & Special Rendering |
| :--- | :--- |
| **`Kepler-90`** | G0V star (`1.2 M☉`), 8 known planets (`b`–`h`, plus `i`) packed within ~1 AU. Scale spacing gently so inner rocky worlds don't clip into the star. |
| **`TOI-178`** | K-dwarf hosting 6 planets in a famous **18:9:6:4:3** Laplace resonant chain. Great showcase for resonant orbital harmony. |
| **`J1407b` (Super-Rings)** | Young K-star companion with giant ringed disk (`ringInner: 1.8`, `ringOuter: 16.0`). Add a dedicated radial ring texture variant with dozens of exomoon gaps. |
| **`PDS 70b/c`** | Young T Tauri star (`5.4 Myr`) with two **actively accreting protoplanets** inside a wide dust cavity. Combine `createProtoDiskMaterial()` (with wide gap) + two small glowing circumplanetary ring sprites orbiting inside the gap. |
| **`Kepler-1520b`** | Ultra-short-period (`15.7 hr`) disintegrating rocky world. Attach an anti-solar warm dusty comet tail using `createFeatheredBeamMaterial('#ffb060', 0.28, 2.2)`. |
| **`LHS 1140b`** | Nearby M4.5V (`48.8 ly`) rocky/water-world candidate in HZ. Use `exo_ocean` texture with thick white atmospheric rim (`atmosphereIntensity: 0.85`). |
| **`HD 209458b` / `WASP-39b`** | Puffy hot Jupiters (`e ≈ 0`, close-in). Add a soft blue-white escaping H-α atmospheric exosphere halo + faint anti-stellar tail. |
| **`Beta Pictoris`** | Young A6V star (`63.4 ly`) with iconic **edge-on debris disk** + giant planet `b`. Reuse `debris_disk` exotic kind + add a live orbiting planet. |

#### Stars, Variables & Compact/Nebular Objects
| Object | Type | How to Add |
| :--- | :--- | :--- |
| **`Vega`** | A0V (`25.0 ly`, rapid pole-on oblate rotator + debris disk) | Add as `debris_disk` exotic (or `StarSystemRegion` with `scale.y = 0.80` oblateness). |
| **`R136a1`** | Most massive known star (`~200 M☉`, Tarantula Nebula, LMC) | Add to `REAL_SKY_CATALOG` + bright blue-white `star` region with fierce stellar-wind halo. |
| **`VY Canis Majoris` & `Stephenson 2-18`** | Extreme red hypergiants (`~1,420–2,150 R☉`) | Add as star regions with huge `visualRadius`, deep crimson `createStarMaterial('#ff5228')`, and irregular dusty mass-loss cloud (`createNebulaPointsMaterial`). |
| **Cepheid / RR Lyrae variables** | Pulsating standard-candle stars (e.g. `Delta Cephei`, `5.37 d` period) | Add `pulseAmp` / `pulseFreq` fields to `Body` (or exotic) and modulate `starMat.uniforms.uIntensity` + `group.scale` sinusoidally in `syncAndRender`. |
| **`WISE 0855`** | Coldest known Y-type brown dwarf (`~250 K`, `7.4 ly`) | Add as `brown_dwarf` exotic with dark slate-indigo water-cloud palette and very dim glow. |
| **Herbig–Haro (HH) jets** | Bipolar collimated shock knots from protostars (e.g. `HH 47`, `HH 212`) | Add `'hh_jet'` kind to `ExoticStructure`; render a small dusty core + `createRelativisticJets()` + periodic moving bow-shock arc rings along the jet axis. |
| **Bok globules** | Dense collapsing dark molecular clouds | Reuse `dark_nebula` exotic kind with smaller radius and bright ionized outer rim halo. |
| **`IC 443` (Jellyfish Nebula)** | Asymmetric shock-heated SNR (`5,000 ly`) | Add to `this.nebulae` using `kind: 'veil'` with warm orange/cyan H-α/O-III colors. |

---

### 1.3 Galaxies & Large-Scale Structure

| Object | Kind | How to Add |
| :--- | :--- | :--- |
| **`Local Bubble`** | ~1,000-ly supernova-carved cavity surrounding the Sun | In `SeamlessRenderer.ts`, add a very faint irregular Fresnel shell (`radius ≈ 780`, `opacity ≈ 0.015`, cool blue-violet edge) centered near `solar_system.baseOrigin`. |
| **`Radcliffe Wave`** | 9,000-ly undulating chain of star-forming clouds in the Local Arm | Add an exotic `'radcliffe_wave'` using a `CatmullRomCurve3` sinusoidal tube/point ribbon passing near `orion_m42` inside the Milky Way disk. |
| **`Laniakea Supercluster`** | Home supercluster (~520 Mly across, gravitational watershed flowing toward Great Attractor) | Add an optional `'supercluster_flow'` overlay group of faint velocity-streamline `THREE.Line` curves converging toward the Shapley/Great Attractor direction (toggleable in Controls). |
| **`Shapley Attractor`** | Massive galaxy supercluster (~650 Mly) | Add to `REAL_SKY_CATALOG` + cluster of ~60 glowing golden-white elliptical sprites in `createExoticVisual`. |
| **`Sloan` & `Hercules–Corona Borealis` Great Walls** | Giant cosmic filament walls | Extend `buildCosmicWeb()` in `SeamlessRenderer.ts` to seed dense curved node chains at the true RA/Dec directions instead of pure random nodes. |
| **`Stephan's Quintet`** | Compact interacting group of 5 galaxies (`290 Mly`) | Add `'galaxy_group'` exotic rendering 5 small tilted galaxy point clouds + tidal bridge filaments connecting them. |
| **`Mice Galaxies` (NGC 4676)** | Pair of colliding spirals with long straight tidal tails | Reuse `antennae` kind in `createGalaxyVisual` with tighter separation and longer straight tails. |
| **`Cygnus A`** | Classic FR-II double-lobed radio galaxy (`~760 Mly`) | Reuse `radio_galaxy` kind + add two large soft Fresnel radio-lobe clouds at the ends of its `createRelativisticJets()`. |
| **`OJ 287`** | Binary SMBH blazar (`18B M☉` + `150M M☉` orbiting every 12 yr) | Add as a `quasar` exotic with a secondary orbiting BH sprite + slight precessing jet wobble. |
| **JWST "Little Red Dots" (LRDs)** | Compact enigmatic high-z (`z ≈ 4–8`) crimson AGN/starbursts | Reuse `jwst_highz` kind with compact radius and deep ruby-red core glow. |
| **`Einstein Cross` (`Q2237+030`)** | Quadruply lensed background quasar around a foreground galaxy | Add `'einstein_cross'` exotic: central soft golden lensing galaxy + 4 bright symmetric pinpoint blue-white quasar images arranged around it. |
| **`NGC 1052-DF2`** | Ultra-Diffuse Galaxy (UDG), low dark-matter candidate | Add as `elliptical` galaxy with very low `alpha` (`0.12`), larger puff sizes, and sparse star count. |
| **BAO shells** | Baryon Acoustic Oscillation standard-ruler shells (`~490 Mly` radius) | Add an optional faint wireframe/Fresnel sphere-ring layer (`opacity ≈ 0.03`) in deep extragalactic space (`r > 12,000`). |
| **NANOGrav GW background** | Low-frequency stochastic gravitational-wave background from SMBH binaries | Add an optional subtle large-scale animated interference ripple shader overlay across the Cosmic Web (`createGravWaveMaterial()` at cosmological scale). |

---

## Part 2 — Bigger Engineering & Live-Data Upgrades

### 2.1 True `1s = 1s` Real-Time Clock Mode
- **Why:** Currently minimum slider speed is `0.0001×` (`~8 simulated min/sec`), which eliminates wagon-wheel aliasing, while true wall-clock real-time is `~1.16e-5 ×` relative to `baseDt = 0.0025 yr/frame` at 60 FPS.
- **How to add:**
  1. Add a **`Real-Time (Now)`** toggle button in `index.html` right next to `Today`.
  2. When active, set `cosmos.epochDateMs = Date.now()` and bypass `w.stepFrame()` stepping in `main.ts` — instead compute every Solar System body from `computePlanetStateJ2000(el, new Date())` and `syncMoonToEarth()` directly from wall-clock UTC each frame (or once per second for planets, every frame for Earth GMST + moons).
  3. This gives zero numerical drift, exact live sunlight terminator right now, and smooth real-time satellite/moon motion.

### 2.2 Live NASA JPL Horizons API Sync
- **Endpoint:** `https://ssd.jpl.nasa.gov/api/horizons.api?format=json&COMMAND='399'&EPHEM_TYPE='VECTORS'&CENTER='500@0'&START_TIME='2026-12-27'&STOP_TIME='2026-12-28'&STEP_SIZE='1d'`
- **CORS note:** JPL Horizons does **not** always send browser CORS headers for direct client-side `fetch()` — run a tiny proxy route (e.g. Cloudflare Worker, Render Web Service, or Vite dev `server.proxy` entry in `vite.config.ts`).
- **How to add:**
  1. Add `src/engine/horizonsClient.ts` to query state vectors (`X, Y, Z, VX, VY, VZ` in AU & AU/day → multiply velocity by `365.25` for AU/yr, map Ecliptic `(x, y, z)` → Three.js `(x, z, -y)`).
  2. Fall back automatically to local `computePlanetStateJ2000()` when offline or rate-limited.
  3. Add a **"Sync JPL Live"** button inside the Ephemeris Date panel calling `applyHorizonsVectors(solar.world.bodies)`.

### 2.3 Near-Real-Time NASA SDO Sun Texture
- **Source:** NASA SDO latest images (`https://sdo.gsfc.nasa.gov/assets/img/latest/latest_1024_HMIIC.jpg` for visible continuum sunspots, `latest_1024_0171.jpg` for 171 Å golden EUV corona).
- **Note:** SDO images are **flat disk projections** (one hemisphere facing Earth), not full equirectangular `360°` maps — either map onto the Earth-facing hemisphere with blended procedural continuation on the far side, or use a CORS proxy and display as a live inset/billboard option.
- **How to add:** Add a toggle in Controls -> load via `THREE.TextureLoader` (same pattern as `textures.ts`), fallback cleanly to bundled `/textures/sun.jpg`.

### 2.4 NASA GIBS / NOAA Live Earth Clouds, Aurora & Monthly Blue Marble
- **Live Clouds (near-real-time):** NASA GIBS WMTS / NOAA global IR cloud mosaic stitched into a `1024×512` offscreen canvas using the exact **fixed-size in-place canvas update** we already built in `src/renderer/textures.ts` (WebGL2 immutable-storage safe!).
- **Live Aurora Oval:** Fetch `https://services.swpc.noaa.gov/json/ovation_aurora_latest.json` (CORS-enabled JSON grid of `[lon, lat, probability]`). Paint onto a fixed `512×256` translucent additive aurora canvas texture and mount a shell at `scale = 1.028` above Earth's clouds.
- **12 Monthly Blue Marble Seasonal Earth Textures:**
  1. Download NASA Blue Marble Next Generation equirectangular JPEGs (2K ≈ ~300–500 KB each → ~5 MB total) into `public/textures/earth_months/01.jpg` … `12.jpg`.
  2. In `SeamlessRenderer.ts`, track `lastEarthMonth`; when `curSimDate.getUTCMonth()` changes, load that month's texture via `TextureLoader` and swap `cMat.uniforms.uMap.value` (remember: always use a fresh `TextureLoader` texture, never resize a `CanvasTexture`!).

### 2.5 Real Binary Datasets (`public/data/`)
| Dataset | Format & Size | How to Integrate |
| :--- | :--- | :--- |
| **Gaia DR3 bright subset (100k–250k stars)** | Packed binary `Float32Array` (`x, y, z, r, g, b, mag` = 28 bytes/star → ~2.8–7 MB) generated offline by a Python/Node script from Gaia TAP query | Create `src/universe/gaiaLoader.ts`: `fetch('/data/gaia_100k.bin')`, decode into `THREE.BufferGeometry` attributes, render with `createGalaxyPointsMaterial()` and hide/reduce the procedural `buildBackgroundStars()`. |
| **Real Planck 2018 CMB map** | Equirectangular `2048×1024` JPG/PNG (~400 KB–1 MB, derived from Planck SMICA map with dipole subtracted) | Place in `public/textures/planck_cmb.jpg`, load via `THREE.TextureLoader`, pass `uCmbTex` into `createCMBMaterial()` in `exoticEffects.ts`. |
| **Compact JPL DE440 Chebyshev kernels** | Parsed JSON/binary subset of DE440 polynomial segments (e.g. 1900–2100 for 8 planets + Sun + Moon ≈ 3–8 MB) | Write `src/engine/de440.ts` evaluating Clenshaw Chebyshev recurrence for exact position & velocity; hook into `CosmosEngine.setSolarSystemDate()` and optional analytical mode. |

### 2.6 Logarithmic / Reverse-Z Depth Buffer for True Linear Interstellar Distances
- **Why it matters:** Right now `skyCoords.ts` compresses `4.37 ly → 446 units` and `10.4 Gly → 25,000 units` because standard `24-bit` perspective depth loses precision across `0.08 → 10⁹` units (causing z-fighting).
- **How to enable in Three.js:**
  1. In `SeamlessRenderer.ts` constructor: pass `logarithmicDepthBuffer: true` to `new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true })`.
  2. Set `camera.far = 1e12` (or keep floating-origin relative scaling with `linearScale` toggle!).
  3. **Custom shader requirement:** Every custom `ShaderMaterial` (`blackHoleShader.ts`, `shaders.ts`, `exoticEffects.ts`) **must** include Three.js's built-in log-depth GLSL chunks:
     - Vertex: `#include <common>`, `#include <logdepthbuf_pars_vertex>`, and `#include <logdepthbuf_vertex>` after `gl_Position = ...`.
     - Fragment: `#include <logdepthbuf_pars_fragment>` and `#include <logdepthbuf_fragment>` at start of `main()`.
  4. **UX trade-off:** In true linear mode, stars vanish into tiny black voids between systems — keep an **Auto-Warp Cruise** indicator and bright `space-beacon-label` markers always visible so users can still navigate effortlessly.

### 2.7 Retarded Light-Travel Delay (`t - d / c`) & Aberration
- **Where it matters:** Neptune sits ~`4.17 light-hours` from the Sun; Saturn ~`1.33 light-hours`.
- **How to add:**
  1. Add a **"Light-Time Delay"** toggle checkbox in `index.html`.
  2. In `CosmosEngine.ts` (or a render-side visual offset in `SeamlessRenderer.ts` so the underlying N-body integrator stays strictly at coordinate time `t`!):
     - Compute `distAU = hypot(body.x - camAU.x, body.y - camAU.y, body.z - camAU.z)`.
     - Compute light delay in years: `delayYr = distAU / ASTRO.C_AU` (`C_AU ≈ 63,241 AU/yr`).
     - Either evaluate `computePlanetStateJ2000(el, new Date(curMs - delayYr * 365.25 * 86400000))` or use first-order linear retardation `pos_obs = pos - v * delayYr` (accurate to `< 1e-4°` for planets!).
  3. Keep displaying both **coordinate time** and **observer light-travel time** inside the telemetry inspector.

### 2.8 Full 4D Boyer–Lindquist Carter-Constant RK4 Kerr Ray-Marcher
- **Why:** Current `blackHoleShader.ts` uses Schwarzschild geodesic acceleration + an ad-hoc Cartesian Lense–Thirring `cross(spinAxis, dir)` term. It renders the correct Kerr outer horizon $r_+$, Bardeen–Press–Teukolsky ISCO, Novikov–Thorne disk, and Boyer–Lindquist photon-orbit asymmetry, **but** isn't an exact 4D Kerr geodesic integrator.
- **How to implement at interactive FPS in WebGL2:**
  1. Render `bhMesh` into a **half-resolution** offscreen `WebGLRenderTarget` (4× fewer fragment pixels!) and composite smoothly over the main scene with subtle bilateral/edge-aware blending.
  2. Convert incoming ray `(ro, rd)` from Cartesian `(x, y, z)` to Boyer–Lindquist `(r, θ, φ)` and compute the conserved constants:
     - Energy `E`, axial angular momentum `L_z`, and **Carter constant** `Q = p_θ² + cos²θ * (L_z²/sin²θ - a²E²)`.
  3. Integrate `(r, θ, φ, p_r, p_θ)` with **RK4** along affine parameter `λ` using exact Boyer–Lindquist metric equations (`Σ = r² + a²cos²θ`, `Δ = r² - 2Mr + a²`).
  4. Stop if `r <= r_+` (shadow), `r > outerBound` (sample `sampleLensedBgGlow()` with `uSkyInvMat`), or when crossing `θ = π/2` (sample Novikov–Thorne accretion disk with exact Kerr redshift factor $g = E_{\text{obs}} / E_{\text{em}}$).

---

## Part 3 — Additional Planetary, Solar & Deep-Space Physics Details

### 3.1 Planetary & Solar Physics Details
| Feature | Real Physics | Where & How to Add |
| :--- | :--- | :--- |
| **Magnetospheres & Van Allen radiation belts** | Dipole magnetic cavities shaped by solar wind (Earth, Jupiter, Saturn) | In `SeamlessRenderer.ts`, attach a toggleable dipole loop group (`CatmullRomCurve3` matching $r = L \sin^2\theta$) + soft additive torus shells for inner/outer Van Allen belts on Earth, Jupiter, and Saturn. |
| **Io's plasma torus** | Sulfur/oxygen ionized ring sculpted along Jupiter's magnetic equator by Io's volcanoes | Add a tilted additive `TorusGeometry(1.85, 0.22, 16, 72)` inside Jupiter's `moonFrame` with a subtle amber-violet Fresnel `ShaderMaterial`. |
| **Saturn's hexagonal north-polar jet stream** | Standing 6-sided wave circling Saturn's north pole (~78°N) | Blend a 6-fold angular modulation `cos(6.0 * atan(...))` onto Saturn's north-polar latitude band inside `createEarthLikeMaterial()` (or overlay a faint north-polar cap texture). |
| **Jupiter's Great Red Spot drift** | Anticyclonic storm slowly drifting westward in System II longitude | Track a small GRS oval sprite/shader UV decal modulated by `(daysJ2000 * driftDegPerDay)` inside `createEarthLikeMaterial()` when `uIsJupiter > 0.5`. |
| **Mars seasonal polar-cap growth/retreat** | CO₂/H₂O ice caps expand/shrink with Mars solar longitude $L_s$ | Pass `uMarsSeason` (`sin(L_s)` computed from Mars orbital angle) to `createEarthLikeMaterial()` to smoothly expand/recede crisp white polar frost above `±70°` latitude. |
| **Planetary ring spokes** | Electrostatic radial dust streaks across Saturn's B-ring | Add subtle animated radial noise streaks inside `createRingShadowMaterial()` (`shaders.ts`) gated to `uRing` inside `[0.25, 0.60]`. |
| **Earth–Moon physical libration** | ~6.7° longitudinal / ~6.8° latitudinal apparent wobble from eccentric/inclined orbit | Instead of locking `moon` rigidly via `lookAt(earth)`, apply the exact mean anomaly difference `(ν - M)` around local `+Y` and latitude tilt `-β` around local `+X` after `lookAt(earth)`. |
| **Janus / Epimetheus co-orbital swap** | Saturn's twin moons swap inner/outer orbits by ~50 km every 4 years | Add both to `MAJOR_MOON_SPECS` and swap their `orbitR` smoothly on a 4-year sinusoidal phase term (`Math.sin(daysJ2000 / 1461 * Math.PI * 2)`). |
| **Solar 11-year sunspot butterfly cycle** | Active sunspot latitudes migrate from ±30° toward equator every ~11 yr | Add `uSolarCyclePhase` uniform to `createStarMaterial()` (`shaders.ts`) placing dark animated sunspot pairs migrating across latitude with `11 yr` period. |
| **Parker spiral interplanetary magnetic field** | Archimedean spiral magnetic field lines dragged out by the rotating Sun | In `buildKuiperAndOort()`, add 8–12 faint logarithmic/Archimedean spiral `THREE.Line` arms (`r = v_sw / Ω * φ`) rotating gently with solar sidereal period (~25 d). |
| **Parker Solar Probe live track** | Closest human spacecraft to the Sun (`q ≈ 0.046 AU`, high eccentricity) | Add an elliptical `isTestParticle: true` marker in `presets.ts` with `a ≈ 0.39 AU`, `e ≈ 0.88`, `i ≈ 3.4°` updated by `computePlanetStateJ2000`. |
| **Vesta Dawn shape model & Haumea exact dimensions** | Dawn spacecraft irregular spheroid & stellar-occultation triaxial axes (`2,322 × 1,704 × 1,026 km`) | Refine `haumea` scale ratios to exact `(1.132, 0.500, 0.830)` normalized and optionally load a low-poly `vesta.glb` mesh from NASA 3D Resources into `public/models/`. |

### 3.2 Additional Deep-Space & Cosmological Phenomena
| Phenomenon | Real Physics | Where & How to Add |
| :--- | :--- | :--- |
| **Population III first stars** | Metal-free supermassive early stars (`~100–300 M☉`, `z > 10`) | Add a high-z star cluster exotic near `jades_gs_z14` with blazing blue-white `createStarMaterial('#9fc5ff')` stars. |
| **Thorne–Żytkow objects** | Red supergiant containing a neutron star inside its core | Add exotic/star entry with crimson giant envelope + faint internal pulsar X-ray core shimmer. |
| **Pair-instability supernovae** | Extreme `>130 M☉` stars completely disrupted with no remnant | Extend `collapseStarToRemnant()` in `stellarPhysics.ts` to optionally trigger a bright expanding double-shell nebula leaving no BH/NS remnant above `130 M☉`. |
| **Common-envelope & symbiotic binaries** | Binary star orbiting inside companion's expanded giant envelope / accretion wind | Add a `StarSystemRegion` with an asymmetric glowing teardrop gas envelope (`ShaderMaterial`) enveloping both cores. |
| **Blue stragglers** | Rejuvenated hot blue stars inside old globular clusters | Scatter 8–12 brighter `#a8d8ff` stars inside `omega_centauri` in `createClusterVisual()`. |
| **CMB Cold Spot (`Eridanus Supervoid`)** | Anomalously cold ~10° patch in the CMB | Stamp a soft dark-blue radial depression onto `createCMBMaterial()` (`exoticEffects.ts`) aligned toward Eridanus (`RA 3.25h, Dec -19.6°`). |
| **CMB dipole anisotropy** | ±3.37 mK velocity dipole from Local Group's ~600 km/s motion relative to CMB | Add optional `uDipoleStrength` cosine tint (`dot(vDir, cmbApexDir)`) inside `createCMBMaterial()`. |
| **WHIM & Lyman-alpha forest** | Diffuse warm-hot gas threading cosmic filaments | Enhance `buildCosmicWeb()` line segments with soft additive volumetric filament tubes (`TubeGeometry` or billboarded fBM ribbons). |
| **Cosmic Neutrino Background (CνB)** | Relic 1.95 K neutrino sea from 1 s after the Big Bang | Add a faint toggleable deep-space overlay shell with subtle cyan thermal noise alongside the CMB toggle. |
| **Ultra-High-Energy Cosmic Rays (UHECRs)** | Rare $10^{19}–10^{20}\text{ eV}$ charged particles curving in magnetic fields | Optional animated particle-streak visual layer shooting gently from active AGN (`M87`, `Centaurus A`). |
| **Gravitational microlensing events** | Background star temporarily brightening/warping as a compact object passes in front | Add a compact lens showcase exotic animating an Einstein ring brightening peak matching Paczyński curve $A(u) = \frac{u^2 + 2}{u\sqrt{u^2 + 4}}$. |
| **Off-axis GRB afterglow (`GW170817`)** | Asymmetric polar blue kilonova + equatorial red lanthanide ejecta + off-axis jet | Upgrade `gw170817` in `SeamlessRenderer.ts` to separate a narrow relativistic blue polar jet cone tilted ~20° from a slower torus of warm red r-process ejecta. |

---

## Part 4 — Astronomy & Science-Instrument Tools

| Tool | Purpose | Where & How to Add |
| :--- | :--- | :--- |
| **RA/Dec & Galactic coordinate grids** | Toggleable celestial sphere latitude/longitude wireframe overlays | Build two `THREE.Group` meridian/parallel circle spheres (`r = 115,000`) in `SeamlessRenderer.ts`: one aligned to Equatorial J2000, one to `this.skyGalQuat` (Galactic). Toggle from Controls. |
| **Live Hertzsprung–Russell (H–R) diagram** | Plots luminosity vs. surface temperature for every star in the scene | Add a `<canvas>` panel inside the Telemetry drawer (`src/ui/hrDiagram.ts`) plotting `log10(T_eff)` (reversed X-axis) vs. `log10(L/L☉)` (Y-axis) colored by spectral class, highlighting the currently selected star. |
| **Exoplanet transit light-curve simulator** | Shows real host-star brightness dip when `TRAPPIST-1` or `K2-18b` transits | Add `src/ui/transitChart.ts` computing star–planet overlap fraction relative to a line-of-sight vector (`F = 1 - (R_p/R_*)²` inside transit) and graphing live normalized flux. |
| **Radial-velocity Doppler readout** | Computes host-star line-of-sight wobble `v_r` (m/s) | Inside `updateInspector()` (`main.ts`), project `hostStar.vx/vy/vz` onto the camera sightline and display Doppler shift `Δλ / λ = v_r / c` in m/s and nm. |
| **Apparent magnitude & angular size readout** | Real `m_V` and arcsec/arcmin diameter from Earth or current camera | Compute `theta = 2 * atan(R_real / dist)` and `m = M + 5 * log10(d_pc / 10)` (or phase-corrected solar-system magnitude) inside `updateInspector()`. |
| **Blackbody spectrum curve viewer** | Plots Planck radiation law $B_\lambda(T)$ with visible-light rainbow band | Add a tiny `<canvas>` in the Telemetry drawer evaluating Planck's formula across `100–2000 nm` for the selected star's `temperatureK`. |
| **Planet-surface horizon sky view** | Stand on Earth/Moon/Mars looking up at the real sky & moving Sun | Add a **"Surface View"** button in the inspector placing `flight.pos` at `1.002 * R` facing along the local zenith tangent vector, locking camera to the planet's rotating quaternion. |
| **Eclipse & conjunction finder** | Scans ahead in time to jump straight to upcoming solar/lunar eclipses or oppositions | Add `src/engine/eventFinder.ts` stepping `computePlanetStateJ2000` + `computeMoonRelativeStateAU` over a window (e.g. 1–10 yr) to find Sun–Moon–Earth collinearity minima and jumping the date picker directly to each event. |
| **Multi-wavelength view toggle** | Switch scene palette between Visible, Infrared, X-ray, Gamma, and Radio | Add a uniform/layer visibility preset toggling nebula/Fermi/pulsar/radio-lobe/dust visibility and color-ramping (`Visible` hides Fermi Bubbles; `Gamma` lights them up!). |

---

## Part 5 — Performance, Architecture & Automated Testing

| Upgrade | Benefit | How to Add |
| :--- | :--- | :--- |
| **Web Worker N-body integrator** | Keeps 60 FPS UI/rendering smooth even with thousands of massive bodies | Move `SimulationWorld.stepFrame()` into `src/engine/simWorker.ts` communicating positions/velocities via zero-copy transferable `Float64Array` buffers. |
| **`InstancedMesh` / GPU particle buffers** | Smoothly render 10,000+ asteroids, moons, or ring particles | Replace per-body meshes for minor moons/asteroids with `THREE.InstancedMesh` updated from a flat `Float32Array` transform buffer. |
| **WebGPU compute shaders** | True GPU-accelerated N-body & larger galactic/hydrodynamic sims | Add an optional Three.js `WebGPURenderer` / WGSL compute-shader backend for compatible browsers while retaining WebGL2 as default fallback. |
| **Mobile & touch flight controls** | Pinch-to-warp, two-finger orbit/pan, virtual thumbstick on phones/tablets | Extend `FlightController.ts` pointer handling with active `PointerEvent` tracking map + pinch-distance delta scaling. |
| **Automated Playwright visual regression tests** | Verify WebGL shaders, textures, HUD, and frame rendering in CI without manual Chrome remote-debugging setup | Add a `playwright.config.ts` launching headless Chromium (`--use-gl=angle --use-angle=swiftshader`), asserting zero console errors, `/textures/*.jpg` 200 OK, and capturing reference screenshots. |

---

## Recommended Build Order (Lowest Effort → Highest Impact)

1. **Quick content pack:** `Ixion`, `Varuna`, `2012 VP113`, Hilda asteroids, shepherd moons (`Prometheus`/`Pandora`/`Daphnis`), `Zodiacal light`, Solar prominences, and `Parker Solar Probe`.
2. **Iconic live regions:** `Kepler-90`, `TOI-178`, `J1407b`, `PDS 70b/c`, `Beta Pictoris`, `Einstein Cross (Q2237+030)`, `Cygnus A` radio lobes, and `GW170817` off-axis afterglow.
3. **Real-time & science instruments:** `Real-Time (Now)` wall-clock mode + light-travel delay (`t - d/c`) + 12 monthly Blue Marble Earth textures + H–R diagram + transit light-curve + RA/Dec & Galactic grids + multi-wavelength toggle.
4. **Heavy datasets & physics:** Planck 2018 CMB texture → Gaia DR3 100k binary starfield → half-res 4D Boyer–Lindquist Kerr shader → logarithmic depth buffer linear-distance mode → Web Worker / Playwright CI.
