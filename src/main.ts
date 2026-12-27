import * as THREE from 'three';
import { SpaceAudioEngine } from './audio/SpaceAudioEngine.ts';
import { analyticalPerihelionPrecessionRad } from './engine/integrator.ts';
import { computePlanetStateJ2000, JPL_J2000_PLANETS, REAL_ROTATION_HOURS } from './engine/ephemeris.ts';
import { collapseStarToRemnant } from './engine/stellarPhysics.ts';
import { computeOrbitalElements } from './engine/telemetry.ts';
import type { Body, BodyKind, CollisionMode, IntegratorType } from './engine/types.ts';
import {
  ASTRO,
  eddingtonLuminosityLsun,
  formatLengthFromSim,
  formatLightTravelTime,
  formatMassMsun,
  formatSci,
  formatVelocityFromSim,
  getG,
  hawkingTemperatureK,
  kerrISCORadiusInRs,
  schwarzschildRadiusMeters,
} from './engine/units.ts';
import { renderTelemetryChart } from './ui/telemetryChart.ts';
import { renderHRDiagram } from './ui/hrDiagram.ts';
import { renderBlackbodyChart } from './ui/blackbodyChart.ts';
import { renderTransitChart } from './ui/transitChart.ts';
import { CosmosEngine } from './universe/CosmosEngine.ts';
import { evaluateCosmicEpoch } from './universe/cosmology.ts';
import { FlightController } from './universe/FlightController.ts';
import { applySavedCosmos, captureCanvasPNG, downloadJSON, serializeCosmos, type SavedUniverseState } from './universe/persistence.ts';
import { SeamlessRenderer, type SelectableTarget } from './universe/SeamlessRenderer.ts';
import { REAL_SKY_CATALOG } from './universe/skyCoords.ts';

const SPAWN_TEMPLATES: Record<
  string,
  { name: string; kind: BodyKind; baseMassMsun: number; color?: string }
> = {
  planet: { name: 'Exoplanet', kind: 'planet', baseMassMsun: ASTRO.M_EARTH_MSUN, color: '#38bdf8' },
  gas_giant: { name: 'Gas Giant', kind: 'gas_giant', baseMassMsun: ASTRO.M_JUPITER_MSUN, color: '#f59e0b' },
  red_dwarf: { name: 'Red Dwarf', kind: 'star', baseMassMsun: 0.2 },
  sun_star: { name: 'Yellow Dwarf Star', kind: 'star', baseMassMsun: 1.0 },
  hypergiant: { name: 'Blue Hypergiant', kind: 'star', baseMassMsun: 25.0 },
  white_dwarf: { name: 'White Dwarf', kind: 'white_dwarf', baseMassMsun: 1.1 },
  neutron_star: { name: 'Pulsar (Neutron Star)', kind: 'neutron_star', baseMassMsun: 1.6 },
  black_hole: { name: 'Stellar Black Hole', kind: 'black_hole', baseMassMsun: 15.0 },
  smbh: { name: 'Supermassive BH', kind: 'smbh', baseMassMsun: 1.0e6 },
};

function formatCosmicDist(units: number): string {
  if (units < 220) return `${(units / 4.5).toFixed(1)} AU`;
  if (units < 9000) return `${((units / 5600) * 52).toFixed(1)} kly`;
  return `${((units / 16000) * 2.5).toFixed(2)} Mly`;
}

