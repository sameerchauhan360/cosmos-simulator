import type { UnitSystem } from './units.ts';

export type IntegratorType = 'yoshida4' | 'verlet' | 'rk4';

export type CollisionMode = 'disrupt' | 'merge' | 'elastic' | 'none';

export type ScalePresetId =
  | 'solar_system'
  | 'black_hole_lab'
  | 'milky_way'
  | 'galaxy_collision'
  | 'trappist1'
  | 'binary_stars'
  | 'stellar_evolution'
  | 'sandbox';

export type BodyKind =
  | 'planet'
  | 'gas_giant'
  | 'dwarf_planet'
  | 'moon'
  | 'asteroid'
  | 'comet'
  | 'star'
  | 'red_giant'
  | 'white_dwarf'
  | 'neutron_star'
  | 'black_hole'
  | 'smbh'
  | 'galaxy_particle';

export type EvolutionStage =
  | 'substellar'
  | 'protostar'
  | 'main_sequence'
  | 'red_giant'
  | 'white_dwarf'
  | 'neutron_star'
  | 'black_hole';

export interface DarkMatterHaloConfig {
  enabled: boolean;
  /** Virial / halo characteristic mass in M_sun */
  haloMassMsun: number;
  /** NFW / Pseudo-isothermal scale radius in kpc */
  scaleRadiusKpc: number;
  /** Center body ID that anchors this halo (e.g. SMBH) */
  anchorBodyId?: string;
}

export interface Body {
  id: string;
  name: string;
  kind: BodyKind;
  description?: string;
  /** Simulation position (AU or kpc) */
  x: number;
  y: number;
  z: number;
  /** Simulation velocity (AU/yr or kpc/Myr) */
  vx: number;
  vy: number;
  vz: number;
  /** Cached acceleration */
  ax: number;
  ay: number;
  az: number;
  /** Mass in M_sun */
  mass: number;
  /** Initial stellar mass in M_sun (used for evolution tracks) */
  initialMass: number;
  /** Physical radius in simulation units */
  physicalRadius: number;
  /** Visual render radius in scene units (scaled for visibility) */
  visualRadius: number;
  /** Base hex color */
  color: string;
  /** Ring properties (e.g. Saturn) */
  hasRings?: boolean;
  ringColor?: string;
  ringInner?: number;
  ringOuter?: number;
  /** Axial tilt in radians */
  obliquity?: number;
  /** Stellar properties */
  temperatureK?: number;
  luminosityLsun?: number;
  spectralClass?: string;
  evolutionStage?: EvolutionStage;
  /** Age in years (for au_yr_msun) or Myr (for kpc_myr_msun) */
  ageYr: number;
  /** Main sequence lifetime in years */
  mainSeqLifetimeYr?: number;
  /** Whether body is massless test particle (only feels gravity from massive bodies, huge speed boost for galactic disks/asteroid belts) */
  isTestParticle?: boolean;
  /** Trail history (ring buffer flattened or array of xyz) */
  trail: number[];
  /** Parent body ID for orbital elements calculation */
  primaryId?: string;
  /** Whether this body hosts a dark matter halo (galactic scale) */
  halo?: DarkMatterHaloConfig;
  /** Supernova visual burst timer (seconds remaining in UI effect) */
  supernovaTimer?: number;
  /** Accretion flare intensity (0..1+) when BH consumes matter */
  accretionFlare?: number;
  /** Alive flag */
  alive: boolean;
}

export interface SimulationConfig {
  units: UnitSystem;
  integrator: IntegratorType;
  collisionMode: CollisionMode;
  /** Post-Newtonian 1PN relativistic correction */
  relativistic1PN: boolean;
  /** Softening length in simulation units to avoid 1/r^2 singularity */
  softening: number;
  /** Time step per physics substep (years or Myr) */
  dt: number;
  /** Substeps per animation frame */
  substeps: number;
  /** Enable dark matter halo potential in galactic mode */
  darkMatterEnabled: boolean;
  /** Enable stellar evolution aging */
  stellarEvolutionEnabled: boolean;
  /** Multiplier for stellar aging rate so users can watch stars evolve in seconds */
  stellarEvolutionRate: number;
  /** Visual scene scale factor: 1 sim length unit -> scene units */
  sceneScale: number;
  /** Paused state */
  paused: boolean;
  /** Time direction (+1 or -1) */
  timeDirection: 1 | -1;
}

export interface OrbitalElements {
  primaryName: string;
  distance: number;
  speed: number;
  semiMajorAxis: number;
  eccentricity: number;
  inclinationDeg: number;
  periodSim: number;
  periapsis: number;
  apoapsis: number;
  escapeVelocitySim: number;
  rocheLimitSim: number;
  hillRadiusSim: number;
  bound: boolean;
}

export interface SystemTelemetry {
  simTime: number;
  kineticEnergy: number;
  potentialEnergy: number;
  totalEnergy: number;
  initialEnergy: number | null;
  relativeEnergyDrift: number;
  angularMomentumMag: number;
  virialRatio: number;
  bodyCount: number;
  massiveCount: number;
  energyHistory: number[];
}

export interface SimEvent {
  time: number;
  type: 'merger' | 'tidal_disruption' | 'horizon_capture' | 'supernova' | 'remnant';
  message: string;
}
