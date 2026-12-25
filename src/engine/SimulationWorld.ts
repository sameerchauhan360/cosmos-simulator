import { computeAccelerations, resolveCollisions, stepIntegrator } from './integrator.ts';
import { computeMainSequenceProps, stepStellarEvolution } from './stellarPhysics.ts';
import { computeTelemetry } from './telemetry.ts';
import type {
  Body,
  BodyKind,
  ScalePresetId,
  SimEvent,
  SimulationConfig,
  SystemTelemetry,
} from './types.ts';
import { ASTRO, getG, schwarzschildRadiusSim } from './units.ts';

let nextBodyUid = 1;
export function genBodyId(prefix = 'body'): string {
  return `${prefix}_${nextBodyUid++}`;
}

export class SimulationWorld {
  public bodies: Body[] = [];
  public config: SimulationConfig;
  public telemetry: SystemTelemetry;
  public events: SimEvent[] = [];
  public simTime = 0;
  public activePreset: ScalePresetId = 'solar_system';
  public maxTrailPoints = 180;
  private trailSampleCounter = 0;

  constructor(initialConfig?: Partial<SimulationConfig>) {
    this.config = {
      units: 'au_yr_msun',
      integrator: 'yoshida4',
      collisionMode: 'disrupt',
      relativistic1PN: false,
      softening: 1e-4,
      dt: 0.002,
      substeps: 4,
      darkMatterEnabled: true,
      stellarEvolutionEnabled: false,
      stellarEvolutionRate: 1e8,
      sceneScale: 10,
      paused: false,
      timeDirection: 1,
      ...initialConfig,
    };

    this.telemetry = {
      simTime: 0,
      kineticEnergy: 0,
      potentialEnergy: 0,
      totalEnergy: 0,
      initialEnergy: null,
      relativeEnergyDrift: 0,
      angularMomentumMag: 0,
      virialRatio: 0,
      bodyCount: 0,
      massiveCount: 0,
      energyHistory: [],
    };
  }

  public loadBodies(bodies: Body[], configPatch: Partial<SimulationConfig>, presetId: ScalePresetId): void {
    this.bodies = bodies;
    Object.assign(this.config, configPatch);
    this.activePreset = presetId;
    this.simTime = 0;
    this.events = [];
    this.trailSampleCounter = 0;
    this.telemetry = {
      simTime: 0,
      kineticEnergy: 0,
      potentialEnergy: 0,
      totalEnergy: 0,
      initialEnergy: null,
      relativeEnergyDrift: 0,
      angularMomentumMag: 0,
      virialRatio: 0,
      bodyCount: bodies.length,
      massiveCount: bodies.filter((b) => !b.isTestParticle).length,
      energyHistory: [],
    };

    computeAccelerations(this.bodies, this.config);
    this.telemetry = computeTelemetry(this.bodies, this.config, 0, this.telemetry);
  }

  public stepFrame(): void {
    // Decay visual timers even when paused? Only decay when running so pause freezes everything cleanly
    if (this.config.paused) return;

    const requestedTotalDt = this.config.dt * this.config.timeDirection * Math.max(1, this.config.substeps);
    // Safety cap per substep so inner planets (Mercury P = 0.24 yr) NEVER explode or get ejected at high time warp!
    // Max safe step ~0.0035 yr (~1.3 days -> ~69 steps per Mercury orbit!).
    const maxSafeSubDt = this.config.units === 'au_yr_msun' ? 0.0035 : 0.8;
    const minSubsteps = Math.max(1, this.config.substeps);
    const neededSubsteps = Math.ceil(Math.abs(requestedTotalDt) / maxSafeSubDt);
    // Cap total substeps per animation frame at 32 so frame rate stays silky smooth while remaining rock-solid!
    const substeps = Math.min(32, Math.max(minSubsteps, neededSubsteps));
    const maxTotalPerFrame = substeps * maxSafeSubDt;
    const clampedTotalDt = Math.sign(requestedTotalDt) * Math.min(Math.abs(requestedTotalDt), maxTotalPerFrame);
    const dt = clampedTotalDt / substeps;

    for (let s = 0; s < substeps; s++) {
      stepIntegrator(this.bodies, this.config, dt);
      this.simTime += dt;
      resolveCollisions(this.bodies, this.config, this.simTime, this.events);

      if (this.config.stellarEvolutionEnabled && this.config.units === 'au_yr_msun') {
        const deltaAge = Math.abs(dt) * this.config.stellarEvolutionRate;
        for (let i = 0; i < this.bodies.length; i++) {
          const b = this.bodies[i];
          if (b.alive && (b.kind === 'star' || b.kind === 'red_giant')) {
            stepStellarEvolution(b, deltaAge, this.simTime, this.events);
          }
        }
      }
    }

    // Decay supernova / accretion flare visual timers
    for (let i = 0; i < this.bodies.length; i++) {
      const b = this.bodies[i];
      if (!b.alive) continue;
      if (b.supernovaTimer && b.supernovaTimer > 0) {
        b.supernovaTimer = Math.max(0, b.supernovaTimer - 0.016);
      }
      if (b.accretionFlare && b.accretionFlare > 0) {
        b.accretionFlare = Math.max(0, b.accretionFlare - 0.008);
      }
    }

    // Prune dead bodies periodically if needed (keep reference safety by filtering)
    if (this.bodies.some((b) => !b.alive)) {
      this.bodies = this.bodies.filter((b) => b.alive);
    }

    // Sample orbital trails
    this.trailSampleCounter++;
    if (this.trailSampleCounter % 2 === 0) {
      for (let i = 0; i < this.bodies.length; i++) {
        const b = this.bodies[i];
        if (b.isTestParticle) continue;
        b.trail.push(b.x, b.y, b.z);
        if (b.trail.length > this.maxTrailPoints * 3) {
          b.trail.splice(0, 3);
        }
      }
    }

    this.telemetry = computeTelemetry(this.bodies, this.config, this.simTime, this.telemetry);
    if (this.events.length > 40) {
      this.events.splice(0, this.events.length - 40);
    }
  }

