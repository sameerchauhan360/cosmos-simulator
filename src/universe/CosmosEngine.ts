import { computePlanetStateJ2000, JPL_J2000_PLANETS } from '../engine/ephemeris.ts';
import { SimulationWorld } from '../engine/SimulationWorld.ts';
import { computeMainSequenceProps } from '../engine/stellarPhysics.ts';
import type { Body, ScalePresetId } from '../engine/types.ts';
import { ASTRO, SI, getG, schwarzschildRadiusSim } from '../engine/units.ts';
import { PRESETS } from '../presets/presets.ts';
import { REAL_SKY_CATALOG, skyToCosmosXYZ } from './skyCoords.ts';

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
  kind: 'emission' | 'pillars' | 'supernova_remnant' | 'ring' | 'helix' | 'reflection';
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
  kind: 'spiral' | 'barred_spiral' | 'elliptical' | 'irregular' | 'whirlpool';
  spinSpeed: number;
  phase: number;
  hasRelativisticJet?: boolean;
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
  kind: 'quasar' | 'gw_merger' | 'kilonova' | 'tde' | 'proto_disk' | 'dark_nebula' | 'einstein_cluster' | 'rogue_planet' | 'brown_dwarf';
  subtitle: string;
  origin: Vec3D;
  radius: number;
  color: string;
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
  private lunarPhaseOffsetRad = 0;
  /** Cosmic Epoch slider [0..1] (0.5 = Present Day 13.8 Gyr) */
  public cosmicEpochT = 0.5;
  public cosmologyScale = 1.0;
  public cmbOpacityOverride = 0.0;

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
      subtitle: 'Nearest Triple Star System · A + B + Proxima b (4.37 ly)',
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
      description: 'Earth-sized ultra-dense stellar remnant packing 1.02 solar masses.',
      x: 4.5, y: 0.9, z: 0, vx: 0, vy: 0.35, vz: 3.9, ax: 0, ay: 0, az: 0,
      mass: 1.018, initialMass: 5.0, physicalRadius: 0.008 * ASTRO.R_SUN_AU, visualRadius: 0.19,
      color: '#bfe8ff', temperatureK: 25200, luminosityLsun: 0.056, spectralClass: 'DA2 (White Dwarf)',
      evolutionStage: 'white_dwarf', ageYr: 2.3e8, trail: [], primaryId: 'sir_a', alive: true,
    };
    const world = new SimulationWorld();
    world.loadBodies([siriusA, siriusB], {
      units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 4, sceneScale: 3.6, softening: 1e-4, collisionMode: 'disrupt',
    }, 'binary_stars');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'sirius', name: 'Sirius A & B', category: 'binary',
      subtitle: 'Blazing A1V Star + Dense White Dwarf Companion (8.6 ly)',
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
      description: 'Blue supergiant (40 M☉) feeding stellar wind directly into Cygnus X-1’s accretion disk.',
      massMsun: 40.6, a: 10.5, e: 0.02, incDeg: 14, phase: 1.4,
      physR: 20 * ASTRO.R_SUN_AU, visR: 1.15, color: '#8cc5ff',
    });
    const world = new SimulationWorld();
    world.loadBodies([bh, donor], {
      units: 'au_yr_msun', integrator: 'yoshida4', relativistic1PN: true, dt: 0.001, substeps: 4, sceneScale: 1.4, softening: 0.05, collisionMode: 'none',
    }, 'black_hole_lab');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.001;
    return {
      id: 'cygnus_x1', name: 'Cygnus X-1', category: 'black_hole',
      subtitle: '21.2 M☉ Feeding Black Hole + Blue Supergiant Donor',
      origin: { x: -1150, y: 460, z: -980 },
      systemRadius: 90, beaconColor: '#7ec8ff',
      world, approachOffset: { x: 8, y: 3.5, z: 22 },
      hasRelativisticJet: true,
    };
  }

  private buildCancri55(): StarSystemRegion {
    const star = makeStarBody('c55_a', '55 Cancri A (Copernicus)', 0.905, 0.58, 'G8V host star of five exoplanets including the scorching lava world Janssen.');
    const ePlanet = makeOrbiting({
      id: 'c55_e', name: '55 Cancri e (Janssen)', kind: 'planet', parent: star,
      description: 'Super-Earth (~8.6 M⊕) with a global molten magma ocean and carbon-rich interior.',
      massMsun: 8.6 * ASTRO.M_EARTH_MSUN, a: 1.0, e: 0.02, incDeg: 6, phase: 0.5,
      physR: 1.88 * ASTRO.R_EARTH_AU, visR: 0.24, color: '#ff5d2e',
    });
    const bPlanet = makeOrbiting({
      id: 'c55_b', name: '55 Cancri b (Galileo)', kind: 'gas_giant', parent: star,
      description: 'Hot Jupiter orbiting in 14.6 days.',
      massMsun: 0.83 * ASTRO.M_JUPITER_MSUN, a: 2.3, e: 0.01, incDeg: -3, phase: 2.4,
      physR: 11 * ASTRO.R_EARTH_AU, visR: 0.36, color: '#eab308',
    });
    const fPlanet = makeOrbiting({
      id: 'c55_f', name: '55 Cancri f (Harriot)', kind: 'gas_giant', parent: star,
      description: 'Saturn-mass giant orbiting in the outer habitable zone.',
      massMsun: 0.14 * ASTRO.M_JUPITER_MSUN, a: 4.8, e: 0.12, incDeg: 9, phase: 4.2,
      physR: 7 * ASTRO.R_EARTH_AU, visR: 0.3, color: '#60a5fa', hasRings: true, ringColor: '#bae6fd',
    });
    const world = new SimulationWorld();
    world.loadBodies([star, ePlanet, bPlanet, fPlanet], {
      units: 'au_yr_msun', integrator: 'yoshida4', dt: 0.002, substeps: 4, sceneScale: 3.4, softening: 1e-4, collisionMode: 'disrupt',
    }, 'solar_system');
    (world as SimulationWorld & { baseDt: number }).baseDt = 0.002;
    return {
      id: 'cancri_55', name: '55 Cancri (Lava World)', category: 'star_system',
      subtitle: 'G8V Host · Molten Super-Earth Janssen & Hot Jupiters',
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
      subtitle: '11.2 Hz Spinning Neutron Star with Synchrotron Jets',
      origin: { x: -940, y: -420, z: -1350 },
      systemRadius: 65, beaconColor: '#7ae6ff',
      world, approachOffset: { x: 8, y: 4, z: 16 },
      hasRelativisticJet: true,
    };
  }

  private buildUnifiedCosmos(): void {
    // 1. Live N-body Star Systems, Binaries, Supernova, Pulsars & Black Holes scattered in TRUE 3D (varying Y altitude!)
    this.regions = [
      this.buildFromPreset({
        id: 'solar_system', name: 'Solar System', category: 'star_system',
        subtitle: 'Sol (G2V) · 8 Planets · Asteroid Belt · Halley',
        presetId: 'solar_system', origin: { x: 0, y: 0, z: 0 }, systemRadius: 210,
        beaconColor: '#ffe8ba', approachOffset: { x: -20, y: 14, z: 48 },
      }),
      this.buildAlphaCentauri(),
      this.buildSirius(),
      this.buildCancri55(),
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
        subtitle: '24 M☉ Hypergiant · Core-Collapse Supernova System',
        presetId: 'stellar_evolution', origin: { x: 1920, y: -440, z: -1520 }, systemRadius: 85,
        beaconColor: '#93c5fd', approachOffset: { x: 14, y: 9.5, z: 30 },
      }),
      this.buildCygnusX1(),
      this.buildVelaPulsar(),
      this.buildFromPreset({
        id: 'sgr_a', name: 'Sagittarius A*', category: 'black_hole',
        subtitle: '4.15M M☉ SMBH · Relativistic S-Stars · Accretion Disk',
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
        subtitle: 'Irregular Satellite Galaxy Orbiting Milky Way',
        origin: { x: -3200, y: -2600, z: -5200 }, radius: 1500, tiltX: 0.45, tiltZ: -0.3,
        arms: 1, starCount: 3200, coreColor: '#fde68a', armColor: '#93c5fd', knotColor: '#ec4899',
        kind: 'irregular', spinSpeed: 0.0025, phase: 0.3,
      },
      {
        id: 'smc', name: 'Small Magellanic Cloud',
        subtitle: 'Dwarf Irregular Companion to Milky Way',
        origin: { x: -4900, y: -3400, z: -3800 }, radius: 950, tiltX: -0.25, tiltZ: 0.5,
        arms: 1, starCount: 1900, coreColor: '#fef3c7', armColor: '#bae6fd', knotColor: '#f472b6',
        kind: 'irregular', spinSpeed: 0.002, phase: 1.1,
      },
      {
        id: 'andromeda_m31', name: 'Andromeda Galaxy (M31)',
        subtitle: 'Largest Local Group Spiral · 2.5 Mly Away',
        origin: { x: 8200, y: 3100, z: -15800 }, radius: 7000, tiltX: -0.68, tiltZ: 0.42,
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
        subtitle: 'Third-Largest Local Group Spiral',
        origin: { x: -9200, y: 4200, z: -17500 }, radius: 3300, tiltX: 0.55, tiltZ: -0.35,
        arms: 3, starCount: 5200, coreColor: '#fde68a', armColor: '#7dd3fc', knotColor: '#f472b6',
        kind: 'spiral', spinSpeed: 0.0055, phase: 2.1,
      },
      {
        id: 'whirlpool_m51', name: 'Whirlpool Galaxy (M51)',
        subtitle: 'Grand-Design Interacting Spiral + Companion',
        origin: { x: 15800, y: -5600, z: -6400 }, radius: 4200, tiltX: 0.35, tiltZ: 0.65,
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
        subtitle: 'Unbarred Spiral with Prominent Dust Halo',
        origin: { x: 15400, y: -2600, z: 12600 }, radius: 4100, tiltX: 1.38, tiltZ: -0.22,
        arms: 2, starCount: 4500, coreColor: '#ffedc2', armColor: '#cbd5e1', knotColor: '#fda4af',
        kind: 'spiral', spinSpeed: 0.0028, phase: 0.8,
      },
      {
        id: 'ngc1300', name: 'NGC 1300',
        subtitle: 'Classic Barred Spiral Galaxy',
        origin: { x: -1400, y: 12800, z: 13200 }, radius: 4400, tiltX: -0.45, tiltZ: 0.15,
        arms: 2, starCount: 4800, coreColor: '#fde68a', armColor: '#8cbcff', knotColor: '#e879a9',
        kind: 'barred_spiral', spinSpeed: 0.0035, phase: 2.6,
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
        subtitle: 'First Identified Quasar · Blazing Relativistic Beam',
        origin: { x: -13800, y: 5400, z: -21400 }, radius: 195, color: '#bae6fd',
      },
      {
        id: 'abell_2218', name: 'Abell 2218 (Einstein Ring)', kind: 'einstein_cluster',
        subtitle: 'Massive Galaxy Cluster Warping Background Galaxies Into Arcs',
        origin: { x: 3200, y: -8800, z: -23800 }, radius: 1400, color: '#7dd3fc',
      },
    ];

    // Snap ALL regions, nebulae, clusters, galaxies, and exotic wonders to TRUE J2000 Galactic sky directions!
    for (const r of this.regions) {
      if (r.id !== 'solar_system') r.origin = realPos(r.id, r.origin);
    }
    for (const n of this.nebulae) n.origin = realPos(n.id, n.origin);
    for (const c of this.clusters) c.origin = realPos(c.id, c.origin);
    for (const g of this.galaxies) {
      if (g.id === 'milky_way_galaxy') {
        g.origin = realPos('sgr_a', g.origin);
      } else {
        g.origin = realPos(g.id, g.origin);
      }
    }
    for (const ex of this.exotics) ex.origin = realPos(ex.id, ex.origin);

    // Initialize Solar System planets to TODAY'S real NASA/JPL J2000 ephemeris positions!
    this.setSolarSystemDate(new Date());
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
    // Synodic lunar phase relative to J2000 reference New Moon (2000-01-06T18:14:00Z)
    const refNewMoonMs = Date.UTC(2000, 0, 6, 18, 14, 0);
    const synodicDays = 29.530588853;
    const daysSince = (date.getTime() - refNewMoonMs) / 86400000;
    const phaseFrac = ((daysSince % synodicDays) + synodicDays) % synodicDays / synodicDays;
    this.lunarPhaseOffsetRad = phaseFrac * Math.PI * 2;

    for (const b of solar.world.bodies) {
      const el = JPL_J2000_PLANETS[b.id];
      if (!el) continue;
      const sv = computePlanetStateJ2000(el, date, sun.mass);
      b.x = sv.x; b.y = sv.y; b.z = sv.z;
      b.vx = sv.vx; b.vy = sv.vy; b.vz = sv.vz;
      b.trail = [];
    }

    this.syncMoonToEarth();
    if (moon) moon.trail = [];
    solar.world.resetEnergyBaseline();
  }

  /** Keep the Moon strictly bound in Earth-centered 27.32166-day orbit with real 5.145° inclination & phase */
  private syncMoonToEarth(): void {
    const solar = this.getRegion('solar_system');
    if (!solar) return;
    const sun = solar.world.bodies.find((b) => b.id === 'sun');
    const earth = solar.world.bodies.find((b) => b.id === 'earth');
    const moon = solar.world.bodies.find((b) => b.id === 'moon');
    if (!sun || !earth || !moon) return;

    // Angle from Sun -> Earth so lunar phase 0 (New Moon) sits strictly BETWEEN Sun and Earth!
    const sunToEarthAngle = Math.atan2(earth.z - sun.z, earth.x - sun.x);
    const siderealPeriodYr = 27.321661 / 365.25;
    const orbitalAngle =
      sunToEarthAngle + Math.PI + this.lunarPhaseOffsetRad + (solar.world.simTime / siderealPeriodYr) * Math.PI * 2;

    // Scaled visual orbit (0.165 AU = 0.74 scene units, safely outside Earth's 0.28 radius!)
    const rVisAu = 0.165;
    const inc = 5.145 * (Math.PI / 180);
    const ox = Math.cos(orbitalAngle) * rVisAu;
    const ozFlat = Math.sin(orbitalAngle) * rVisAu;
    const oy = ozFlat * Math.sin(inc);
    const oz = ozFlat * Math.cos(inc);

    const omega = (2 * Math.PI) / siderealPeriodYr;
    moon.x = earth.x + ox;
    moon.y = earth.y + oy;
    moon.z = earth.z + oz;
    moon.vx = earth.vx - Math.sin(orbitalAngle) * rVisAu * omega;
    moon.vy = earth.vy + Math.cos(orbitalAngle) * rVisAu * Math.sin(inc) * omega;
    moon.vz = earth.vz + Math.cos(orbitalAngle) * rVisAu * Math.cos(inc) * omega;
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
    if (this.globalPaused) return;
    for (const region of this.regions) {
      const w = region.world;
      const baseDt = (w as SimulationWorld & { baseDt?: number }).baseDt ?? w.config.dt;
      w.config.dt = baseDt * this.globalSpeedMult;
      w.config.timeDirection = this.globalTimeDir;
      w.config.paused = false;
      w.stepFrame();
    }
    // Enforce true Earth-bound hierarchical Moon orbit after N-body step!
    this.syncMoonToEarth();
    for (const g of this.galaxies) {
      g.phase += g.spinSpeed * dtReal * this.globalSpeedMult * this.globalTimeDir;
    }
  }

  public resetAll(): void {
    const prev = this.activeRegionId;
    this.buildUnifiedCosmos();
    this.activeRegionId = prev;
    this.globalPaused = false;
    this.globalTimeDir = 1;
    this.globalSpeedMult = 1.0;
  }
}
