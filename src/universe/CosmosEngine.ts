import { computeMoonRelativeStateAU, computePlanetStateJ2000, JPL_J2000_PLANETS } from '../engine/ephemeris.ts';
import { SimulationWorld } from '../engine/SimulationWorld.ts';
import { computeMainSequenceProps } from '../engine/stellarPhysics.ts';
import type { Body, ScalePresetId } from '../engine/types.ts';
import { ASTRO, SI, getG, schwarzschildRadiusSim } from '../engine/units.ts';
import { PRESETS } from '../presets/presets.ts';
import { getGalacticSkyBasisEcliptic, REAL_SKY_CATALOG, skyToCosmosXYZ } from './skyCoords.ts';

function realPos(id: string, fallback: Vec3D): Vec3D {
  const entry = REAL_SKY_CATALOG[id];
  return entry ? skyToCosmosXYZ(entry.ra, entry.dec, entry.distLy) : fallback;
}

export interface Vec3D {
  x: number;
  y: number;
  z: number;
}

export interface StarSystemRegion {
  id: string;
  name: string;
  category: 'star_system' | 'black_hole' | 'binary' | 'supernova' | 'pulsar';
  subtitle: string;
  origin: Vec3D;
  systemRadius: number;
  beaconColor: string;
  world: SimulationWorld;
  approachOffset: Vec3D;
  hasRelativisticJet?: boolean;
}

export interface NebulaStructure {
  id: string;
  name: string;
  kind: 'emission' | 'pillars' | 'supernova_remnant' | 'ring' | 'helix' | 'reflection' | 'triple_ring' | 'homunculus' | 'veil';
  subtitle: string;
  origin: Vec3D;
  radius: number;
  colors: [string, string, string];
  hasPulsar?: boolean;
  hasWhiteDwarf?: boolean;
  starCount: number;
}

export interface ClusterStructure {
  id: string;
  name: string;
  kind: 'open' | 'globular';
  subtitle: string;
  origin: Vec3D;
  radius: number;
  starCount: number;
  coreColor: string;
  outerColor: string;
}

export interface GalaxyStructure {
  id: string;
  name: string;
  subtitle: string;
  origin: Vec3D;
  radius: number;
  tiltX: number;
  tiltZ: number;
  arms: number;
  starCount: number;
  coreColor: string;
  armColor: string;
  knotColor: string;
  kind: 'spiral' | 'barred_spiral' | 'elliptical' | 'irregular' | 'whirlpool' | 'starburst' | 'antennae' | 'cartwheel' | 'hoag' | 'radio_galaxy' | 'jwst_highz';
  spinSpeed: number;
  phase: number;
  hasRelativisticJet?: boolean;
  oneSidedJet?: boolean;
}

function makeOrbiting(opts: {
  id: string;
  name: string;
  kind: Body['kind'];
  description: string;
  parent: Body;
  massMsun: number;
  a: number;
  e: number;
  incDeg: number;
  phase: number;
  physR: number;
  visR: number;
  color: string;
  hasRings?: boolean;
  ringColor?: string;
  ringInner?: number;
  ringOuter?: number;
  obliquity?: number;
}): Body {
  const G = getG('au_yr_msun');
  const mu = G * (opts.parent.mass + opts.massMsun);
  const rP = opts.a * (1 - opts.e);
  const vP = Math.sqrt((mu / opts.a) * ((1 + opts.e) / Math.max(1 - opts.e, 1e-4)));
  const cP = Math.cos(opts.phase);
  const sP = Math.sin(opts.phase);
  const inc = (opts.incDeg * Math.PI) / 180;
  const xO = rP * cP;
  const zO = -rP * sP;
  const vxO = -vP * sP;
  const vzO = -vP * cP;
  const isStar = opts.kind === 'star';
  const sp = isStar ? computeMainSequenceProps(opts.massMsun) : null;
  return {
    id: opts.id,
    name: opts.name,
    kind: opts.kind,
    description: opts.description,
    x: opts.parent.x + xO,
    y: opts.parent.y + zO * Math.sin(inc),
    z: opts.parent.z + zO * Math.cos(inc),
    vx: opts.parent.vx + vxO,
    vy: opts.parent.vy + vzO * Math.sin(inc),
    vz: opts.parent.vz + vzO * Math.cos(inc),
    ax: 0, ay: 0, az: 0,
    mass: opts.massMsun,
    initialMass: opts.massMsun,
    physicalRadius: opts.physR,
    visualRadius: opts.visR,
    color: opts.color,
    hasRings: opts.hasRings,
    ringColor: opts.ringColor,
    ringInner: opts.ringInner,
    ringOuter: opts.ringOuter,
    obliquity: opts.obliquity,
    temperatureK: sp?.temperatureK,
    luminosityLsun: sp?.luminosityLsun,
    spectralClass: sp?.spectralClass,
    evolutionStage: isStar ? 'main_sequence' : 'substellar',
    ageYr: 2e9,
    mainSeqLifetimeYr: sp?.mainSeqLifetimeYr,
    trail: [],
    primaryId: opts.parent.id,
    alive: true,
  };
}

function makeStarBody(id: string, name: string, mass: number, visR: number, desc: string): Body {
  const sp = computeMainSequenceProps(mass);
  return {
    id, name, kind: 'star', description: desc,
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0,
    mass, initialMass: mass,
    physicalRadius: sp.radiusRsun * ASTRO.R_SUN_AU,
    visualRadius: visR,
    color: sp.color,
    temperatureK: sp.temperatureK,
    luminosityLsun: sp.luminosityLsun,
    spectralClass: sp.spectralClass,
    evolutionStage: 'main_sequence',
    ageYr: 1e9,
    mainSeqLifetimeYr: sp.mainSeqLifetimeYr,
    trail: [],
    alive: true,
  };
}

/**
 * Single unified, continuous 3D Known Universe holding:
 *  - Star systems & Exoplanets (Solar System, Alpha Centauri, Sirius, TRAPPIST-1, Kepler-16, 55 Cancri, Betelgeuse)
 *  - Compact Relativistic Objects (Sagittarius A*, Cygnus X-1, Vela Pulsar, M87* Jet)
 *  - True 3D Volumetric Nebulae (Orion M42, Pillars of Creation M16, Crab M1, Ring M57, Helix, Carina)
 *  - 3D Star Clusters (Pleiades M45, Omega Centauri Globular Cluster)
 *  - Local Group & Deep Galaxies (Milky Way, LMC, SMC, Andromeda M31, M32, Triangulum M33, Whirlpool M51, Sombrero M104, Virgo A M87, NGC 1300)
 *  - Observable Cosmic Web Filaments spanning intergalactic space
 */
export interface ExoticStructure {
  id: string;
  name: string;
  kind:
  | 'quasar'
  | 'gw_merger'
  | 'kilonova'
  | 'tde'
  | 'proto_disk'
  | 'dark_nebula'
  | 'einstein_cluster'
  | 'rogue_planet'
  | 'brown_dwarf'
  | 'fermi_bubbles'
  | 'sgr_dwarf'
  | 'wr_pinwheel'
  | 'magnetar'
  | 'double_pulsar'
  | 'frb'
  | 'microquasar'
  | 'debris_disk'
  | 'bootes_void'
  | 'einstein_cross'
  | 'hh_jet'
  | 'bok_globule'
  | 'galaxy_group'
  | 'shapley'
  | 'radcliffe_wave';
  subtitle: string;
  origin: Vec3D;
  radius: number;
  color: string;
  oneSidedJet?: boolean;
}

export class CosmosEngine {
  public regions: StarSystemRegion[] = [];
  public nebulae: NebulaStructure[] = [];
  public clusters: ClusterStructure[] = [];
  public galaxies: GalaxyStructure[] = [];
  public exotics: ExoticStructure[] = [];
  public activeRegionId = 'solar_system';
  public globalPaused = false;
  public globalTimeDir: 1 | -1 = 1;
  public globalSpeedMult = 1.0;
  /** Reference epoch UTC date for exact real-time lunar phase & Earth GMST */
  public epochDateMs = Date.now();
  /** Cosmic Epoch slider [0..1] (0.5 = Present Day 13.8 Gyr) */
  public cosmicEpochT = 0.5;
  public cosmologyScale = 1.0;
  public cmbOpacityOverride = 0.0;

  /** Optional visual preview: Solar System helical Galactic motion, star proper motion & galaxy drift */
  public cosmicDriftEnabled = false;
  public driftPhase = 0;
  public lastActiveDriftDelta: Vec3D = { x: 0, y: 0, z: 0 };
  private baseOrigins = new Map<string, Vec3D>();
  private galBasis = getGalacticSkyBasisEcliptic();

  constructor() {
    this.buildUnifiedCosmos();
  }

  private buildFromPreset(opts: {
    id: string;
    name: string;
    category: StarSystemRegion['category'];
    subtitle: string;
    presetId: ScalePresetId;
    origin: Vec3D;
    systemRadius: number;
    beaconColor: string;
    approachOffset: Vec3D;
  }): StarSystemRegion {
    const def = PRESETS.find((p) => p.id === opts.presetId)!;
    const { bodies, config } = def.build();
    const world = new SimulationWorld();
    world.loadBodies(bodies, { ...config, paused: false, timeDirection: 1 }, opts.presetId);
    (world as SimulationWorld & { baseDt: number }).baseDt = world.config.dt;
    return { ...opts, world };
  }