  /**
   * Reset baseline energy reference (useful after user spawns or edits a body).
   */
  public resetEnergyBaseline(): void {
    this.telemetry.initialEnergy = null;
    this.telemetry.energyHistory = [];
    this.telemetry = computeTelemetry(this.bodies, this.config, this.simTime, this.telemetry);
  }

  /**
   * Create and add a new body at simulation coordinates (x, y, z) with optional
   * auto-circular orbital velocity around the dominant massive body.
   */
  public spawnBody(params: {
    name: string;
    kind: BodyKind;
    massMsun: number;
    x: number;
    y: number;
    z: number;
    vx?: number;
    vy?: number;
    vz?: number;
    autoCircularOrbit?: boolean;
    color?: string;
    visualRadius?: number;
  }): Body {
    const isStar = params.kind === 'star' || params.kind === 'red_giant';
    const isBH = params.kind === 'black_hole' || params.kind === 'smbh';

    let color = params.color ?? '#7dd3fc';
    let tempK: number | undefined;
    let lum: number | undefined;
    let spectral: string | undefined;
    let mainSeqLife: number | undefined;
    let physRadius = 0.0001;
    let visRadius = params.visualRadius ?? 0.22;

    if (isStar) {
      const props = computeMainSequenceProps(params.massMsun);
      color = params.color ?? props.color;
      tempK = props.temperatureK;
      lum = props.luminosityLsun;
      spectral = props.spectralClass;
      mainSeqLife = props.mainSeqLifetimeYr;
      physRadius = props.radiusRsun * ASTRO.R_SUN_AU;
      visRadius = params.visualRadius ?? Math.max(0.26, Math.min(1.1, 0.28 + Math.log10(Math.max(params.massMsun, 0.1) + 1) * 0.45));
    } else if (isBH) {
      color = '#050508';
      spectral = 'BH (Event Horizon)';
      physRadius = schwarzschildRadiusSim(params.massMsun, this.config.units);
      visRadius = params.visualRadius ?? Math.max(0.28, Math.min(1.2, 0.24 + Math.log10(Math.max(params.massMsun, 1)) * 0.14));
    } else if (params.kind === 'white_dwarf') {
      color = '#d9eeff';
      tempK = 26000;
      lum = 0.04;
      spectral = 'DA (White Dwarf)';
      physRadius = 0.012 * ASTRO.R_SUN_AU;
      visRadius = params.visualRadius ?? 0.16;
    } else if (params.kind === 'neutron_star') {
      color = '#7ae6ff';
      tempK = 550000;
      lum = 0.18;
      spectral = 'NS (Pulsar)';
      physRadius = 1e-7;
      visRadius = params.visualRadius ?? 0.13;
    } else if (params.kind === 'gas_giant') {
      color = params.color ?? '#e5b887';
      physRadius = 11 * ASTRO.R_EARTH_AU;
      visRadius = params.visualRadius ?? 0.24;
    } else {
      color = params.color ?? '#5da8ff';
      physRadius = ASTRO.R_EARTH_AU;
      visRadius = params.visualRadius ?? 0.14;
    }

    let vx = params.vx ?? 0;
    let vy = params.vy ?? 0;
    let vz = params.vz ?? 0;
    let primaryId: string | undefined;

    if (params.autoCircularOrbit && this.bodies.length > 0) {
      // Orbit around most massive body
      let dominant = this.bodies[0];
      for (const b of this.bodies) {
        if (b.alive && !b.isTestParticle && b.mass > dominant.mass) {
          dominant = b;
        }
      }
      primaryId = dominant.id;
      const dx = params.x - dominant.x;
      const dy = params.y - dominant.y;
      const dz = params.z - dominant.z;
      const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (r > 1e-5) {
        const G = getG(this.config.units);
        const vCirc = Math.sqrt((G * (dominant.mass + params.massMsun)) / r);
        // Prograde counter-clockwise tangent in XZ plane (-z, 0, x) or (+z, 0, -x)
        const rPlanar = Math.sqrt(dx * dx + dz * dz) || 1;
        vx = dominant.vx + (dz / rPlanar) * vCirc;
        vy = dominant.vy;
        vz = dominant.vz - (dx / rPlanar) * vCirc;
      }
    }

    const body: Body = {
      id: genBodyId(params.kind),
      name: params.name,
      kind: params.kind,
      x: params.x,
      y: params.y,
      z: params.z,
      vx,
      vy,
      vz,
      ax: 0,
      ay: 0,
      az: 0,
      mass: params.massMsun,
      initialMass: params.massMsun,
      physicalRadius: physRadius,
      visualRadius: visRadius,
      color,
      temperatureK: tempK,
      luminosityLsun: lum,
      spectralClass: spectral,
      evolutionStage: isBH
        ? 'black_hole'
        : params.kind === 'neutron_star'
          ? 'neutron_star'
          : params.kind === 'white_dwarf'
            ? 'white_dwarf'
            : isStar
              ? 'main_sequence'
              : 'substellar',
      ageYr: 0,
      mainSeqLifetimeYr: mainSeqLife,
      trail: [],
      primaryId,
      alive: true,
    };

    this.bodies.push(body);
    computeAccelerations(this.bodies, this.config);
    this.resetEnergyBaseline();
    return body;
  }
}