function main(): void {
  const viewportEl = document.getElementById('viewport')!;
  const labelLayerEl = document.getElementById('label-layer')!;

  const cosmos = new CosmosEngine();
  const renderer = new SeamlessRenderer(viewportEl, labelLayerEl);
  renderer.initCosmos(cosmos);
  const flight = new FlightController(viewportEl);
  const audio = new SpaceAudioEngine();

  // DOM References
  const locationReadout = document.getElementById('location-readout')!;
  const btnReset = document.getElementById('btn-reset') as HTMLButtonElement;
  const btnReverse = document.getElementById('btn-reverse') as HTMLButtonElement;
  const btnPlay = document.getElementById('btn-play') as HTMLButtonElement;
  const speedSlider = document.getElementById('speed-slider') as HTMLInputElement;
  const speedLabel = document.getElementById('speed-label')!;
  const simTimeEl = document.getElementById('sim-time')!;
  const flightReadout = document.getElementById('flight-readout')!;
  const statusReadout = document.getElementById('status-readout')!;

  const btnGuide = document.getElementById('btn-guide') as HTMLButtonElement;
  const guideDialog = document.getElementById('guide-dialog') as HTMLDialogElement;
  const leftPanel = document.getElementById('left-panel')!;
  const rightPanel = document.getElementById('right-panel')!;
  const btnOpenLeft = document.getElementById('btn-open-left') as HTMLButtonElement;
  const btnOpenRight = document.getElementById('btn-open-right') as HTMLButtonElement;
  const toggleLeft = document.getElementById('toggle-left') as HTMLButtonElement;
  const toggleRight = document.getElementById('toggle-right') as HTMLButtonElement;

  const modeInspectBtn = document.getElementById('mode-inspect') as HTMLButtonElement;
  const modeSpawnBtn = document.getElementById('mode-spawn') as HTMLButtonElement;
  const spawnHintEl = document.getElementById('spawn-hint')!;
  const spawnTemplateSelect = document.getElementById('spawn-template') as HTMLSelectElement;
  const spawnMassMult = document.getElementById('spawn-mass-mult') as HTMLInputElement;
  const spawnMassVal = document.getElementById('spawn-mass-val')!;
  const spawnAutoOrbit = document.getElementById('spawn-auto-orbit') as HTMLInputElement;

  const activeRegionNote = document.getElementById('active-region-note')!;
  const integratorSelect = document.getElementById('integrator-select') as HTMLSelectElement;
  const collisionSelect = document.getElementById('collision-select') as HTMLSelectElement;
  const chk1pn = document.getElementById('chk-1pn') as HTMLInputElement;
  const chkEvol = document.getElementById('chk-evol') as HTMLInputElement;

  const chkTrails = document.getElementById('chk-trails') as HTMLInputElement;
  const chkLabels = document.getElementById('chk-labels') as HTMLInputElement;
  const chkConstellations = document.getElementById('chk-constellations') as HTMLInputElement;
  const chkCosmicDrift = document.getElementById('chk-cosmic-drift') as HTMLInputElement;
  const chkLightDelay = document.getElementById('chk-light-delay') as HTMLInputElement;
  const chkCelestialGrids = document.getElementById('chk-celestial-grids') as HTMLInputElement;
  const chkMagnetospheres = document.getElementById('chk-magnetospheres') as HTMLInputElement;
  const wavelengthSelect = document.getElementById('wavelength-select') as HTMLSelectElement;
  const btnRealtime = document.getElementById('btn-realtime') as HTMLButtonElement;
  const hrCanvas = document.getElementById('hr-canvas') as HTMLCanvasElement;
  const bbCanvas = document.getElementById('bb-canvas') as HTMLCanvasElement;
  const transitCanvas = document.getElementById('transit-canvas') as HTMLCanvasElement;
  const chkGrid = document.getElementById('chk-grid') as HTMLInputElement;
  const chkHz = document.getElementById('chk-hz') as HTMLInputElement;
  const chkVel = document.getElementById('chk-vel') as HTMLInputElement;
  const chkWarp = document.getElementById('chk-warp') as HTMLInputElement;
  const chkTrueScale = document.getElementById('chk-true-scale') as HTMLInputElement;
  const ephemerisDate = document.getElementById('ephemeris-date') as HTMLInputElement;
  const btnToday = document.getElementById('btn-today') as HTMLButtonElement;
  const bloomSlider = document.getElementById('bloom-slider') as HTMLInputElement;
  const bloomVal = document.getElementById('bloom-val')!;
  const btnAudio = document.getElementById('btn-audio') as HTMLButtonElement;
  const epochSlider = document.getElementById('epoch-slider') as HTMLInputElement;
  const epochLabel = document.getElementById('epoch-label')!;
  const btnTour = document.getElementById('btn-tour') as HTMLButtonElement;
  const btnCapture = document.getElementById('btn-capture') as HTMLButtonElement;
  const btnSave = document.getElementById('btn-save') as HTMLButtonElement;
  const btnLoad = document.getElementById('btn-load') as HTMLButtonElement;
  const fileLoad = document.getElementById('file-load') as HTMLInputElement;

  const inspNameEl = document.getElementById('insp-name')!;
  const inspBadgeEl = document.getElementById('insp-badge')!;
  const inspDescEl = document.getElementById('insp-desc')!;
  const inspActionsEl = document.getElementById('insp-actions')!;
  const btnFly = document.getElementById('btn-fly') as HTMLButtonElement;
  const btnSupernova = document.getElementById('btn-supernova') as HTMLButtonElement;
  const btnDelete = document.getElementById('btn-delete') as HTMLButtonElement;
  const inspGridEl = document.getElementById('insp-grid')!;
  const sysTelemetryEl = document.getElementById('sys-telemetry')!;
  const chartCanvas = document.getElementById('telemetry-chart') as HTMLCanvasElement;
  const chartTitleEl = document.getElementById('chart-title')!;
  const fpsReadoutEl = document.getElementById('fps-readout')!;
  const eventLogEl = document.getElementById('event-log')!;
  const atlasListEl = document.getElementById('atlas-list')!;

  function populateAtlas(): void {
    atlasListEl.innerHTML = '';
    let count = 0;
    const addEntry = (name: string, tag: string, target: SelectableTarget) => {
      count++;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'atlas-item';
      btn.innerHTML = `<span>${name}</span><span class="atlas-tag">${tag}</span>`;
      btn.addEventListener('click', () => handleSelect(target, true));
      atlasListEl.appendChild(btn);
    };
    const heading = document.getElementById('atlas-heading');
    queueMicrotask(() => {
      if (heading) heading.textContent = `Known Universe Atlas (${count} Objects)`;
    });
    for (const r of cosmos.regions) {
      addEntry(r.name, r.category.replace('_', ' '), { kind: 'region', regionId: r.id });
      if (r.id === 'solar_system') {
        for (const b of r.world.bodies) {
          if (b.isTestParticle && b.kind !== 'comet') continue;
          addEntry(`↳ ${b.name}`, b.kind.replace('_', ' '), { kind: 'body', regionId: r.id, bodyId: b.id });
        }
      }
    }
    for (const n of cosmos.nebulae) {
      addEntry(n.name, 'nebula', { kind: 'nebula', nebulaId: n.id });
    }
    for (const c of cosmos.clusters) {
      addEntry(c.name, c.kind, { kind: 'cluster', clusterId: c.id });
    }
    for (const ex of cosmos.exotics) {
      addEntry(ex.name, ex.kind.replace('_', ' '), { kind: 'exotic', exoticId: ex.id });
    }
    for (const g of cosmos.galaxies) {
      addEntry(g.name, 'galaxy', { kind: 'galaxy', galaxyId: g.id });
    }
  }

  let cursorMode: 'inspect' | 'spawn' = 'inspect';
  let selected: SelectableTarget | null = { kind: 'body', regionId: 'solar_system', bodyId: 'earth' };
  let spawnCounter = 1;
  let slingshotStartRel: { x: number; y: number; z: number } | null = null;
  let slingshotEndRel: { x: number; y: number; z: number } | null = null;

  function setDrawerOpen(side: 'left' | 'right', open: boolean): void {
    const panel = side === 'left' ? leftPanel : rightPanel;
    const trigger = side === 'left' ? btnOpenLeft : btnOpenRight;
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
  }

  function handleSelect(target: SelectableTarget | null, shouldFly = false): void {
    selected = target;
    if (target && shouldFly) {
      flight.flyTo(cosmos, target);
    }
    updateInspector();
  }

  renderer.onLabelSelect = (target, flyTo) => handleSelect(target, flyTo);

  function syncPhysicsControlsToRegion(): void {
    const r = cosmos.getActiveRegion();
    activeRegionNote.textContent = `Nearest system: ${r.name}`;
    integratorSelect.value = r.world.config.integrator;
    collisionSelect.value = r.world.config.collisionMode;
    chk1pn.checked = r.world.config.relativistic1PN;
    chkEvol.checked = r.world.config.stellarEvolutionEnabled;
  }

  function setCursorMode(mode: 'inspect' | 'spawn'): void {
    cursorMode = mode;
    modeInspectBtn.classList.toggle('is-active', mode === 'inspect');
    modeSpawnBtn.classList.toggle('is-active', mode === 'spawn');
    flight.setEnabled(mode === 'inspect');
    viewportEl.style.cursor = mode === 'spawn' ? 'crosshair' : 'default';
    spawnHintEl.textContent =
      mode === 'spawn'
        ? 'Click on the nearest system plane to spawn. Drag away to slingshot!'
        : 'Fly freely anywhere in the universe, or click any object to inspect it.';
  }

  // Drawer & UI listeners
  btnOpenLeft.addEventListener('click', () => setDrawerOpen('left', leftPanel.hidden));
  btnOpenRight.addEventListener('click', () => setDrawerOpen('right', rightPanel.hidden));
  toggleLeft.addEventListener('click', () => setDrawerOpen('left', false));
  toggleRight.addEventListener('click', () => setDrawerOpen('right', false));

  btnPlay.addEventListener('click', () => {
    if (realTimeNowMode) {
      realTimeNowMode = false;
      btnRealtime.setAttribute('aria-pressed', 'false');
      btnRealtime.classList.remove('is-active');
    }
    cosmos.globalPaused = !cosmos.globalPaused;
    btnPlay.textContent = cosmos.globalPaused ? '▶' : '⏸';
  });

  btnReverse.addEventListener('click', () => {
    if (realTimeNowMode) {
      realTimeNowMode = false;
      btnRealtime.setAttribute('aria-pressed', 'false');
      btnRealtime.classList.remove('is-active');
    }
    cosmos.globalTimeDir = cosmos.globalTimeDir === 1 ? -1 : 1;
    btnReverse.textContent = cosmos.globalTimeDir === 1 ? '⇄' : '⟲';
  });

  btnReset.addEventListener('click', () => {
    cosmos.resetAll();
    renderer.initCosmos(cosmos);
    flight.resetToSolarHero();
    speedSlider.value = '0';
    speedLabel.textContent = '1.0×';
    btnPlay.textContent = '⏸';
    btnReverse.textContent = '⇄';
    handleSelect({ kind: 'body', regionId: 'solar_system', bodyId: 'earth' }, false);
  });

  speedSlider.addEventListener('input', () => {
    const exp = parseFloat(speedSlider.value);
    const mult = Math.pow(10, exp);
    cosmos.globalSpeedMult = mult;
    if (mult >= 10) speedLabel.textContent = `${mult.toFixed(0)}×`;
    else if (mult >= 0.1) speedLabel.textContent = `${mult.toFixed(1)}×`;
    else if (mult >= 0.01) speedLabel.textContent = `${mult.toFixed(2)}×`;
    else if (mult >= 0.001) speedLabel.textContent = `${mult.toFixed(3)}×`;
    else speedLabel.textContent = `${mult.toFixed(4)}×`;
  });

  modeInspectBtn.addEventListener('click', () => setCursorMode('inspect'));
  modeSpawnBtn.addEventListener('click', () => setCursorMode('spawn'));

  spawnMassMult.addEventListener('input', () => {
    const mult = Math.pow(10, parseFloat(spawnMassMult.value));
    spawnMassVal.textContent = `${mult >= 10 ? mult.toFixed(0) : mult.toFixed(2)}×`;
  });

  integratorSelect.addEventListener('change', () => {
    const w = cosmos.getActiveRegion().world;
    w.config.integrator = integratorSelect.value as IntegratorType;
    w.resetEnergyBaseline();
  });

  collisionSelect.addEventListener('change', () => {
    cosmos.getActiveRegion().world.config.collisionMode = collisionSelect.value as CollisionMode;
  });

  chk1pn.addEventListener('change', () => {
    cosmos.getActiveRegion().world.config.relativistic1PN = chk1pn.checked;
  });

  chkEvol.addEventListener('change', () => {
    cosmos.getActiveRegion().world.config.stellarEvolutionEnabled = chkEvol.checked;
  });

  chkTrails.addEventListener('change', () => { renderer.overlays.showTrails = chkTrails.checked; });
  chkLabels.addEventListener('change', () => { renderer.overlays.showLabels = chkLabels.checked; });
  chkConstellations.addEventListener('change', () => { renderer.overlays.showConstellations = chkConstellations.checked; });
  chkCosmicDrift.addEventListener('change', () => {
    cosmos.setCosmicDrift(chkCosmicDrift.checked);
    renderer.clearHelicalTrails();
    if (!chkCosmicDrift.checked) {
      flight.flyTo(cosmos, { kind: 'region', regionId: 'solar_system' });
    }
  });
  chkLightDelay.addEventListener('change', () => { renderer.overlays.showLightDelay = chkLightDelay.checked; });
  chkCelestialGrids.addEventListener('change', () => { renderer.overlays.showCelestialGrids = chkCelestialGrids.checked; });
  chkMagnetospheres.addEventListener('change', () => { renderer.overlays.showMagnetospheres = chkMagnetospheres.checked; });
  wavelengthSelect.addEventListener('change', () => {
    renderer.overlays.wavelengthBand = wavelengthSelect.value as typeof renderer.overlays.wavelengthBand;
  });

  let realTimeNowMode = false;
  let lastRealtimeSyncMs = 0;
  btnRealtime.addEventListener('click', () => {
    realTimeNowMode = !realTimeNowMode;
    btnRealtime.setAttribute('aria-pressed', String(realTimeNowMode));
    btnRealtime.classList.toggle('is-active', realTimeNowMode);
    if (realTimeNowMode) {
      cosmos.globalPaused = true;
      btnPlay.textContent = '▶';
      const now = new Date();
      ephemerisDate.value = formatTodayInput(now);
      cosmos.setSolarSystemDate(now);
      const solar = cosmos.getRegion('solar_system');
      if (solar) solar.world.simTime = 0;
      lastRealtimeSyncMs = Date.now();
      statusReadout.textContent = `LIVE UTC · ${now.toISOString().replace('T', ' ').slice(0, 19)} UTC (1s = 1s)`;
    } else {
      cosmos.globalPaused = false;
      btnPlay.textContent = '⏸';
      statusReadout.textContent = 'Left-Drag: 3D Orbit · Right-Drag: Free-Look 360° · Scroll: Warp · WASD + Q/E + Shift: Fly · Double-Click: Glide To';
    }
  });
  chkGrid.addEventListener('change', () => { renderer.overlays.showGravityGrid = chkGrid.checked; });
  chkHz.addEventListener('change', () => { renderer.overlays.showHabitableZone = chkHz.checked; });
  chkVel.addEventListener('change', () => { renderer.overlays.showVelocityVectors = chkVel.checked; });
  chkWarp.addEventListener('change', () => { renderer.overlays.relativisticWarp = chkWarp.checked; });
  chkTrueScale.addEventListener('change', () => { renderer.overlays.trueScale = chkTrueScale.checked; });

  // Live NASA/JPL J2000 Ephemeris date selector (defaults to today!)
  const formatTodayInput = (d: Date) => d.toISOString().slice(0, 10);
  ephemerisDate.value = formatTodayInput(new Date());
  ephemerisDate.addEventListener('change', () => {
    if (!ephemerisDate.value) return;
    cosmos.setSolarSystemDate(new Date(`${ephemerisDate.value}T00:00:00Z`));
    updateInspector();
  });
  btnToday.addEventListener('click', () => {
    const now = new Date();
    ephemerisDate.value = formatTodayInput(now);
    cosmos.setSolarSystemDate(now);
    updateInspector();
  });
  bloomSlider.addEventListener('input', () => {
    const v = parseFloat(bloomSlider.value);
    renderer.overlays.bloomStrength = v;
    bloomVal.textContent = v.toFixed(2);
  });

  // Procedural Web Audio Cosmic Soundscape toggle
  btnAudio.addEventListener('click', () => {
    const on = audio.toggle();
    btnAudio.textContent = on ? '🔊' : '🔇';
    btnAudio.setAttribute('aria-pressed', String(on));
  });

  // Cosmic Epoch Timeline (ΛCDM Friedmann scale factor + CMB crossfade)
  epochSlider.addEventListener('input', () => {
    const t = parseFloat(epochSlider.value);
    cosmos.cosmicEpochT = t;
    const ep = evaluateCosmicEpoch(t);
    cosmos.cosmologyScale = Math.max(0.28, ep.scaleFactor);
    cosmos.cmbOpacityOverride = ep.cmbOpacity;
    const ageStr = ep.ageGyr < 0.01 ? `${(ep.ageGyr * 1e6).toFixed(0)} kyr` : ep.ageGyr < 1 ? `${(ep.ageGyr * 1e3).toFixed(0)} Myr` : `${ep.ageGyr.toFixed(1)} Gyr`;
    epochLabel.textContent = `${ep.label} · ${ageStr} (z=${ep.redshiftZ.toFixed(2)})`;
  });

  // Screenshot capture PNG
  btnCapture.addEventListener('click', () => {
    renderer.syncAndRender(cosmos, selected);
    captureCanvasPNG(renderer.renderer.domElement, `cosmos-${Date.now()}.png`);
  });

  // Save / Load JSON custom universe state
  btnSave.addEventListener('click', () => {
    downloadJSON('cosmos-save.json', serializeCosmos(cosmos, flight.pos));
  });
  btnLoad.addEventListener('click', () => fileLoad.click());
  fileLoad.addEventListener('change', async () => {
    const f = fileLoad.files?.[0];
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text()) as SavedUniverseState;
      if (applySavedCosmos(cosmos, parsed)) {
        flight.pos = { ...parsed.camPos };
        flight.clearOrbitLock();
        syncPhysicsControlsToRegion();
      }
    } catch {
      statusReadout.textContent = 'Could not load invalid JSON save file.';
    }
    fileLoad.value = '';
  });

  // Cinematic Auto-Tour across major wonders of the cosmos
  let tourActive = false;
  let tourTimer: number | null = null;
  let tourIdx = 0;
  const tourStops: SelectableTarget[] = [
    { kind: 'body', regionId: 'solar_system', bodyId: 'earth' },
    { kind: 'body', regionId: 'solar_system', bodyId: 'saturn' },
    { kind: 'nebula', nebulaId: 'orion_m42' },
    { kind: 'nebula', nebulaId: 'eagle_m16' },
    { kind: 'exotic', exoticId: 'gw150914' },
    { kind: 'exotic', exoticId: 'at2018hyz' },
    { kind: 'region', regionId: 'sgr_a' },
    { kind: 'galaxy', galaxyId: 'milky_way_galaxy' },
    { kind: 'galaxy', galaxyId: 'andromeda_m31' },
    { kind: 'exotic', exoticId: 'ton_618' },
  ];
  const stopTour = () => {
    tourActive = false;
    btnTour.textContent = '▶ Cinematic Tour';
    if (tourTimer !== null) { window.clearInterval(tourTimer); tourTimer = null; }
  };
  btnTour.addEventListener('click', () => {
    if (tourActive) { stopTour(); return; }
    tourActive = true;
    btnTour.textContent = '⏸ Stop Tour';
    tourIdx = 0;
    handleSelect(tourStops[tourIdx], true);
    tourTimer = window.setInterval(() => {
      tourIdx = (tourIdx + 1) % tourStops.length;
      handleSelect(tourStops[tourIdx], true);
    }, 6200);
  });

  btnFly.addEventListener('click', () => {
    if (selected) flight.flyTo(cosmos, selected);
  });

  btnSupernova.addEventListener('click', () => {
    if (selected?.kind === 'body' && selected.regionId && selected.bodyId) {
      const reg = cosmos.getRegion(selected.regionId);
      const targetId = selected.bodyId;
      const b = reg?.world.bodies.find((x) => x.alive && x.id === targetId);
      if (reg && b) {
        collapseStarToRemnant(b, reg.world.simTime, reg.world.events);
        audio.triggerImpact();
        updateInspector();
      }
    }
  });

  btnDelete.addEventListener('click', () => {
    if (selected?.kind === 'body' && selected.regionId && selected.bodyId) {
      const reg = cosmos.getRegion(selected.regionId);
      const targetId = selected.bodyId;
      if (reg) {
        const b = reg.world.bodies.find((x) => x.id === targetId);
        if (b) b.alive = false;
        reg.world.bodies = reg.world.bodies.filter((x) => x.alive);
        reg.world.resetEnergyBaseline();
      }
      handleSelect(null, false);
    }
  });

  // Guide modal + closedby fallback
  btnGuide.addEventListener('click', () => guideDialog.showModal());
  if (!('closedBy' in HTMLDialogElement.prototype)) {
    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = guideDialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    guideDialog.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
    guideDialog.addEventListener('pointerup', (e) => { if (pressedOutside && isOutside(e)) guideDialog.close(); });
  }

  // Viewport click, double-click & slingshot spawning
  let downPtr = { x: 0, y: 0 };

  viewportEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    downPtr = { x: e.clientX, y: e.clientY };
    if (cursorMode === 'spawn') {
      const reg = cosmos.getActiveRegion();
      const hit = renderer.screenToRegionPlane(e.clientX, e.clientY, reg);
      if (hit) {
        slingshotStartRel = { x: hit.x, y: hit.y, z: hit.z };
        slingshotEndRel = { x: hit.x, y: hit.y, z: hit.z };
        renderer.updateSlingshotPreview(hit, hit);
      }
    }
  });

  viewportEl.addEventListener('pointermove', (e) => {
    if (cursorMode === 'spawn' && slingshotStartRel) {
      const reg = cosmos.getActiveRegion();
      const hit = renderer.screenToRegionPlane(e.clientX, e.clientY, reg);
      if (hit) {
        slingshotEndRel = { x: hit.x, y: hit.y, z: hit.z };
        const s = new THREE.Vector3(slingshotStartRel.x, slingshotStartRel.y, slingshotStartRel.z);
        renderer.updateSlingshotPreview(s, hit);
        const speedPreview = (Math.hypot(hit.x - slingshotStartRel.x, hit.z - slingshotStartRel.z) / reg.world.config.sceneScale) * 2.5;
        statusReadout.textContent = `Slingshot launch v ≈ ${formatVelocityFromSim(speedPreview, reg.world.config.units)}`;
      }
    }
  });

  viewportEl.addEventListener('pointerup', (e) => {
    if (e.button !== 0) return;
    if (cursorMode === 'spawn' && slingshotStartRel) {
      const reg = cosmos.getActiveRegion();
      const end = slingshotEndRel ?? slingshotStartRel;
      const world = reg.world;
      const scale = world.config.sceneScale;

      // Convert floating-origin scene coordinates back to local region simulation coordinates
      const localX = (slingshotStartRel.x + flight.pos.x - reg.origin.x) / scale;
      const localZ = (slingshotStartRel.z + flight.pos.z - reg.origin.z) / scale;
      const dx = (end.x - slingshotStartRel.x) / scale;
      const dz = (end.z - slingshotStartRel.z) / scale;

      const tpl = SPAWN_TEMPLATES[spawnTemplateSelect.value] ?? SPAWN_TEMPLATES.planet;
      const mult = Math.pow(10, parseFloat(spawnMassMult.value));
      const dragPx = Math.hypot(e.clientX - downPtr.x, e.clientY - downPtr.y);
      const useAutoOrbit = spawnAutoOrbit.checked && dragPx < 8;

      const G = getG(world.config.units);
      const dom = world.bodies.reduce<Body | null>(
        (best, cur) => (cur.alive && !cur.isTestParticle && (!best || cur.mass > best.mass) ? cur : best),
        null,
      );
      const charSpeed = dom ? Math.sqrt((G * dom.mass) / Math.max(Math.hypot(localX - dom.x, localZ - dom.z), 0.25)) : 2;
      const vScale = Math.max(0.25, charSpeed * 0.25);

      const newBody = world.spawnBody({
        name: `${tpl.name} #${spawnCounter++}`,
        kind: tpl.kind,
        massMsun: tpl.baseMassMsun * mult,
        x: localX,
        y: 0,
        z: localZ,
        vx: useAutoOrbit ? 0 : dx * vScale,
        vy: 0,
        vz: useAutoOrbit ? 0 : dz * vScale,
        autoCircularOrbit: useAutoOrbit,
        color: tpl.color,
      });

      slingshotStartRel = null;
      slingshotEndRel = null;
      renderer.updateSlingshotPreview(null, null);
      handleSelect({ kind: 'body', regionId: reg.id, bodyId: newBody.id }, false);
      return;
    }

    const moveDist = Math.hypot(e.clientX - downPtr.x, e.clientY - downPtr.y);
    if (moveDist < 5) {
      const picked = renderer.pickAt(e.clientX, e.clientY);
      if (picked) handleSelect(picked, false);
    }
  });

  viewportEl.addEventListener('dblclick', (e) => {
    const picked = renderer.pickAt(e.clientX, e.clientY);
    if (picked) handleSelect(picked, true);
  });

  window.addEventListener('keydown', (e) => {
    if (guideDialog.open || e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'Space') {
      e.preventDefault();
      btnPlay.click();
    } else if (e.key === 'l' || e.key === 'L') {
      chkLabels.checked = !chkLabels.checked;
      renderer.overlays.showLabels = chkLabels.checked;
    } else if (e.key === 'g' || e.key === 'G') {
      chkGrid.checked = !chkGrid.checked;
      renderer.overlays.showGravityGrid = chkGrid.checked;
    } else if (e.key === 'r' || e.key === 'R') {
      btnReset.click();
    }
  });

  window.addEventListener('resize', () => renderer.resize());

  function updateInspector(): void {
    if (!selected) {
      inspNameEl.textContent = 'No Target Selected';
      inspBadgeEl.textContent = 'Free space';
      inspDescEl.textContent = 'Click any world, star, black hole, or galaxy. Double-click to glide directly to it.';
      inspActionsEl.hidden = true;
      inspGridEl.innerHTML = '';
      return;
    }

    if (selected.kind === 'nebula' && selected.nebulaId) {
      const n = cosmos.nebulae.find((x) => x.id === selected!.nebulaId);
      if (!n) return;
      inspNameEl.textContent = n.name;
      inspBadgeEl.textContent = 'NEBULA';
      inspDescEl.textContent = n.subtitle;
      inspActionsEl.hidden = false;
      btnSupernova.hidden = true;
      btnDelete.hidden = true;
      const dist = Math.hypot(n.origin.x - flight.pos.x, n.origin.y - flight.pos.y, n.origin.z - flight.pos.z);
      const realCat = REAL_SKY_CATALOG[n.id];
      const realDistRow: [string, string] = realCat
        ? ['Real Distance', `${realCat.distLy.toLocaleString()} ly (${formatLightTravelTime(realCat.distLy)} light)`]
        : ['Distance', formatCosmicDist(dist)];
      inspGridEl.innerHTML = [
        realDistRow,
        ['Morphology', n.kind.replace('_', ' ')],
        ['Radius', formatCosmicDist(n.radius)],
        ['Central Object', n.hasPulsar ? 'Spinning Pulsar' : n.hasWhiteDwarf ? 'Hot White Dwarf' : 'OB Star Nursery'],
      ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
      return;
    }

    if (selected.kind === 'cluster' && selected.clusterId) {
      const c = cosmos.clusters.find((x) => x.id === selected!.clusterId);
      if (!c) return;
      inspNameEl.textContent = c.name;
      inspBadgeEl.textContent = `${c.kind.toUpperCase()} CLUSTER`;
      inspDescEl.textContent = c.subtitle;
      inspActionsEl.hidden = false;
      btnSupernova.hidden = true;
      btnDelete.hidden = true;
      const dist = Math.hypot(c.origin.x - flight.pos.x, c.origin.y - flight.pos.y, c.origin.z - flight.pos.z);
      inspGridEl.innerHTML = [
        ['Distance', formatCosmicDist(dist)],
        ['Type', c.kind],
        ['Radius', formatCosmicDist(c.radius)],
        ['Rendered Stars', c.starCount.toLocaleString()],
      ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
      return;
    }

    if (selected.kind === 'exotic' && selected.exoticId) {
      const ex = cosmos.exotics.find((x) => x.id === selected!.exoticId);
      if (!ex) return;
      inspNameEl.textContent = ex.name;
      inspBadgeEl.textContent = ex.kind.replace('_', ' ').toUpperCase();
      inspDescEl.textContent = ex.subtitle;
      inspActionsEl.hidden = false;
      btnSupernova.hidden = true;
      btnDelete.hidden = true;
      const dist = Math.hypot(ex.origin.x - flight.pos.x, ex.origin.y - flight.pos.y, ex.origin.z - flight.pos.z);
      inspGridEl.innerHTML = [
        ['Distance', formatCosmicDist(dist)],
        ['Class', ex.kind.replace('_', ' ')],
        ['Extent', formatCosmicDist(ex.radius)],
      ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
      return;
    }

    if (selected.kind === 'galaxy' && selected.galaxyId) {
      const g = cosmos.galaxies.find((x) => x.id === selected!.galaxyId);
      if (!g) return;
      inspNameEl.textContent = g.name;
      inspBadgeEl.textContent = g.kind.replace('_', ' ').toUpperCase();
      inspDescEl.textContent = g.subtitle;
      inspActionsEl.hidden = false;
      btnSupernova.hidden = true;
      btnDelete.hidden = true;
      const dist = Math.hypot(g.origin.x - flight.pos.x, g.origin.y - flight.pos.y, g.origin.z - flight.pos.z);
      const realCat = REAL_SKY_CATALOG[g.id];
      const distStr = realCat
        ? `${realCat.distLy >= 1e6 ? `${(realCat.distLy / 1e6).toFixed(2)} Mly` : `${realCat.distLy.toLocaleString()} ly`} (${formatLightTravelTime(realCat.distLy)} light)`
        : formatCosmicDist(dist);
      inspGridEl.innerHTML = [
        ['Real Distance', distStr],
        ['Type', g.kind.replace('_', ' ')],
        ['Spiral Arms', g.arms > 0 ? String(g.arms) : 'Elliptical'],
        ['Visual Stars', g.starCount.toLocaleString()],
      ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
      return;
    }

    if (selected.kind === 'region' && selected.regionId) {
      const r = cosmos.getRegion(selected.regionId);
      if (!r) return;
      inspNameEl.textContent = r.name;
      inspBadgeEl.textContent = 'STAR SYSTEM';
      inspDescEl.textContent = r.subtitle;
      inspActionsEl.hidden = false;
      btnSupernova.hidden = true;
      btnDelete.hidden = true;
      const dist = Math.hypot(r.origin.x - flight.pos.x, r.origin.y - flight.pos.y, r.origin.z - flight.pos.z);
      inspGridEl.innerHTML = [
        ['Distance', formatCosmicDist(dist)],
        ['Bodies', `${r.world.telemetry.bodyCount} (${r.world.telemetry.massiveCount} massive)`],
        ['Integrator', r.world.config.integrator],
        ['Energy Drift', r.world.telemetry.relativeEnergyDrift.toExponential(2)],
      ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
      return;
    }

    if (selected.kind === 'body' && selected.regionId && selected.bodyId) {
      const reg = cosmos.getRegion(selected.regionId);
      const body = reg?.world.bodies.find((b) => b.alive && b.id === selected!.bodyId);
      if (!reg || !body) return;

      inspNameEl.textContent = body.name;
      inspBadgeEl.textContent = body.spectralClass ?? body.kind.replace('_', ' ').toUpperCase();
      inspDescEl.textContent = body.description ?? `In ${reg.name}.`;
      inspActionsEl.hidden = false;
      btnSupernova.hidden = !(body.kind === 'star' || body.kind === 'red_giant');
      btnDelete.hidden = false;

      const rows: Array<[string, string]> = [];
      rows.push(['System', reg.name]);
      rows.push(['Mass', formatMassMsun(body.mass)]);
      rows.push(['Speed', formatVelocityFromSim(Math.hypot(body.vx, body.vy, body.vz), reg.world.config.units)]);

      const isBH = body.kind === 'black_hole' || body.kind === 'smbh';
      const rsMeters = schwarzschildRadiusMeters(body.mass);
      if (isBH) {
        const spinA = body.id === 'cyx1_bh' ? 0.95 : body.id === 'sgr_a' ? 0.90 : 0.72;
        rows.push(['Schwarzschild Rₛ', rsMeters >= 1e9 ? `${(rsMeters / 1.496e11).toFixed(4)} AU` : `${(rsMeters / 1000).toFixed(2)} km`]);
        rows.push(['Kerr Spin (a*)', `${spinA.toFixed(2)}`]);
        rows.push(['Prograde ISCO', `${kerrISCORadiusInRs(spinA).toFixed(3)} Rₛ`]);
        rows.push(['Photon Sphere', `${((1.5 * rsMeters) / 1000).toFixed(1)} km`]);
        rows.push(['Hawking Temp', `${formatSci(hawkingTemperatureK(body.mass), 2)} K`]);
        rows.push(['Eddington Lum', `${formatSci(eddingtonLuminosityLsun(body.mass), 2)} L☉`]);
      } else if (body.temperatureK !== undefined) {
        rows.push(['Surface Temp', `${Math.round(body.temperatureK).toLocaleString()} K`]);
        if (body.luminosityLsun !== undefined) rows.push(['Luminosity', `${formatSci(body.luminosityLsun, 3)} L☉`]);
        rows.push(['Schwarzschild Rₛ', `${formatSci(rsMeters, 2)} m`]);
      }

      const orb = computeOrbitalElements(body, reg.world.bodies, reg.world.config);
      if (orb) {
        rows.push(['Primary', orb.primaryName]);
        rows.push(['Distance (r)', formatLengthFromSim(orb.distance, reg.world.config.units)]);
        rows.push(['Semi-major (a)', orb.bound ? formatLengthFromSim(orb.semiMajorAxis, reg.world.config.units) : 'Hyperbolic']);
        rows.push(['Eccentricity (e)', orb.eccentricity.toFixed(4)]);
        rows.push(['Inclination (i)', `${orb.inclinationDeg.toFixed(2)}°`]);
        rows.push(['Period (P)', orb.bound ? `${formatSci(orb.periodSim, 3)} yr` : 'Unbound']);
        rows.push(['Escape Vel (vₑ)', formatVelocityFromSim(orb.escapeVelocitySim, reg.world.config.units)]);
        if (orb.bound && reg.world.config.units === 'au_yr_msun') {
          const primary = reg.world.bodies.find((b) => b.name === orb.primaryName);
          if (primary) {
            const dRad = analyticalPerihelionPrecessionRad(primary.mass, orb.semiMajorAxis, orb.eccentricity, 'au_yr_msun');
            const arcsecPerCentury = (dRad * (180 / Math.PI) * 3600) * (100 / Math.max(orb.periodSim, 1e-4));
            rows.push(['GR Precession', `${arcsecPerCentury >= 100 ? `${(arcsecPerCentury / 60).toFixed(2)}′/cent` : `${arcsecPerCentury.toFixed(2)}″/cent`}`]);
          }
        }
        const rotH = REAL_ROTATION_HOURS[body.id];
        if (rotH !== undefined) {
          rows.push(['Sidereal Day', rotH < 0 ? `${Math.abs(rotH / 24).toFixed(2)} d (retro)` : rotH > 48 ? `${(rotH / 24).toFixed(2)} d` : `${rotH.toFixed(2)} hr`]);
        }
      }

      inspGridEl.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');
    }
  }

  function updateSystemTelemetry(): void {
    const reg = cosmos.getActiveRegion();
    const t = reg.world.telemetry;
    const rows: Array<[string, string]> = [
      ['Nearest System', reg.name],
      ['Bodies (Massive)', `${t.bodyCount} (${t.massiveCount})`],
      ['Energy Drift ΔE/E₀', t.relativeEnergyDrift.toExponential(2)],
      ['Virial Ratio 2T/|U|', t.virialRatio.toFixed(4)],
      ['Angular Mom |L|', formatSci(t.angularMomentumMag, 3)],
    ];
    sysTelemetryEl.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('');

    const allEvents = reg.world.events;
    if (allEvents.length === 0) {
      eventLogEl.innerHTML = '<li class="event-empty">No events recorded yet.</li>';
    } else {
      eventLogEl.innerHTML = allEvents
        .slice(-8)
        .reverse()
        .map((ev) => {
          const cls = ev.type === 'supernova' ? 'ev-supernova' : ev.type === 'horizon_capture' || ev.type === 'tidal_disruption' ? 'ev-capture' : '';
          return `<li class="${cls}"><strong>[${formatSci(ev.time, 2)} yr]</strong> ${ev.message}</li>`;
        })
        .join('');
    }
  }

  populateAtlas();
  // Keep whisper-thin planet micro-labels ON initially so every Solar System world is immediately recognizable (press L to hide)
  renderer.overlays.showLabels = true;
  chkLabels.checked = true;
  syncPhysicsControlsToRegion();
  let lastActiveId = cosmos.activeRegionId;
  let lastFrame = performance.now();
  let frameCount = 0;
  let fpsFrames = 0;
  let fpsLast = performance.now();

  function animate(): void {
    requestAnimationFrame(animate);
    const now = performance.now();
    const dt = Math.min((now - lastFrame) / 1000, 0.05);
    lastFrame = now;

    // In Real-Time (Now) mode, update Solar System smoothly from live UTC wall clock WITHOUT wiping trails!
    if (realTimeNowMode) {
      const wallNow = new Date();
      const wallMs = wallNow.getTime();
      const solar = cosmos.getRegion('solar_system');
      if (solar) {
        solar.world.simTime = (wallMs - cosmos.epochDateMs) / (365.25 * 86400000);
        if (wallMs - lastRealtimeSyncMs >= 1000) {
          const sun = solar.world.bodies.find((b) => b.id === 'sun');
          const sunMass = sun?.mass ?? 1.0;
          if (sun) {
            for (const b of solar.world.bodies) {
              const el = JPL_J2000_PLANETS[b.id];
              if (!el || b.id === 'moon') continue;
              const sv = computePlanetStateJ2000(el, wallNow, sunMass);
              b.x = sun.x + sv.x; b.y = sun.y + sv.y; b.z = sun.z + sv.z;
              b.vx = sun.vx + sv.vx; b.vy = sun.vy + sv.vy; b.vz = sun.vz + sv.vz;
            }
          }
          simTimeEl.textContent = `LIVE ${wallNow.toISOString().slice(11, 19)} UTC`;
          lastRealtimeSyncMs = wallMs;
        }
      }
    }

    // Step ALL regions & galaxies simultaneously in one continuous universe!
    cosmos.step(dt);
    // Keep free-flight camera riding seamlessly alongside the drifting Solar System during Cosmic Drift
    if (cosmos.cosmicDriftEnabled) {
      flight.pos.x += cosmos.lastActiveDriftDelta.x;
      flight.pos.y += cosmos.lastActiveDriftDelta.y;
      flight.pos.z += cosmos.lastActiveDriftDelta.z;
    }
    flight.update(dt, cosmos);

    // Sync floating-origin renderer with double-precision flight camera
    renderer.camPos = flight.pos;
    renderer.camQuat.copy(flight.quat);
    renderer.currentWarpSpeed = flight.currentSpeed;
    renderer.syncAndRender(cosmos, selected);

    // Update procedural space soundscape based on proximity & warp speed
    const bhReg = cosmos.getRegion('sgr_a');
    const cygReg = cosmos.getRegion('cygnus_x1');
    const bhDist = Math.min(
      bhReg ? Math.hypot(flight.pos.x - bhReg.origin.x, flight.pos.y - bhReg.origin.y, flight.pos.z - bhReg.origin.z) : 1e9,
      cygReg ? Math.hypot(flight.pos.x - cygReg.origin.x, flight.pos.y - cygReg.origin.y, flight.pos.z - cygReg.origin.z) : 1e9,
    );
    const pReg = cosmos.getRegion('vela_pulsar');
    const pDist = pReg ? Math.hypot(flight.pos.x - pReg.origin.x, flight.pos.y - pReg.origin.y, flight.pos.z - pReg.origin.z) : 1e9;
    audio.update({
      warpSpeed: flight.currentSpeed,
      nearBlackHoleFactor: Math.max(0, Math.min(1, 1 - bhDist / 160)),
      nearPulsarFactor: Math.max(0, Math.min(1, 1 - pDist / 90)),
    });

    // Update current nearest cosmic location
    const { region, dist } = cosmos.findNearestRegion(flight.pos);
    if (region.id !== lastActiveId) {
      lastActiveId = region.id;
      syncPhysicsControlsToRegion();
    }

    frameCount++;
    fpsFrames++;
    if (now - fpsLast >= 500) {
      fpsReadoutEl.textContent = `${Math.round((fpsFrames * 1000) / (now - fpsLast))} FPS`;
      fpsFrames = 0;
      fpsLast = now;
    }

    if (frameCount % 6 === 0) {
      const distCore = Math.hypot(flight.pos.x, flight.pos.y, flight.pos.z + 2800);
      if (dist > 8500) {
        locationReadout.textContent = `INTERGALACTIC VOID · ${formatCosmicDist(distCore)} FROM MILKY WAY`;
      } else if (dist > region.systemRadius * 1.6) {
        locationReadout.textContent = `MILKY WAY · ${formatCosmicDist(dist)} TO ${region.name.toUpperCase()}`;
      } else {
        locationReadout.textContent = `${region.name.toUpperCase()} · ${formatCosmicDist(dist)}`;
      }

      simTimeEl.textContent = `t = ${formatSci(cosmos.regions[0].world.simTime, 3)} yr`;
      flightReadout.textContent =
        flight.currentSpeed > 1
          ? `WARP ${formatCosmicDist(flight.currentSpeed)}/s`
          : flight.getOrbitTarget()
            ? 'ORBIT LOCK'
            : 'FREE FLIGHT';

      if (!rightPanel.hidden) {
        updateInspector();
        updateSystemTelemetry();
        renderTelemetryChart(chartCanvas, chartTitleEl, region.world);
        const selTargetId = selected?.kind === 'body' ? selected.bodyId : undefined;
        const selBody =
          selTargetId && selected?.regionId
            ? cosmos.getRegion(selected.regionId)?.world.bodies.find((b) => b.id === selTargetId)
            : undefined;
        renderHRDiagram(hrCanvas, cosmos, selBody?.id);
        renderBlackbodyChart(bbCanvas, selBody?.temperatureK ?? 5772, selBody?.name ?? 'Sol (G2V)');
        renderTransitChart(transitCanvas, region);
      }
    }
  }

  animate();
}

main();