  private buildAlphaCentauri(): StarSystemRegion {
    const alphaA = makeStarBody('ac_a', 'Alpha Centauri A', 1.1, 0.56, 'Sun-like G2V star in our nearest neighboring star system (4.37 ly).');
    const alphaB = makeOrbiting({
      id: 'ac_b', name: 'Alpha Centauri B', kind: 'star', parent: alphaA,
      description: 'K1V orange companion orbiting A every 79.9 years.',
      massMsun: 0.907, a: 2.8, e: 0.48, incDeg: 18, phase: 0.6,
      physR: 0.86 * ASTRO.R_SUN_AU, visR: 0.46, color: '#ffbe7b',
    });
    const proxima = makeOrbiting({
      id: 'prox_c', name: 'Proxima Centauri', kind: 'star', parent: alphaA,
      description: 'Closest known star to the Sun (4.24 ly); active M5.5Ve red flare star.',
      massMsun: 0.122, a: 8.4, e: 0.22, incDeg: -24, phase: 3.1,
      physR: 0.15 * ASTRO.R_SUN_AU, visR: 0.28, color: '#ff6e48',
    });
    const proxB = makeOrbiting({
      id: 'prox_b', name: 'Proxima Centauri b', kind: 'planet', parent: proxima,
      description: 'Earth-mass rocky exoplanet inside Proxima’s habitable zone.',
      massMsun: 1.07 * ASTRO.M_EARTH_MSUN, a: 0.42, e: 0.04, incDeg: 5, phase: 1.2,
      physR: ASTRO.R_EARTH_AU, visR: 0.13, color: '#38bdf8',
    });
    const world = new SimulationWorld();
    world.loadBodies([alphaA, alphaB, proxima, proxB], {
      units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 4, sceneScale: 3.1, softening: 1e-4, collisionMode: 'disrupt',
    }, 'binary_stars');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'alpha_centauri', name: 'Alpha Centauri', category: 'binary',
      subtitle: 'Triple Star System · A + B + Proxima b (4.37 ly; Proxima visually scaled closer from ~8,700 AU)',
      origin: { x: 420, y: 120, z: 360 },
      systemRadius: 68, beaconColor: '#ffdfa8',
      world, approachOffset: { x: -16, y: 10, z: 30 },
    };
  }

  private buildSirius(): StarSystemRegion {
    const siriusA = makeStarBody('sir_a', 'Sirius A', 2.06, 0.72, 'Brightest star in Earth’s night sky (A1V blue-white, 8.6 ly).');
    siriusA.color = '#d9ecff';
    const siriusB: Body = {
      id: 'sir_b', name: 'Sirius B (White Dwarf)', kind: 'white_dwarf',
      description: 'Earth-sized ultra-dense stellar remnant (1.018 M☉, real binary a = 19.8 AU, e = 0.59, P = 50.13 yr).',
      x: 19.8 * (1 - 0.59), y: 0, z: 0,
      vx: 0, vy: 0, vz: -Math.sqrt((getG('au_yr_msun') * (2.06 + 1.018) / 19.8) * ((1 + 0.59) / (1 - 0.59))),
      ax: 0, ay: 0, az: 0,
      mass: 1.018, initialMass: 5.0, physicalRadius: 0.008 * ASTRO.R_SUN_AU, visualRadius: 0.22,
      color: '#bfe8ff', temperatureK: 25200, luminosityLsun: 0.056, spectralClass: 'DA2 (White Dwarf)',
      evolutionStage: 'white_dwarf', ageYr: 2.3e8, trail: [], primaryId: 'sir_a', alive: true,
    };
    const world = new SimulationWorld();
    world.loadBodies([siriusA, siriusB], {
      units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.008, substeps: 4, sceneScale: 1.4, softening: 1e-4, collisionMode: 'disrupt',
    }, 'binary_stars');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.008;
    return {
      id: 'sirius', name: 'Sirius A & B', category: 'binary',
      subtitle: 'A1V + White Dwarf · Real a = 19.8 AU, e = 0.59, P = 50.1 yr (8.6 ly)',
      origin: { x: -580, y: -160, z: 420 },
      systemRadius: 58, beaconColor: '#b9dcff',
      world, approachOffset: { x: 14, y: 8, z: 26 },
    };
  }

  private buildCygnusX1(): StarSystemRegion {
    const bhMass = 21.2;
    const bh: Body = {
      id: 'cyx1_bh', name: 'Cygnus X-1', kind: 'black_hole',
      description: 'First widely confirmed black hole (21.2 M☉) siphoning plasma from supergiant HDE 226868.',
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0,
      mass: bhMass, initialMass: bhMass,
      physicalRadius: schwarzschildRadiusSim(bhMass, 'au_yr_msun'),
      visualRadius: 0.92, color: '#050508', spectralClass: 'BH (X-ray Binary)',
      evolutionStage: 'black_hole', ageYr: 5e6, trail: [], accretionFlare: 0.9, alive: true,
    };
    const donor = makeOrbiting({
      id: 'hde_226868', name: 'HDE 226868 (O9.7Iab)', kind: 'star', parent: bh,
      description: 'Blue supergiant (40.6 M☉) feeding stellar wind directly into Cygnus X-1’s accretion disk.',
      massMsun: 40.6, a: 10.5, e: 0.02, incDeg: 14, phase: 1.4,
      physR: 20 * ASTRO.R_SUN_AU, visR: 1.15, color: '#8cc5ff',
    });
    // O-type supergiant is ~5 Myr old (NOT 2 Gyr from makeOrbiting default, which would collapse it into a 2nd BH!)
    donor.ageYr = 3.5e6;
    // Center the binary pair at exact barycenter (zero net drift away from region origin!)
    const totalM = bh.mass + donor.mass;
    const cx = (bh.mass * bh.x + donor.mass * donor.x) / totalM;
    const cy = (bh.mass * bh.y + donor.mass * donor.y) / totalM;
    const cz = (bh.mass * bh.z + donor.mass * donor.z) / totalM;
    const cvx = (bh.mass * bh.vx + donor.mass * donor.vx) / totalM;
    const cvy = (bh.mass * bh.vy + donor.mass * donor.vy) / totalM;
    const cvz = (bh.mass * bh.vz + donor.mass * donor.vz) / totalM;
    bh.x -= cx; bh.y -= cy; bh.z -= cz; bh.vx -= cvx; bh.vy -= cvy; bh.vz -= cvz;
    donor.x -= cx; donor.y -= cy; donor.z -= cz; donor.vx -= cvx; donor.vy -= cvy; donor.vz -= cvz;
    const world = new SimulationWorld();
    world.loadBodies([bh, donor], {
      units: 'au_yr_msun', integrator: 'yoshida4', relativistic1PN: true, dt: 0.001, substeps: 4, sceneScale: 1.4, softening: 0.05, collisionMode: 'none', stellarEvolutionEnabled: false,
    }, 'black_hole_lab');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.001;
    return {
      id: 'cygnus_x1', name: 'Cygnus X-1', category: 'black_hole',
      subtitle: '21.2 M☉ Feeding Black Hole + 40.6 M☉ Supergiant (orbit visually widened from real 0.2 AU)',
      origin: { x: -1150, y: 460, z: -980 },
      systemRadius: 90, beaconColor: '#7ec8ff',
      world, approachOffset: { x: 8, y: 3.5, z: 22 },
      hasRelativisticJet: true,
    };
  }

  private buildCancri55(): StarSystemRegion {
    const star = makeStarBody('c55_a', '55 Cancri A (Copernicus)', 0.905, 0.58, 'G8V host of 5 known exoplanets including molten lava super-Earth Janssen.');
    // All 5 real planets (scaled semi-major spacing for clarity while preserving order & eccentricities)
    const ePlanet = makeOrbiting({
      id: 'c55_e', name: '55 Cancri e (Janssen)', kind: 'planet', parent: star,
      description: 'Ultra-short-period molten super-Earth (~8.6 M⊕, real 0.0154 AU / 17.7 hr period).',
      massMsun: 8.6 * ASTRO.M_EARTH_MSUN, a: 0.95, e: 0.02, incDeg: 6, phase: 0.5,
      physR: 1.88 * ASTRO.R_EARTH_AU, visR: 0.22, color: '#ff5d2e',
    });
    const bPlanet = makeOrbiting({
      id: 'c55_b', name: '55 Cancri b (Galileo)', kind: 'gas_giant', parent: star,
      description: 'Hot Jupiter (real 0.115 AU, 14.65 d period).',
      massMsun: 0.83 * ASTRO.M_JUPITER_MSUN, a: 1.85, e: 0.01, incDeg: -3, phase: 2.4,
      physR: 11 * ASTRO.R_EARTH_AU, visR: 0.34, color: '#eab308',
    });
    const cPlanet = makeOrbiting({
      id: 'c55_c', name: '55 Cancri c (Brahe)', kind: 'gas_giant', parent: star,
      description: 'Saturn-mass warm giant (real 0.241 AU, 44.4 d period).',
      massMsun: 0.17 * ASTRO.M_JUPITER_MSUN, a: 2.85, e: 0.05, incDeg: 2, phase: 1.2,
      physR: 8 * ASTRO.R_EARTH_AU, visR: 0.28, color: '#d97706',
    });
    const fPlanet = makeOrbiting({
      id: 'c55_f', name: '55 Cancri f (Harriot)', kind: 'gas_giant', parent: star,
      description: 'Habitable-zone giant (real 0.781 AU, 262 d period).',
      massMsun: 0.14 * ASTRO.M_JUPITER_MSUN, a: 4.15, e: 0.12, incDeg: 9, phase: 4.2,
      physR: 7 * ASTRO.R_EARTH_AU, visR: 0.29, color: '#60a5fa', hasRings: true, ringColor: '#bae6fd',
    });
    const dPlanet = makeOrbiting({
      id: 'c55_d', name: '55 Cancri d (Lipperhey)', kind: 'gas_giant', parent: star,
      description: 'Outer cold super-Jupiter (3.9 M_J, real 5.957 AU, 14.3 yr period).',
      massMsun: 3.88 * ASTRO.M_JUPITER_MSUN, a: 6.45, e: 0.02, incDeg: 4, phase: 5.5,
      physR: 11.2 * ASTRO.R_EARTH_AU, visR: 0.44, color: '#cbd5e1',
    });
    const world = new SimulationWorld();
    world.loadBodies([star, ePlanet, bPlanet, cPlanet, fPlanet, dPlanet], {
      units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 4, sceneScale: 3.0, softening: 1e-4, collisionMode: 'disrupt',
    }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'cancri_55', name: '55 Cancri (All 5 Planets)', category: 'star_system',
      subtitle: 'G8V Host · Janssen (e), Galileo (b), Brahe (c), Harriot (f) & Lipperhey (d) (spacing scaled)',
      origin: { x: 860, y: -380, z: -680 },
      systemRadius: 65, beaconColor: '#ff9060',
      world, approachOffset: { x: -12, y: 7, z: 24 },
    };
  }

  private buildVelaPulsar(): StarSystemRegion {
    const pulsar: Body = {
      id: 'vela_ns', name: 'Vela Pulsar (PSR B0833-45)', kind: 'neutron_star',
      description: 'Rapidly rotating magnetized neutron star (11.2 spins/sec) formed in a supernova ~11,000 years ago.',
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0,
      mass: 1.44, initialMass: 15, physicalRadius: 12e3 / SI.AU_M, visualRadius: 0.24,
      color: '#7ae6ff', temperatureK: 680000, luminosityLsun: 0.25, spectralClass: 'NS (Magnetar/Pulsar)',
      evolutionStage: 'neutron_star', ageYr: 11000, trail: [], alive: true,
    };
    const world = new SimulationWorld();
    world.loadBodies([pulsar], {
      units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 2, sceneScale: 4.0, softening: 1e-4, collisionMode: 'none',
    }, 'sandbox');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'vela_pulsar', name: 'Vela Pulsar', category: 'pulsar',
      subtitle: 'Real 11.2 Hz Spinning Neutron Star (visual spin slowed to avoid strobing)',
      origin: { x: -940, y: -420, z: -1350 },
      systemRadius: 65, beaconColor: '#7ae6ff',
      world, approachOffset: { x: 8, y: 4, z: 16 },
      hasRelativisticJet: true,
    };
  }

  private buildPsrB1257(): StarSystemRegion {
    const ns: Body = {
      id: 'psr1257_ns', name: 'PSR B1257+12 (Lich)', kind: 'neutron_star',
      description: 'Millisecond pulsar (161 Hz) hosting the FIRST exoplanets ever discovered (1992).',
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0,
      mass: 1.4, initialMass: 14, physicalRadius: 11e3 / SI.AU_M, visualRadius: 0.24,
      color: '#a5f3fc', temperatureK: 850000, luminosityLsun: 0.18, spectralClass: 'PSR (6.2 ms)',
      evolutionStage: 'neutron_star', ageYr: 1e9, trail: [], alive: true,
    };
    const draugr = makeOrbiting({ id: 'p_draugr', name: 'Draugr (b)', kind: 'planet', parent: ns, description: 'Moon-sized world (0.02 M⊕, 0.19 AU, 25.3 d).', massMsun: 0.02 * ASTRO.M_EARTH_MSUN, a: 1.15, e: 0.0, incDeg: 3, phase: 0.4, physR: 0.3 * ASTRO.R_EARTH_AU, visR: 0.12, color: '#94a3b8' });
    const polter = makeOrbiting({ id: 'p_polter', name: 'Poltergeist (c)', kind: 'planet', parent: ns, description: 'Super-Earth (4.3 M⊕, 0.36 AU, 66.5 d).', massMsun: 4.3 * ASTRO.M_EARTH_MSUN, a: 2.2, e: 0.018, incDeg: 5, phase: 2.3, physR: 1.5 * ASTRO.R_EARTH_AU, visR: 0.20, color: '#60a5fa' });
    const phobe = makeOrbiting({ id: 'p_phobe', name: 'Phobetor (d)', kind: 'planet', parent: ns, description: 'Super-Earth (3.9 M⊕, 0.46 AU, 98.2 d).', massMsun: 3.9 * ASTRO.M_EARTH_MSUN, a: 2.85, e: 0.025, incDeg: 4, phase: 4.8, physR: 1.45 * ASTRO.R_EARTH_AU, visR: 0.19, color: '#818cf8' });
    const world = new SimulationWorld();
    world.loadBodies([ns, draugr, polter, phobe], { units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 4, sceneScale: 3.8, softening: 1e-4, collisionMode: 'disrupt' }, 'sandbox');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'psr_b1257', name: 'PSR B1257+12 (Pulsar Planets)', category: 'pulsar',
      subtitle: '1992 Discovery · First Confirmed Exoplanets Orbiting a Millisecond Pulsar (2,300 ly)',
      origin: { x: 0, y: 0, z: 0 }, systemRadius: 48, beaconColor: '#a5f3fc',
      world, approachOffset: { x: -10, y: 6, z: 22 }, hasRelativisticJet: true,
    };
  }

  private buildK218(): StarSystemRegion {
    const star = makeStarBody('k218_star', 'K2-18 (M2.5V)', 0.495, 0.46, 'Red dwarf hosting Hycean sub-Neptune candidate K2-18b (JWST CH₄ & CO₂ detection, 124 ly).');
    star.color = '#ff8a5c';
    const b = makeOrbiting({
      id: 'k218_b', name: 'K2-18b (Hycean Sub-Neptune)', kind: 'planet', parent: star,
      description: 'Sub-Neptune (8.6 M⊕, 2.6 R⊕) inside the habitable zone with H₂-rich atmosphere.',
      massMsun: 8.63 * ASTRO.M_EARTH_MSUN, a: 1.9, e: 0.09, incDeg: 1.5, phase: 1.6,
      physR: 2.61 * ASTRO.R_EARTH_AU, visR: 0.28, color: '#38bdf8',
    });
    const c = makeOrbiting({
      id: 'k218_c', name: 'K2-18c (Inner Sub-Neptune)', kind: 'planet', parent: star,
      description: 'Hot inner mini-Neptune (5.6 M⊕, 9.0 d orbit).',
      massMsun: 5.62 * ASTRO.M_EARTH_MSUN, a: 0.9, e: 0.05, incDeg: 1.2, phase: 4.1,
      physR: 2.36 * ASTRO.R_EARTH_AU, visR: 0.24, color: '#fb923c',
    });
    const world = new SimulationWorld();
    world.loadBodies([star, c, b], { units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 4, sceneScale: 3.8, softening: 1e-4, collisionMode: 'disrupt' }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'k2_18', name: 'K2-18 (Hycean Sub-Neptune)', category: 'star_system',
      subtitle: 'JWST Target · M2.5V Dwarf + Mini-Neptune K2-18b (CH₄/CO₂ Atmosphere, 124 ly)',
      origin: { x: 0, y: 0, z: 0 }, systemRadius: 42, beaconColor: '#38bdf8',
      world, approachOffset: { x: -8, y: 5, z: 18 },
    };
  }

  private buildKepler90(): StarSystemRegion {
    const star = makeStarBody('k90_star', 'Kepler-90 (G0V)', 1.2, 0.56, 'Sun-like star hosting 8 known planets — the most compact 8-planet system known (2,840 ly).');
    const specs: Array<[string, string, Body['kind'], number, number, number, number, string]> = [
      ['k90_b', 'Kepler-90b', 'planet', 2.0, 0.85, 0.01, 0.14, '#b5a898'],
      ['k90_c', 'Kepler-90c', 'planet', 2.2, 1.18, 0.02, 0.15, '#c2a68c'],
      ['k90_i', 'Kepler-90i', 'planet', 2.5, 1.56, 0.03, 0.16, '#fb923c'],
      ['k90_d', 'Kepler-90d', 'planet', 6.5, 2.22, 0.01, 0.21, '#60a5fa'],
      ['k90_e', 'Kepler-90e', 'planet', 6.0, 2.86, 0.02, 0.20, '#38bdf8'],
      ['k90_f', 'Kepler-90f', 'planet', 7.2, 3.55, 0.01, 0.22, '#93c5fd'],
      ['k90_g', 'Kepler-90g', 'gas_giant', 15.0, 4.45, 0.04, 0.34, '#e5b887'],
      ['k90_h', 'Kepler-90h', 'gas_giant', 203.0, 5.55, 0.02, 0.42, '#f5d08a'],
    ];
    const planets = specs.map(([id, name, kind, mE, a, e, visR, color], idx) =>
      makeOrbiting({
        id, name, kind, parent: star,
        description: `Kepler-90 resonant system planet #${idx + 1} (scaled spacing within ~1.01 AU).`,
        massMsun: mE * ASTRO.M_EARTH_MSUN, a, e, incDeg: (idx % 3 - 1) * 1.1, phase: idx * 0.85,
        physR: ASTRO.R_EARTH_AU, visR, color,
      }),
    );
    const world = new SimulationWorld();
    world.loadBodies([star, ...planets], { units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 4, sceneScale: 3.1, softening: 1e-4, collisionMode: 'disrupt' }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'kepler_90', name: 'Kepler-90 (8-Planet System)', category: 'star_system',
      subtitle: 'G0V Host · 8 Planets Packed Inside 1 AU (spacing visually scaled, 2,840 ly)',
      origin: { x: 0, y: 0, z: 0 }, systemRadius: 56, beaconColor: '#ffe4b5',
      world, approachOffset: { x: -12, y: 8, z: 26 },
    };
  }

  private buildTOI178(): StarSystemRegion {
    const star = makeStarBody('t178_star', 'TOI-178 (K-dwarf)', 0.65, 0.48, 'K-dwarf with 5 outer planets locked in a real 18:9:6:4:3 Laplace resonant chain (205 ly).');
    star.color = '#ffbe7b';
    const aRef = 1.0;
    const pRef = 1.9145;
    const specs: Array<[string, string, number, number, string]> = [
      ['t178_b', 'TOI-178b', 1.5, 1.9145, '#b8a99a'],
      ['t178_c', 'TOI-178c', 4.8, 3.2385, '#94a3b8'],
      ['t178_d', 'TOI-178d', 3.0, 6.5577, '#60a5fa'],
      ['t178_e', 'TOI-178e', 3.9, 9.9619, '#38bdf8'],
      ['t178_f', 'TOI-178f', 7.7, 15.2319, '#a78bfa'],
      ['t178_g', 'TOI-178g', 3.9, 20.7095, '#93c5fd'],
    ];
    const planets = specs.map(([id, name, mE, pDays, color], i) =>
      makeOrbiting({
        id, name, kind: 'planet', parent: star,
        description: `TOI-178 resonant planet (period ${pDays.toFixed(2)} d; part of 18:9:6:4:3 chain).`,
        massMsun: mE * ASTRO.M_EARTH_MSUN,
        a: aRef * Math.pow(pDays / pRef, 2 / 3),
        e: 0.0, incDeg: (i % 2 === 0 ? 0.4 : -0.4), phase: i * 1.05,
        physR: ASTRO.R_EARTH_AU, visR: 0.14 + Math.min(0.14, mE * 0.015), color,
      }),
    );
    const world = new SimulationWorld();
    world.loadBodies([star, ...planets], { units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 4, sceneScale: 3.6, softening: 1e-4, collisionMode: 'disrupt' }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'toi_178', name: 'TOI-178 (18:9:6:4:3 Chain)', category: 'star_system',
      subtitle: 'K-Dwarf · 6 Planets in Exact Laplace Period Ratios (205 ly)',
      origin: { x: 0, y: 0, z: 0 }, systemRadius: 48, beaconColor: '#ffbe7b',
      world, approachOffset: { x: -10, y: 7, z: 22 },
    };
  }

  private buildJ1407(): StarSystemRegion {
    const star = makeStarBody('j1407_star', 'V1400 Centauri (J1407)', 0.90, 0.56, 'Young K5 star orbited by the super-ringed substellar giant J1407b (434 ly).');
    star.color = '#ffc987';
    const giant = makeOrbiting({
      id: 'j1407_b', name: 'J1407b (Super-Rings)', kind: 'gas_giant', parent: star,
      description: 'Giant ring system ~200× wider than Saturn’s with dozens of exomoon-carved gaps.',
      massMsun: 13.0 * ASTRO.M_JUPITER_MSUN, a: 4.5, e: 0.15, incDeg: 5, phase: 0.9,
      physR: 15 * ASTRO.R_EARTH_AU, visR: 0.36, color: '#d4a373',
      hasRings: true, ringColor: '#e6d5b8', ringInner: 1.75, ringOuter: 8.2, obliquity: 0.28,
    });
    const world = new SimulationWorld();
    world.loadBodies([star, giant], { units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 4, sceneScale: 3.4, softening: 1e-4, collisionMode: 'disrupt' }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'j1407', name: 'J1407b (Super-Ring World)', category: 'star_system',
      subtitle: 'Young K5 Star · 200× Saturn-Scale Ring System (visual ratio scaled, 434 ly)',
      origin: { x: 0, y: 0, z: 0 }, systemRadius: 48, beaconColor: '#e6d5b8',
      world, approachOffset: { x: -10, y: 6, z: 22 },
    };
  }

  private buildPDS70(): StarSystemRegion {
    const star = makeStarBody('pds70_star', 'PDS 70 (T Tauri)', 0.76, 0.56, 'Young 5.4 Myr star with two actively accreting protoplanets inside a wide dust cavity (370 ly).');
    star.color = '#ffaa66';
    const b = makeOrbiting({
      id: 'pds70_b', name: 'PDS 70b (Protoplanet)', kind: 'gas_giant', parent: star,
      description: 'Accreting giant planet (~3 M_J, 22 AU real) carving the protoplanetary gap.',
      massMsun: 3.0 * ASTRO.M_JUPITER_MSUN, a: 2.8, e: 0.17, incDeg: 2, phase: 0.8,
      physR: 16 * ASTRO.R_EARTH_AU, visR: 0.30, color: '#fb923c',
      hasRings: true, ringColor: '#fdba74', ringInner: 1.5, ringOuter: 2.9, obliquity: 0.12,
    });
    const c = makeOrbiting({
      id: 'pds70_c', name: 'PDS 70c (Protoplanet + Disk)', kind: 'gas_giant', parent: star,
      description: 'Second accreting protoplanet (~2 M_J, 34 AU real) hosting a confirmed circumplanetary disk.',
      massMsun: 2.0 * ASTRO.M_JUPITER_MSUN, a: 4.3, e: 0.05, incDeg: 3, phase: 3.4,
      physR: 14 * ASTRO.R_EARTH_AU, visR: 0.28, color: '#f59e0b',
      hasRings: true, ringColor: '#fde68a', ringInner: 1.6, ringOuter: 3.2, obliquity: 0.18,
    });
    const world = new SimulationWorld();
    world.loadBodies([star, b, c], { units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 4, sceneScale: 3.4, softening: 1e-4, collisionMode: 'disrupt' }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'pds_70', name: 'PDS 70 (Forming Planets)', category: 'star_system',
      subtitle: '5.4 Myr T Tauri Star · Accreting Protoplanets b & c with Circumplanetary Disks (370 ly)',
      origin: { x: 0, y: 0, z: 0 }, systemRadius: 48, beaconColor: '#fdba74',
      world, approachOffset: { x: -10, y: 7, z: 22 },
    };
  }

  private buildBetaPictoris(): StarSystemRegion {
    const star = makeStarBody('bpic_star', 'Beta Pictoris (A6V)', 1.75, 0.62, 'Young bright A6V star surrounded by an iconic edge-on dusty debris disk (63.4 ly).');
    star.color = '#e0eeff';
    const b = makeOrbiting({
      id: 'bpic_b', name: 'Beta Pictoris b', kind: 'gas_giant', parent: star,
      description: 'Directly imaged young super-Jupiter (~11 M_J, 9.9 AU, 23.6 yr orbit).',
      massMsun: 11.0 * ASTRO.M_JUPITER_MSUN, a: 4.0, e: 0.1, incDeg: 1.5, phase: 2.1,
      physR: 16 * ASTRO.R_EARTH_AU, visR: 0.34, color: '#93c5fd',
    });
    const world = new SimulationWorld();
    world.loadBodies([star, b], { units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 4, sceneScale: 3.4, softening: 1e-4, collisionMode: 'disrupt' }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'beta_pictoris', name: 'Beta Pictoris (Debris Disk)', category: 'star_system',
      subtitle: 'A6V Star · Edge-On Debris Disk & Directly Imaged Giant b (63.4 ly)',
      origin: { x: 0, y: 0, z: 0 }, systemRadius: 50, beaconColor: '#cbd5e1',
      world, approachOffset: { x: -10, y: 4, z: 24 },
    };
  }

  private buildKepler1520(): StarSystemRegion {
    const world = new SimulationWorld();
    const star = makeStarBody('k1520_s', 'Kepler-1520 (K-Dwarf)', 0.76, 0.9, 'K-dwarf host of disintegrating ultra-short-period rocky world Kepler-1520b (2,100 ly).');
    star.color = '#ffbb77';
    const b = makeOrbiting({
      id: 'k1520_b', name: 'Kepler-1520b (Disintegrating)', kind: 'planet',
      description: 'Ultra-short-period (15.7 hr) rocky world evaporating into a dusty comet-like tail.',
      parent: star, massMsun: 3e-6, a: 0.013 * 40, e: 0.0, incDeg: 2.0, phase: 0.9,
      physR: 0.002, visR: 0.30, color: '#ff8a4c',
    });
    world.loadBodies([star, b], { units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.0005, substeps: 4, sceneScale: 8.5, softening: 1e-4, collisionMode: 'disrupt' }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.0005;
    return {
      id: 'kepler_1520', name: 'Kepler-1520 (Disintegrating World)', category: 'star_system',
      subtitle: 'K-Dwarf · Evaporating Rocky Planet with Dust Tail (2,100 ly)',
      origin: { x: 0, y: 0, z: 0 }, systemRadius: 22, beaconColor: '#ff9d5c',
      world, approachOffset: { x: -6, y: 3, z: 14 },
    };
  }

  private buildLHS1140(): StarSystemRegion {
    const world = new SimulationWorld();
    const star = makeStarBody('lhs1140_s', 'LHS 1140 (M4.5V)', 0.18, 0.72, 'Quiet M4.5V red dwarf hosting temperate water-world candidate LHS 1140b (48.8 ly).');
    star.color = '#ff7d52';
    const b = makeOrbiting({
      id: 'lhs1140_b', name: 'LHS 1140b (Water World)', kind: 'planet',
      description: 'Nearby temperate super-Earth / ocean-world candidate in the habitable zone (48.8 ly).',
      parent: star, massMsun: 1.68e-5, a: 0.095 * 14, e: 0.02, incDeg: 0.8, phase: 1.2,
      physR: 0.006, visR: 0.42, color: '#4f9be8',
    });
    world.loadBodies([star, b], { units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.001, substeps: 4, sceneScale: 7.0, softening: 1e-4, collisionMode: 'disrupt' }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.001;
    return {
      id: 'lhs_1140', name: 'LHS 1140 (Ocean World HZ)', category: 'star_system',
      subtitle: 'M4.5V Red Dwarf · Temperate Water-World Candidate (48.8 ly)',
      origin: { x: 0, y: 0, z: 0 }, systemRadius: 26, beaconColor: '#60a5fa',
      world, approachOffset: { x: -8, y: 4, z: 18 },
    };
  }

  private buildHD209458(): StarSystemRegion {
    const world = new SimulationWorld();
    const star = makeStarBody('hd209458_s', 'HD 209458 (G0V)', 1.15, 1.15, 'G0V star hosting puffed hot Jupiter HD 209458b (Osiris) with escaping hydrogen exosphere (159 ly).');
    star.color = '#fff4dc';
    const b = makeOrbiting({
      id: 'hd209458_b', name: 'HD 209458b (Osiris)', kind: 'planet',
      description: 'Classic puffed hot Jupiter losing its hydrogen exosphere into a faint escaping tail.',
      parent: star, massMsun: 0.00066, a: 0.047 * 22, e: 0.0, incDeg: 3.0, phase: 0.4,
      physR: 0.015, visR: 0.65, color: '#6ba8e5',
    });
    world.loadBodies([star, b], { units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.0008, substeps: 4, sceneScale: 6.5, softening: 1e-4, collisionMode: 'disrupt' }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.0008;
    return {
      id: 'hd_209458', name: 'HD 209458 (Hot Jupiter Osiris)', category: 'star_system',
      subtitle: 'G0V Star · Escaping Hydrogen Exosphere Hot Jupiter (159 ly)',
      origin: { x: 0, y: 0, z: 0 }, systemRadius: 28, beaconColor: '#7dd3fc',
      world, approachOffset: { x: -8, y: 4, z: 18 },
    };
  }

  private buildSingleStarRegion(opts: {
    id: string;
    bodyId: string;
    name: string;
    subtitle: string;
    massMsun: number;
    physR: number;
    visR: number;
    color: string;
    ageYr?: number;
    systemRadius?: number;
    approachOffset?: Vec3D;
    beaconColor?: string;
  }): StarSystemRegion {
    const world = new SimulationWorld();
    const star = makeStarBody(opts.bodyId, opts.name, opts.massMsun, opts.visR, opts.subtitle);
    star.physicalRadius = opts.physR * ASTRO.R_SUN_AU;
    star.color = opts.color;
    if (opts.ageYr !== undefined) star.ageYr = opts.ageYr;
    world.loadBodies([star], {
      units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 2,
      sceneScale: 4.0, softening: 1e-4, collisionMode: 'disrupt',
      stellarEvolutionEnabled: false,
    }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: opts.id, name: opts.name, category: 'star_system',
      subtitle: opts.subtitle, origin: { x: 0, y: 0, z: 0 },
      systemRadius: opts.systemRadius ?? 36,
      beaconColor: opts.beaconColor ?? opts.color,
      world, approachOffset: opts.approachOffset ?? { x: -8, y: 4, z: 22 },
    };
  }

  private buildUnifiedCosmos(): void {
    // 1. Live N-body Star Systems, Binaries, Supernova, Pulsars & Black Holes scattered in TRUE 3D (varying Y altitude!)
    this.regions = [
      this.buildFromPreset({
        id: 'solar_system', name: 'Solar System', category: 'star_system',
        subtitle: 'Sol (G2V) · 8 Planets · 33+ Moons · 12 Dwarf/TNOs · Kirkwood Belt · Trojans · Spacecraft',
        presetId: 'solar_system', origin: { x: 0, y: 0, z: 0 }, systemRadius: 210,
        beaconColor: '#ffe8ba', approachOffset: { x: -20, y: 14, z: 48 },
      }),
      this.buildAlphaCentauri(),
      this.buildSirius(),
      this.buildCancri55(),
      this.buildK218(),
      this.buildKepler90(),
      this.buildTOI178(),
      this.buildJ1407(),
      this.buildPDS70(),
      this.buildBetaPictoris(),
      this.buildKepler1520(),
      this.buildLHS1140(),
      this.buildHD209458(),
      this.buildSingleStarRegion({
        id: 'vega', bodyId: 'vega_s', name: 'Vega (α Lyrae)',
        subtitle: 'A0V Rapid Pole-On Oblate Rotator · ~19% Flattened (25.0 ly)',
        massMsun: 2.135, physR: 2.36, visR: 1.55, color: '#cfe4ff',
        ageYr: 4.55e8, systemRadius: 28, approachOffset: { x: -6, y: 4, z: 16 },
      }),
      this.buildSingleStarRegion({
        id: 'delta_cephei', bodyId: 'delta_cephei_s', name: 'Delta Cephei (Cepheid)',
        subtitle: 'F5Ib-G1Ib Pulsating Standard Candle · 5.37-Day Period (887 ly)',
        massMsun: 4.5, physR: 44.5, visR: 2.1, color: '#ffe5a8',
        ageYr: 1e8, systemRadius: 34, approachOffset: { x: -8, y: 4, z: 20 },
      }),
      this.buildSingleStarRegion({
        id: 'vy_cma', bodyId: 'vy_cma_s', name: 'VY Canis Majoris',
        subtitle: 'Extreme Red Hypergiant · ~1,420 R☉ & Dusty Mass-Loss Halo (3,900 ly)',
        massMsun: 17, physR: 1420, visR: 4.6, color: '#ff5228',
        ageYr: 8e6, systemRadius: 65, approachOffset: { x: -14, y: 7, z: 36 },
      }),
      this.buildSingleStarRegion({
        id: 'stephenson_218', bodyId: 'stephenson_218_s', name: 'Stephenson 2-18',
        subtitle: 'Largest Known Red Supergiant Candidate · ~2,150 R☉ (19,000 ly)',
        massMsun: 25, physR: 2150, visR: 5.5, color: '#ff3b1f',
        ageYr: 7e6, systemRadius: 78, approachOffset: { x: -16, y: 8, z: 42 },
      }),
      this.buildSingleStarRegion({
        id: 'r136a1', bodyId: 'r136a1_s', name: 'R136a1 (WN5h Hyper-Massive)',
        subtitle: 'Most Massive Known Star · ~200 M☉ in Tarantula Nebula, LMC (163,000 ly)',
        massMsun: 200, physR: 42.7, visR: 2.8, color: '#99d6ff',
        ageYr: 1.5e6, systemRadius: 48, approachOffset: { x: -10, y: 5, z: 26 },
      }),
      this.buildPsrB1257(),
      this.buildFromPreset({
        id: 'trappist1', name: 'TRAPPIST-1', category: 'star_system',
        subtitle: 'M8V Ultra-Cool Dwarf · 7 Resonant Exoplanets',
        presetId: 'trappist1', origin: { x: 1550, y: 380, z: 1020 }, systemRadius: 55,
        beaconColor: '#ff7048', approachOffset: { x: -12, y: 8, z: 26 },
      }),
      this.buildFromPreset({
        id: 'kepler16', name: 'Kepler-16 Binary', category: 'binary',
        subtitle: 'G+K Eccentric Binary Pair · Circumbinary Worlds',
        presetId: 'binary_stars', origin: { x: -1680, y: -320, z: 1180 }, systemRadius: 75,
        beaconColor: '#c4b5fd', approachOffset: { x: -11, y: 10, z: 32 },
      }),
      this.buildFromPreset({
        id: 'betelgeuse', name: 'Betelgeuse Sector', category: 'supernova',
        subtitle: '18 M☉ Red Supergiant (M1-2 Ia-ab) · Core-Collapse Analog',
        presetId: 'stellar_evolution', origin: { x: 1920, y: -440, z: -1520 }, systemRadius: 85,
        beaconColor: '#93c5fd', approachOffset: { x: 14, y: 9.5, z: 30 },
      }),
      this.buildCygnusX1(),
      this.buildVelaPulsar(),
      this.buildFromPreset({
        id: 'sgr_a', name: 'Sagittarius A*', category: 'black_hole',
        subtitle: '4.297M M☉ SMBH · Relativistic S-Stars · Accretion Disk (26,673 ly)',
        presetId: 'black_hole_lab', origin: { x: 0, y: 0, z: -2900 }, systemRadius: 95,
        beaconColor: '#ffaa55', approachOffset: { x: 8.5, y: 2.8, z: 24.5 },
      }),
    ];

    // 2. Iconic 3D Volumetric Nebulae (emission nurseries, pillars, supernova remnants, planetary shells!)
    this.nebulae = [
      {
        id: 'orion_m42', name: 'Orion Nebula (M42)', kind: 'emission',
        subtitle: 'Active Star-Forming Nursery · 24 ly Wide',
        origin: { x: 760, y: 310, z: -140 }, radius: 190,
        colors: ['#d946ef', '#38bdf8', '#fb7185'], starCount: 80,
      },
      {
        id: 'eagle_m16', name: 'Pillars of Creation (M16)', kind: 'pillars',
        subtitle: 'Eagle Nebula · Towering Star-Birthing Dust Columns',
        origin: { x: -820, y: 520, z: -260 }, radius: 165,
        colors: ['#f59e0b', '#0d9488', '#7c2d12'], starCount: 55,
      },
      {
        id: 'crab_m1', name: 'Crab Nebula (M1)', kind: 'supernova_remnant',
        subtitle: 'Expanding SN 1054 Remnant Powered by Central Pulsar',
        origin: { x: 1240, y: -620, z: 340 }, radius: 135,
        colors: ['#60a5fa', '#f97316', '#f43f5e'], hasPulsar: true, starCount: 25,
      },
      {
        id: 'ring_m57', name: 'Ring Nebula (M57)', kind: 'ring',
        subtitle: 'Glowing Ionized Shell Around a Dying White Dwarf',
        origin: { x: -480, y: 290, z: 780 }, radius: 85,
        colors: ['#2dd4bf', '#f59e0b', '#ec4899'], hasWhiteDwarf: true, starCount: 14,
      },
      {
        id: 'helix_ngc7293', name: 'Helix Nebula (NGC 7293)', kind: 'helix',
        subtitle: 'Nearest Sculpted Planetary Nebula ("Eye of God")',
        origin: { x: 460, y: -260, z: 860 }, radius: 95,
        colors: ['#38bdf8', '#f97316', '#ef4444'], hasWhiteDwarf: true, starCount: 18,
      },
      {
        id: 'carina_ngc3372', name: 'Carina Nebula (NGC 3372)', kind: 'emission',
        subtitle: 'Colossal Star-Forming Cavern · 300 ly Across',
        origin: { x: -1620, y: 740, z: -1850 }, radius: 290,
        colors: ['#f97316', '#0ea5e9', '#be185d'], starCount: 120,
      },
      {
        id: 'eta_carinae', name: 'Eta Carinae (Homunculus)', kind: 'homunculus',
        subtitle: 'Luminous Blue Variable Binary · Bipolar Dust Lobes (7,500 ly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 135,
        colors: ['#fbbf24', '#fb7185', '#bae6fd'], starCount: 30,
      },
      {
        id: 'veil_nebula', name: 'Veil Nebula (Cygnus Loop)', kind: 'veil',
        subtitle: 'Expanding Supernova Shell Filaments (2,400 ly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 155,
        colors: ['#38bdf8', '#f43f5e', '#c084fc'], starCount: 35,
      },
      {
        id: 'cassiopeia_a', name: 'Cassiopeia A (SN ~1680)', kind: 'supernova_remnant',
        subtitle: 'Youngest Known Milky Way Supernova Remnant (11,000 ly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 118,
        colors: ['#f97316', '#38bdf8', '#ef4444'], hasPulsar: true, starCount: 20,
      },
      {
        id: 'sn_1987a', name: 'SN 1987A (Triple Ring)', kind: 'triple_ring',
        subtitle: 'Iconic Hourglass Supernova Rings in LMC (168,000 ly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 165,
        colors: ['#fb7185', '#fde68a', '#60a5fa'], starCount: 18,
      },
      {
        id: 'ic_443', name: 'IC 443 (Jellyfish Nebula)', kind: 'veil',
        subtitle: 'Asymmetric Shock-Heated Supernova Remnant (5,000 ly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 145,
        colors: ['#fb923c', '#38bdf8', '#f43f5e'], starCount: 28,
      },
    ];

    // 3. True 3D Star Clusters (Open reflection clusters & spherical Globular Clusters!)
    this.clusters = [
      {
        id: 'pleiades_m45', name: 'Pleiades (M45)', kind: 'open',
        subtitle: 'Seven Sisters · Young Hot B-Type Stars in Blue Dust',
        origin: { x: -340, y: 220, z: -480 }, radius: 115, starCount: 180,
        coreColor: '#a8d8ff', outerColor: '#3b82f6',
      },
      {
        id: 'omega_centauri', name: 'Omega Centauri (NGC 5139)', kind: 'globular',
        subtitle: 'Ancient 3D Spherical Cluster · 10 Million Stars',
        origin: { x: -2400, y: 1550, z: -2100 }, radius: 280, starCount: 2800,
        coreColor: '#fff1cc', outerColor: '#fbbf24',
      },
    ];

    // 4. Local Group & Deep-Space Galaxies spanning genuine 3D intergalactic space!
    this.galaxies = [
      {
        id: 'milky_way_galaxy', name: 'Milky Way Galaxy',
        subtitle: 'Home Barred Spiral · ~100–400 Billion Stars',
        origin: { x: 0, y: 0, z: -2900 }, radius: 5800, tiltX: 0.04, tiltZ: 0.02,
        arms: 4, starCount: 20000, coreColor: '#ffd79b', armColor: '#7fb8ff', knotColor: '#f472b6',
        kind: 'barred_spiral', spinSpeed: 0.004, phase: 0.4,
      },
      {
        id: 'lmc', name: 'Large Magellanic Cloud',
        subtitle: 'Irregular Satellite Galaxy Orbiting Milky Way (i = 35°)',
        origin: { x: -3200, y: -2600, z: -5200 }, radius: 1500, tiltX: 0.611, tiltZ: 2.13,
        arms: 1, starCount: 3200, coreColor: '#fde68a', armColor: '#93c5fd', knotColor: '#ec4899',
        kind: 'irregular', spinSpeed: 0.0025, phase: 0.3,
      },
      {
        id: 'smc', name: 'Small Magellanic Cloud',
        subtitle: 'Dwarf Irregular Companion to Milky Way (i = 68°)',
        origin: { x: -4900, y: -3400, z: -3800 }, radius: 950, tiltX: 1.187, tiltZ: 0.785,
        arms: 1, starCount: 1900, coreColor: '#fef3c7', armColor: '#bae6fd', knotColor: '#f472b6',
        kind: 'irregular', spinSpeed: 0.002, phase: 1.1,
      },
      {
        id: 'andromeda_m31', name: 'Andromeda Galaxy (M31)',
        subtitle: 'Largest Local Group Spiral · 2.5 Mly (i = 77.5°, PA = 38°)',
        origin: { x: 8200, y: 3100, z: -15800 }, radius: 7000, tiltX: 1.353, tiltZ: 0.663,
        arms: 2, starCount: 13000, coreColor: '#ffe0b2', armColor: '#93b8ff', knotColor: '#e879a9',
        kind: 'spiral', spinSpeed: 0.0032, phase: 1.2,
      },
      {
        id: 'm32_dwarf', name: 'M32 (Andromeda Companion)',
        subtitle: 'Compact Elliptical Satellite Galaxy',
        origin: { x: 6400, y: 1200, z: -14500 }, radius: 850, tiltX: 0.1, tiltZ: 0.2,
        arms: 0, starCount: 1400, coreColor: '#fff1d6', armColor: '#fde68a', knotColor: '#fbbf24',
        kind: 'elliptical', spinSpeed: 0.001, phase: 0,
      },
      {
        id: 'triangulum_m33', name: 'Triangulum Galaxy (M33)',
        subtitle: 'Third-Largest Local Group Spiral (i = 54°, PA = 23°)',
        origin: { x: -9200, y: 4200, z: -17500 }, radius: 3300, tiltX: 0.942, tiltZ: 0.401,
        arms: 3, starCount: 5200, coreColor: '#fde68a', armColor: '#7dd3fc', knotColor: '#f472b6',
        kind: 'spiral', spinSpeed: 0.0055, phase: 2.1,
      },
      {
        id: 'whirlpool_m51', name: 'Whirlpool Galaxy (M51)',
        subtitle: 'Grand-Design Interacting Spiral + Companion (i = 22°, PA = 172°)',
        origin: { x: 15800, y: -5600, z: -6400 }, radius: 4200, tiltX: 0.384, tiltZ: 3.002,
        arms: 2, starCount: 6500, coreColor: '#ffedc2', armColor: '#7cb5ff', knotColor: '#f472b6',
        kind: 'whirlpool', spinSpeed: 0.004, phase: 0.6,
      },
      {
        id: 'm87_elliptical', name: 'Virgo A (M87)',
        subtitle: 'Supergiant Elliptical · 6.5B M☉ SMBH Relativistic Jet',
        origin: { x: -17500, y: -4800, z: 10800 }, radius: 4900, tiltX: 0.3, tiltZ: 0.25,
        arms: 0, starCount: 5200, coreColor: '#ffe4be', armColor: '#fcd3a1', knotColor: '#fbbf24',
        kind: 'elliptical', spinSpeed: 0.0012, phase: 0, hasRelativisticJet: true,
      },
      {
        id: 'sombrero_m104', name: 'Sombrero Galaxy (M104)',
        subtitle: 'Unbarred Spiral with Prominent Dust Halo (i = 84°, PA = 90°)',
        origin: { x: 15400, y: -2600, z: 12600 }, radius: 4100, tiltX: 1.466, tiltZ: 1.571,
        arms: 2, starCount: 4500, coreColor: '#ffedc2', armColor: '#cbd5e1', knotColor: '#fda4af',
        kind: 'spiral', spinSpeed: 0.0028, phase: 0.8,
      },
      {
        id: 'ngc1300', name: 'NGC 1300',
        subtitle: 'Classic Barred Spiral Galaxy (i = 49°, PA = 106°)',
        origin: { x: -1400, y: 12800, z: 13200 }, radius: 4400, tiltX: 0.855, tiltZ: 1.850,
        arms: 2, starCount: 4800, coreColor: '#fde68a', armColor: '#8cbcff', knotColor: '#e879a9',
        kind: 'barred_spiral', spinSpeed: 0.0035, phase: 2.6,
      },
      {
        id: 'm82_starburst', name: 'Cigar Galaxy (M82)',
        subtitle: 'Starburst Galaxy with Bipolar Superwind Plumes (12 Mly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 2900, tiltX: 1.42, tiltZ: 0.4,
        arms: 2, starCount: 4200, coreColor: '#fff1d6', armColor: '#93c5fd', knotColor: '#fb7185',
        kind: 'starburst', spinSpeed: 0.004, phase: 0.2,
      },
      {
        id: 'centaurus_a', name: 'Centaurus A (NGC 5128)',
        subtitle: 'Active Radio Galaxy · Warped Dust Lane & Twin Lobes (13 Mly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 3400, tiltX: 0.55, tiltZ: -0.35,
        arms: 0, starCount: 4400, coreColor: '#ffe4be', armColor: '#fcd3a1', knotColor: '#60a5fa',
        kind: 'radio_galaxy', spinSpeed: 0.0014, phase: 0, hasRelativisticJet: true,
      },
      {
        id: 'antennae', name: 'Antennae Galaxies (NGC 4038/39)',
        subtitle: 'Colliding Spiral Pair with Tidal Tails (45 Mly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 4200, tiltX: 0.35, tiltZ: 0.22,
        arms: 2, starCount: 5400, coreColor: '#ffd79b', armColor: '#7cb5ff', knotColor: '#ec4899',
        kind: 'antennae', spinSpeed: 0.0025, phase: 0.7,
      },
      {
        id: 'cartwheel', name: 'Cartwheel Galaxy',
        subtitle: 'Head-On Collisional Ring Galaxy (500 Mly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 3600, tiltX: 0.42, tiltZ: -0.18,
        arms: 8, starCount: 4800, coreColor: '#fef3c7', armColor: '#60a5fa', knotColor: '#f472b6',
        kind: 'cartwheel', spinSpeed: 0.003, phase: 0.3,
      },
      {
        id: 'hoags_object', name: "Hoag's Object",
        subtitle: 'Rare Symmetric Ring Galaxy (600 Mly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 3200, tiltX: 0.25, tiltZ: 0.15,
        arms: 0, starCount: 4200, coreColor: '#fde68a', armColor: '#7dd3fc', knotColor: '#bae6fd',
        kind: 'hoag', spinSpeed: 0.0022, phase: 0,
      },
      {
        id: 'jades_gs_z14', name: 'JADES-GS-z14-0 (z ≈ 14.3)',
        subtitle: 'JWST Record Early Galaxy · Only ~290 Myr After Big Bang!',
        origin: { x: 0, y: 0, z: 0 }, radius: 1350, tiltX: 0.1, tiltZ: 0.2,
        arms: 0, starCount: 2200, coreColor: '#ff7048', armColor: '#ef4444', knotColor: '#fbbf24',
        kind: 'jwst_highz', spinSpeed: 0.005, phase: 0,
      },
      {
        id: 'cygnus_a', name: 'Cygnus A (FR-II Radio Galaxy)',
        subtitle: 'Iconic Double-Lobed Active Radio Galaxy (760 Mly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 3600, tiltX: 0.45, tiltZ: -0.35,
        arms: 0, starCount: 3800, coreColor: '#ffe4be', armColor: '#cbd5e1', knotColor: '#60a5fa',
        kind: 'radio_galaxy', spinSpeed: 0.0012, phase: 0, hasRelativisticJet: true,
      },
      {
        id: 'mice_gal', name: 'Mice Galaxies (NGC 4676)',
        subtitle: 'Colliding Spiral Pair with Long Straight Tidal Tails (290 Mly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 3400, tiltX: 0.30, tiltZ: 0.18,
        arms: 2, starCount: 4200, coreColor: '#ffd79b', armColor: '#7cb5ff', knotColor: '#f472b6',
        kind: 'antennae', spinSpeed: 0.0022, phase: 0.4,
      },
      {
        id: 'ngc_1052_df2', name: 'NGC 1052-DF2 (Ultra-Diffuse)',
        subtitle: 'Low Dark-Matter Candidate Ultra-Diffuse Galaxy (65 Mly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 2200, tiltX: 0.2, tiltZ: 0.1,
        arms: 0, starCount: 900, coreColor: '#cbd5e1', armColor: '#94a3b8', knotColor: '#64748b',
        kind: 'elliptical', spinSpeed: 0.0008, phase: 0,
      },
      {
        id: 'jwst_lrd', name: 'JWST Little Red Dot (AGN z ≈ 6)',
        subtitle: 'Compact Enigmatic High-Redshift Ruby AGN/Starburst',
        origin: { x: 0, y: 0, z: 0 }, radius: 950, tiltX: 0.08, tiltZ: 0.12,
        arms: 0, starCount: 1600, coreColor: '#ff3b30', armColor: '#be123c', knotColor: '#fda4af',
        kind: 'jwst_highz', spinSpeed: 0.004, phase: 0,
      },
    ];

    // 5. Extreme Relativistic, Protoplanetary, Dark Nebula & Interstellar Exotic Wonders!
    this.exotics = [
      {
        id: 'rogue_pso', name: 'PSO J318.5-22 (Rogue)', kind: 'rogue_planet',
        subtitle: 'Free-Floating Planet Drifting Without a Host Star',
        origin: { x: 245, y: -95, z: -210 }, radius: 2.2, color: '#a8322d',
      },
      {
        id: 'luhman_16', name: 'Luhman 16 (Brown Dwarfs)', kind: 'brown_dwarf',
        subtitle: 'Failed-Star Binary Pair (6.5 ly from Sol)',
        origin: { x: -310, y: 85, z: 195 }, radius: 4.5, color: '#b5495b',
      },
      {
        id: 'barnard_68', name: 'Barnard 68 (Dark Nebula)', kind: 'dark_nebula',
        subtitle: 'Dense Molecular Dust Cloud Blocking Starlight Behind It',
        origin: { x: 520, y: 40, z: -610 }, radius: 82, color: '#050507',
      },
      {
        id: 'hl_tauri', name: 'HL Tauri (Proto-Disk)', kind: 'proto_disk',
        subtitle: 'Young Star Carving Planet Gaps in Glowing Dust Disk',
        origin: { x: 1080, y: 240, z: 320 }, radius: 34, color: '#fbbf24',
      },
      {
        id: 'gw150914', name: 'GW150914 (BH Merger)', kind: 'gw_merger',
        subtitle: 'Binary Black Holes Radiating Quadrupole Gravitational Waves',
        origin: { x: -1450, y: 310, z: -680 }, radius: 42, color: '#60a5fa',
      },
      {
        id: 'gw170817', name: 'GW170817 (Kilonova)', kind: 'kilonova',
        subtitle: 'Merging Neutron Stars Forging Gold & r-Process Flash',
        origin: { x: 1520, y: -220, z: -880 }, radius: 38, color: '#fcd34d',
      },
      {
        id: 'at2018hyz', name: 'AT 2018hyz (TDE Stream)', kind: 'tde',
        subtitle: 'Star Actively Spaghettified Into a Black Hole Accretion Stream',
        origin: { x: -640, y: -280, z: -1820 }, radius: 30, color: '#fb923c',
      },
      {
        id: 'ton_618', name: 'TON 618 (Quasar)', kind: 'quasar',
        subtitle: '66 Billion M☉ Hyper-Luminous Active Galactic Nucleus',
        origin: { x: 12400, y: 6800, z: -22500 }, radius: 240, color: '#a8e6ff',
      },
      {
        id: 'qso_3c273', name: '3C 273 (Blazar/Quasar)', kind: 'quasar',
        subtitle: '886M M☉ Blazar · One-Sided Relativistically Beamed Jet (2.44 Bly)',
        origin: { x: -13800, y: 5400, z: -21400 }, radius: 195, color: '#bae6fd',
        oneSidedJet: true,
      },
      {
        id: 'abell_2218', name: 'Abell 2218 (Einstein Ring)', kind: 'einstein_cluster',
        subtitle: 'Massive Galaxy Cluster Warping Background Galaxies Into Arcs',
        origin: { x: 3200, y: -8800, z: -23800 }, radius: 1400, color: '#7dd3fc',
      },
      {
        id: 'fomalhaut', name: 'Fomalhaut Debris Disk', kind: 'debris_disk',
        subtitle: 'A3V Star with Sculpted Icy Debris Ring (25.1 ly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 34, color: '#cbd5e1',
      },
      {
        id: 'wr_104', name: 'WR 104 (Wolf–Rayet Pinwheel)', kind: 'wr_pinwheel',
        subtitle: 'Colliding-Wind Binary Painting a Spiral Dust Tail (8,400 ly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 55, color: '#fbbf24',
      },
      {
        id: 'magnetar_sgr1806', name: 'SGR 1806-20 (Magnetar)', kind: 'magnetar',
        subtitle: 'Ultra-Magnetized Neutron Star (10¹⁵ Gauss Field, 28,000 ly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 28, color: '#a855f7',
      },
      {
        id: 'psr_j0737', name: 'PSR J0737-3039 (Double Pulsar)', kind: 'double_pulsar',
        subtitle: 'Only Known Double Pulsar · Strong-Field GR Timing Lab (2,400 ly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 26, color: '#67e8f9',
      },
      {
        id: 'ss_433', name: 'SS 433 (Microquasar)', kind: 'microquasar',
        subtitle: 'Black Hole / Binary Launching Precessing 0.26c Corkscrew Jets',
        origin: { x: 0, y: 0, z: 0 }, radius: 52, color: '#38bdf8',
      },
      {
        id: 'fermi_bubbles', name: 'Fermi & eROSITA Bubbles', kind: 'fermi_bubbles',
        subtitle: 'Colossal 50,000-ly Bipolar Gamma/X-Ray Lobes Above Sgr A*',
        origin: { x: 0, y: 0, z: 0 }, radius: 2400, color: '#c084fc',
      },
      {
        id: 'sgr_dwarf', name: 'Sagittarius Dwarf Stream', kind: 'sgr_dwarf',
        subtitle: 'Dwarf Galaxy Being Tidally Shredded Around the Milky Way',
        origin: { x: 0, y: 0, z: 0 }, radius: 1400, color: '#fbbf24',
      },
      {
        id: 'frb_121102', name: 'FRB 121102 (Fast Radio Burst)', kind: 'frb',
        subtitle: 'Repeating Millisecond Radio Burst Repeater (3.0 Bly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 280, color: '#22d3ee',
      },
      {
        id: 'bootes_void', name: 'Boötes Void (Great Nothing)', kind: 'bootes_void',
        subtitle: 'Colossal ~330 Mly Spherical Underdense Cosmic Void (700 Mly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 1850, color: '#475569',
      },
      {
        id: 'einstein_cross', name: 'Einstein Cross (Q2237+030)', kind: 'einstein_cross',
        subtitle: 'Quadruply Lensed Quasar Around a Foreground Spiral Galaxy (8.0 Bly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 420, color: '#93c5fd',
      },
      {
        id: 'wise_0855', name: 'WISE 0855 (Y-Dwarf)', kind: 'brown_dwarf',
        subtitle: 'Coldest Known Brown Dwarf (~250 K Water-Cloud World, 7.4 ly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 3.4, color: '#3b4a6b',
      },
      {
        id: 'hh_47', name: 'HH 47 (Herbig-Haro Jet)', kind: 'hh_jet',
        subtitle: 'Bipolar Collimated Protostellar Shock Jets in Gum Nebula (1,470 ly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 95, color: '#fb923c',
      },
      {
        id: 'bok_globule', name: 'B68-Style Bok Globule', kind: 'bok_globule',
        subtitle: 'Compact Collapsing Dark Molecular Cloud with Ionized Rim',
        origin: { x: 420, y: 120, z: -420 }, radius: 44, color: '#08090c',
      },
      {
        id: 'radcliffe_wave', name: 'Radcliffe Wave', kind: 'radcliffe_wave',
        subtitle: '9,000-ly Undulating Star-Forming Gas Filament in the Local Arm',
        origin: { x: 520, y: 120, z: -120 }, radius: 950, color: '#f472b6',
      },
      {
        id: 'stephans_q', name: "Stephan's Quintet", kind: 'galaxy_group',
        subtitle: 'Compact Interacting Group of 5 Galaxies & Tidal Bridges (290 Mly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 1450, color: '#fbbf24',
      },
      {
        id: 'shapley', name: 'Shapley Supercluster (Attractor)', kind: 'shapley',
        subtitle: 'Massive Galaxy Concentration Pulling the Local Group (650 Mly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 2200, color: '#fde68a',
      },
      {
        id: 'oj_287', name: 'OJ 287 (Binary SMBH Blazar)', kind: 'quasar',
        subtitle: '18B + 150M M☉ Binary Black Hole Blazar · 12-Yr Precessing Jet (5.0 Bly)',
        origin: { x: 0, y: 0, z: 0 }, radius: 210, color: '#7dd3fc',
        oneSidedJet: true,
      },
    ];

    // Snap ALL regions, nebulae, clusters, galaxies, and exotic wonders to TRUE Ecliptic J2000 sky directions!
    for (const r of this.regions) {
      if (r.id !== 'solar_system') r.origin = realPos(r.id, r.origin);
      this.baseOrigins.set(`region:${r.id}`, { ...r.origin });
    }
    for (const n of this.nebulae) {
      n.origin = realPos(n.id, n.origin);
      this.baseOrigins.set(`nebula:${n.id}`, { ...n.origin });
    }
    for (const c of this.clusters) {
      c.origin = realPos(c.id, c.origin);
      this.baseOrigins.set(`cluster:${c.id}`, { ...c.origin });
    }
    for (const g of this.galaxies) {
      if (g.id === 'milky_way_galaxy') {
        g.origin = realPos('sgr_a', g.origin);
      } else {
        g.origin = realPos(g.id, g.origin);
      }
      this.baseOrigins.set(`galaxy:${g.id}`, { ...g.origin });
    }
    for (const ex of this.exotics) {
      ex.origin = realPos(ex.id, ex.origin);
      this.baseOrigins.set(`exotic:${ex.id}`, { ...ex.origin });
    }

    // Initialize Solar System planets to TODAY'S real NASA/JPL J2000 ephemeris positions!
    this.setSolarSystemDate(new Date());
  }

  /** Toggle helical Galactic orbit & cosmic drift preview mode (snaps back to exact J2000 when turned OFF) */
  public setCosmicDrift(enabled: boolean): void {
    this.cosmicDriftEnabled = enabled;
    this.lastActiveDriftDelta = { x: 0, y: 0, z: 0 };
    if (!enabled) {
      this.driftPhase = 0;
      for (const r of this.regions) {
        const b = this.baseOrigins.get(`region:${r.id}`);
        if (b) r.origin = { ...b };
      }
      for (const n of this.nebulae) {
        const b = this.baseOrigins.get(`nebula:${n.id}`);
        if (b) n.origin = { ...b };
      }
      for (const c of this.clusters) {
        const b = this.baseOrigins.get(`cluster:${c.id}`);
        if (b) c.origin = { ...b };
      }
      for (const g of this.galaxies) {
        const b = this.baseOrigins.get(`galaxy:${g.id}`);
        if (b) g.origin = { ...b };
      }
      for (const ex of this.exotics) {
        const b = this.baseOrigins.get(`exotic:${ex.id}`);
        if (b) ex.origin = { ...b };
      }
    }
  }

  /** Rotate a Galactic-local position around Sgr A* by angle θ plus vertical bobbing along North Galactic Pole */
  private orbitGalacticPoint(base: Vec3D, center: Vec3D, angle: number, verticalBob: number): Vec3D {
    const dx = base.x - center.x;
    const dy = base.y - center.y;
    const dz = base.z - center.z;
    const r = this.galBasis.right;
    const u = this.galBasis.up;
    const f = this.galBasis.forward;

    const lr = dx * r.x + dy * r.y + dz * r.z;
    const lu = dx * u.x + dy * u.y + dz * u.z;
    const lf = dx * f.x + dy * f.y + dz * f.z;

    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const nr = lr * ca - lf * sa;
    const nf = lr * sa + lf * ca;
    const nu = lu + verticalBob;

    return {
      x: center.x + nr * r.x + nu * u.x + nf * f.x,
      y: center.y + nr * r.y + nu * u.y + nf * f.y,
      z: center.z + nr * r.z + nu * u.z + nf * f.z,
    };
  }

  /** Set Solar System planet positions & velocities to exact JPL J2000 ephemeris for any UTC Date */
  public setSolarSystemDate(date: Date): void {
    const solar = this.getRegion('solar_system');
    if (!solar) return;
    const sun = solar.world.bodies.find((b) => b.id === 'sun');
    if (!sun) return;
    sun.x = 0; sun.y = 0; sun.z = 0; sun.vx = 0; sun.vy = 0; sun.vz = 0;

    // Preserve Moon offset relative to Earth before updating Earth
    const earth = solar.world.bodies.find((b) => b.id === 'earth');
    const moon = solar.world.bodies.find((b) => b.id === 'moon');
    void earth;

    this.epochDateMs = date.getTime();

    for (const b of solar.world.bodies) {
      const el = JPL_J2000_PLANETS[b.id];
      if (!el) continue;
      const sv = computePlanetStateJ2000(el, date, sun.mass);
      b.x = sv.x; b.y = sv.y; b.z = sv.z;
      b.vx = sv.vx; b.vy = sv.vy; b.vz = sv.vz;
      b.trail = [];
    }

    // Shift entire Solar System into exact barycentric center-of-momentum frame!
    // Without this, Jupiter & Saturn's net momentum drags the Sun ~5+ AU off-center over 1,800 years!
    let totalM = 0;
    let cx = 0, cy = 0, cz = 0;
    let px = 0, py = 0, pz = 0;
    for (const b of solar.world.bodies) {
      if (b.isTestParticle || b.mass <= 0) continue;
      totalM += b.mass;
      cx += b.mass * b.x; cy += b.mass * b.y; cz += b.mass * b.z;
      px += b.mass * b.vx; py += b.mass * b.vy; pz += b.mass * b.vz;
    }
    if (totalM > 0) {
      cx /= totalM; cy /= totalM; cz /= totalM;
      px /= totalM; py /= totalM; pz /= totalM;
      for (const b of solar.world.bodies) {
        b.x -= cx; b.y -= cy; b.z -= cz;
        b.vx -= px; b.vy -= py; b.vz -= pz;
      }
    }

    this.syncMoonToEarth();
    if (moon) moon.trail = [];
    solar.world.resetEnergyBaseline();
  }

  /**
   * Keep the Moon strictly bound to Earth using real Meeus orbital elements:
   *  - e = 0.0549 (real perigee/apogee variation)
   *  - i = 5.145° inclination
   *  - 18.6-year retrograde ascending node precession
   *  - 8.85-year prograde apsidal precession
   */
  private syncMoonToEarth(): void {
    const solar = this.getRegion('solar_system');
    if (!solar) return;
    const earth = solar.world.bodies.find((b) => b.id === 'earth');
    const moon = solar.world.bodies.find((b) => b.id === 'moon');
    if (!earth || !moon) return;

    const rel = computeMoonRelativeStateAU(new Date(this.epochDateMs), solar.world.simTime, 0.165);
    moon.x = earth.x + rel.x;
    moon.y = earth.y + rel.y;
    moon.z = earth.z + rel.z;
    moon.vx = earth.vx + rel.vx;
    moon.vy = earth.vy + rel.vy;
    moon.vz = earth.vz + rel.vz;
  }

  public getRegion(id: string): StarSystemRegion | undefined {
    return this.regions.find((r) => r.id === id);
  }

  public getActiveRegion(): StarSystemRegion {
    return this.getRegion(this.activeRegionId) ?? this.regions[0];
  }

  public findNearestRegion(camPos: Vec3D): { region: StarSystemRegion; dist: number } {
    let best = this.regions[0];
    let bestD = Infinity;
    for (const r of this.regions) {
      const d = Math.hypot(camPos.x - r.origin.x, camPos.y - r.origin.y, camPos.z - r.origin.z);
      if (d < bestD) { bestD = d; best = r; }
    }
    this.activeRegionId = best.id;
    return { region: best, dist: bestD };
  }

  public getBodyCosmosPos(region: StarSystemRegion, body: Body): Vec3D {
    const s = region.world.config.sceneScale;
    return {
      x: region.origin.x + body.x * s,
      y: region.origin.y + body.y * s,
      z: region.origin.z + body.z * s,
    };
  }

  public step(dtReal: number): void {
    if (this.globalPaused) {
      this.lastActiveDriftDelta = { x: 0, y: 0, z: 0 };
      return;
    }
    for (const region of this.regions) {
      const w = region.world;
      const baseDt = (w as SimulationWorld & { baseDt?: number }).baseDt ?? w.config.dt;
      w.config.dt = baseDt * this.globalSpeedMult;
      w.config.timeDirection = this.globalTimeDir;
      w.config.paused = false;
      w.stepFrame();
    }
    // Enforce true Earth-bound hierarchical Moon orbit & exact analytical Parker Solar Probe orbit after N-body step!
    this.syncMoonToEarth();
    const solar = this.getRegion('solar_system');
    const parker = solar?.world.bodies.find((b) => b.id === 'parker_probe');
    const sun = solar?.world.bodies.find((b) => b.id === 'sun');
    if (solar && parker && sun) {
      const sv = computePlanetStateJ2000(JPL_J2000_PLANETS.parker_probe, new Date(this.epochDateMs + solar.world.simTime * 365.25 * 86400000), sun.mass);
      parker.x = sun.x + sv.x; parker.y = sun.y + sv.y; parker.z = sun.z + sv.z;
      parker.vx = sun.vx + sv.vx; parker.vy = sun.vy + sv.vy; parker.vz = sun.vz + sv.vz;
    }
    for (const g of this.galaxies) {
      g.phase += g.spinSpeed * dtReal * this.globalSpeedMult * this.globalTimeDir;
    }

    if (this.cosmicDriftEnabled) {
      const activeReg = this.getActiveRegion();
      const prevAx = activeReg.origin.x;
      const prevAy = activeReg.origin.y;
      const prevAz = activeReg.origin.z;

      const sgrBase = this.baseOrigins.get('region:sgr_a') ?? { x: 0, y: 0, z: 2900 };
      const driftRate = Math.min(2.5, Math.max(0.25, Math.pow(this.globalSpeedMult, 0.25)));
      this.driftPhase += dtReal * 0.018 * driftRate * this.globalTimeDir;
      const p = this.driftPhase;

      for (const r of this.regions) {
        if (r.id === 'sgr_a') continue;
        const base = this.baseOrigins.get(`region:${r.id}`);
        if (!base) continue;
        const dGal = Math.hypot(base.x - sgrBase.x, base.y - sgrBase.y, base.z - sgrBase.z);
        const omega = r.id === 'solar_system' ? 1.0 : Math.min(1.6, Math.max(0.35, 2900 / Math.max(dGal, 400)));
        const bob = r.id === 'solar_system' ? Math.sin(p * 6.5) * 18 : Math.sin(p * 4.2 + dGal * 0.01) * 12;
        r.origin = this.orbitGalacticPoint(base, sgrBase, p * omega, bob);
      }

      for (const n of this.nebulae) {
        const base = this.baseOrigins.get(`nebula:${n.id}`);
        if (!base) continue;
        const dGal = Math.hypot(base.x - sgrBase.x, base.y - sgrBase.y, base.z - sgrBase.z);
        const omega = Math.min(1.4, Math.max(0.25, 2900 / Math.max(dGal, 500)));
        n.origin = this.orbitGalacticPoint(base, sgrBase, p * omega, 0);
      }

      for (const c of this.clusters) {
        const base = this.baseOrigins.get(`cluster:${c.id}`);
        if (!base) continue;
        c.origin = this.orbitGalacticPoint(base, sgrBase, p * 0.45, Math.sin(p * 3.0) * 20);
      }

      for (const g of this.galaxies) {
        const base = this.baseOrigins.get(`galaxy:${g.id}`);
        if (!base || g.id === 'milky_way_galaxy') continue;
        if (g.id === 'andromeda_m31' || g.id === 'm32_dwarf') {
          const approach = 1 - Math.min(0.45, Math.abs(p) * 0.08);
          g.origin = {
            x: sgrBase.x + (base.x - sgrBase.x) * approach,
            y: sgrBase.y + (base.y - sgrBase.y) * approach,
            z: sgrBase.z + (base.z - sgrBase.z) * approach,
          };
        } else {
          const dist = Math.hypot(base.x - sgrBase.x, base.y - sgrBase.y, base.z - sgrBase.z);
          if (dist > 9000) {
            const hubble = 1 + Math.min(0.4, Math.abs(p) * 0.04);
            g.origin = {
              x: sgrBase.x + (base.x - sgrBase.x) * hubble,
              y: sgrBase.y + (base.y - sgrBase.y) * hubble,
              z: sgrBase.z + (base.z - sgrBase.z) * hubble,
            };
          } else {
            g.origin = this.orbitGalacticPoint(base, sgrBase, p * 0.25, 0);
          }
        }
      }

      for (const ex of this.exotics) {
        const base = this.baseOrigins.get(`exotic:${ex.id}`);
        if (!base || ex.id === 'fermi_bubbles') continue;
        const dist = Math.hypot(base.x - sgrBase.x, base.y - sgrBase.y, base.z - sgrBase.z);
        if (dist > 9000) {
          // Extragalactic quasars, GW events, Boötes Void & Abell 2218 recede subtly with Hubble flow
          const hubble = 1 + Math.min(0.4, Math.abs(p) * 0.04);
          ex.origin = {
            x: sgrBase.x + (base.x - sgrBase.x) * hubble,
            y: sgrBase.y + (base.y - sgrBase.y) * hubble,
            z: sgrBase.z + (base.z - sgrBase.z) * hubble,
          };
        } else {
          // Galactic exotics (Fomalhaut, WR 104, magnetar, double pulsar, SS 433, rogue planet, dark nebula, etc.)
          const omega = Math.min(1.4, Math.max(0.28, 2900 / Math.max(dist, 500)));
          ex.origin = this.orbitGalacticPoint(base, sgrBase, p * omega, Math.sin(p * 3.5 + dist * 0.01) * 10);
        }
      }

      this.lastActiveDriftDelta = {
        x: activeReg.origin.x - prevAx,
        y: activeReg.origin.y - prevAy,
        z: activeReg.origin.z - prevAz,
      };
    } else {
      this.lastActiveDriftDelta = { x: 0, y: 0, z: 0 };
    }
  }

  public resetAll(): void {
    const prev = this.activeRegionId;
    this.buildUnifiedCosmos();
    this.activeRegionId = prev;
    this.globalPaused = false;
    this.globalTimeDir = 1;
    this.globalSpeedMult = 1.0;
    this.cosmicDriftEnabled = false;
    this.driftPhase = 0;
    this.lastActiveDriftDelta = { x: 0, y: 0, z: 0 };
  }
}
