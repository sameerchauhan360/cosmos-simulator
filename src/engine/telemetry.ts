import type { Body, OrbitalElements, SimulationConfig, SystemTelemetry } from './types.ts';
import { getG } from './units.ts';

/**
 * Compute total kinetic energy, potential energy, angular momentum,
 * virial ratio (2T / |U|), and relative energy drift for massive bodies.
 */
export function computeTelemetry(
  bodies: Body[],
  config: SimulationConfig,
  simTime: number,
  prevTelemetry: SystemTelemetry,
): SystemTelemetry {
  const G = getG(config.units);
  const eps2 = config.softening * config.softening;
  const massive = bodies.filter((b) => b.alive && !b.isTestParticle && b.mass > 0);

  let kinetic = 0;
  let potential = 0;
  let lx = 0;
  let ly = 0;
  let lz = 0;

  for (let i = 0; i < massive.length; i++) {
    const b = massive[i];
    const v2 = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz;
    kinetic += 0.5 * b.mass * v2;

    lx += b.mass * (b.y * b.vz - b.z * b.vy);
    ly += b.mass * (b.z * b.vx - b.x * b.vz);
    lz += b.mass * (b.x * b.vy - b.y * b.vx);

    for (let j = i + 1; j < massive.length; j++) {
      const bj = massive[j];
      const dx = bj.x - b.x;
      const dy = bj.y - b.y;
      const dz = bj.z - b.z;
      const r = Math.sqrt(dx * dx + dy * dy + dz * dz + eps2);
      potential -= (G * b.mass * bj.mass) / r;
    }
  }

  const totalEnergy = kinetic + potential;
  const initialEnergy =
    prevTelemetry.initialEnergy === null && massive.length > 1
      ? totalEnergy
      : prevTelemetry.initialEnergy;

  const denom = initialEnergy !== null && Math.abs(initialEnergy) > 1e-20 ? Math.abs(initialEnergy) : 1;
  const relativeEnergyDrift =
    initialEnergy !== null ? Math.abs(totalEnergy - initialEnergy) / denom : 0;

  const virialRatio = Math.abs(potential) > 1e-20 ? (2 * kinetic) / Math.abs(potential) : 0;
  const angularMomentumMag = Math.sqrt(lx * lx + ly * ly + lz * lz);

  const history = prevTelemetry.energyHistory.slice(-119);
  history.push(relativeEnergyDrift);

  return {
    simTime,
    kineticEnergy: kinetic,
    potentialEnergy: potential,
    totalEnergy,
    initialEnergy,
    relativeEnergyDrift,
    angularMomentumMag,
    virialRatio,
    bodyCount: bodies.filter((b) => b.alive).length,
    massiveCount: massive.length,
    energyHistory: history,
  };
}

/**
 * Compute osculating Keplerian orbital elements for a body relative to its primary
 * (or the most massive body in the system if primaryId is unset).
 */
export function computeOrbitalElements(
  body: Body,
  bodies: Body[],
  config: SimulationConfig,
): OrbitalElements | null {
  let primary: Body | undefined;
  if (body.primaryId) {
    primary = bodies.find((b) => b.alive && b.id === body.primaryId && b.id !== body.id);
  }
  if (!primary) {
    let maxMass = -1;
    for (const candidate of bodies) {
      if (!candidate.alive || candidate.id === body.id || candidate.isTestParticle) continue;
      if (candidate.mass > maxMass) {
        maxMass = candidate.mass;
        primary = candidate;
      }
    }
  }
  if (!primary || primary.mass <= 0) return null;

  const G = getG(config.units);
  const mu = G * (primary.mass + (body.isTestParticle ? 0 : body.mass));

  const rx = body.x - primary.x;
  const ry = body.y - primary.y;
  const rz = body.z - primary.z;
  const r = Math.sqrt(rx * rx + ry * ry + rz * rz);
  if (r < 1e-12) return null;

  const vx = body.vx - primary.vx;
  const vy = body.vy - primary.vy;
  const vz = body.vz - primary.vz;
  const v2 = vx * vx + vy * vy + vz * vz;
  const speed = Math.sqrt(v2);

  // Specific angular momentum vector h = r x v
  const hx = ry * vz - rz * vy;
  const hy = rz * vx - rx * vz;
  const hz = rx * vy - ry * vx;
  const h = Math.sqrt(hx * hx + hy * hy + hz * hz);

  // Inclination relative to XZ ecliptic plane (Y is up in Three.js)
  const cosInc = h > 1e-15 ? Math.max(-1, Math.min(1, hy / h)) : 1;
  const inclinationDeg = (Math.acos(cosInc) * 180) / Math.PI;

  // Specific orbital energy eps = v^2 / 2 - mu / r
  const eps = 0.5 * v2 - mu / r;
  const bound = eps < 0;

  // Eccentricity vector: e = ((v x h) / mu) - (r / |r|)
  const vxhx = vy * hz - vz * hy;
  const vxhy = vz * hx - vx * hz;
  const vxhz = vx * hy - vy * hx;
  const ex = vxhx / mu - rx / r;
  const ey = vxhy / mu - ry / r;
  const ez = vxhz / mu - rz / r;
  const eccentricity = Math.sqrt(ex * ex + ey * ey + ez * ez);

  const semiMajorAxis = bound ? -mu / (2 * eps) : Infinity;
  const periodSim =
    bound && semiMajorAxis > 0
      ? 2 * Math.PI * Math.sqrt(Math.pow(semiMajorAxis, 3) / mu)
      : Infinity;

  const periapsis = bound ? semiMajorAxis * (1 - eccentricity) : (h * h) / (mu * (1 + eccentricity));
  const apoapsis = bound ? semiMajorAxis * (1 + eccentricity) : Infinity;
  const escapeVelocitySim = Math.sqrt((2 * mu) / r);

  // Rigid/fluid Roche limit approximation: d ~ 2.44 * R_primary * (M_primary / M_body)^(1/3)
  const massRatio = body.mass > 0 ? primary.mass / body.mass : 1e6;
  const rocheLimitSim = 2.44 * primary.physicalRadius * Math.cbrt(Math.min(massRatio, 1e9));
  const hillRadiusSim =
    bound && body.mass > 0
      ? semiMajorAxis * (1 - eccentricity) * Math.cbrt(body.mass / (3 * primary.mass))
      : 0;

  return {
    primaryName: primary.name,
    distance: r,
    speed,
    semiMajorAxis,
    eccentricity,
    inclinationDeg,
    periodSim,
    periapsis,
    apoapsis,
    escapeVelocitySim,
    rocheLimitSim,
    hillRadiusSim,
    bound,
  };
}

/**
 * Compute galactic rotation curve v(r) from current test particles & massive bodies
 * plus theoretical Keplerian (baryonic-only) vs NFW+Baryonic reference curves.
 */
export function computeGalacticRotationCurve(
  bodies: Body[],
  config: SimulationConfig,
): { radii: number[]; measuredKms: number[]; keplerKms: number[] } {
  const smbh = bodies.find((b) => b.alive && (b.kind === 'smbh' || b.kind === 'black_hole'));
  if (!smbh) return { radii: [], measuredKms: [], keplerKms: [] };

  const G = getG(config.units);
  const toKms = config.units === 'kpc_myr_msun' ? 977.79222168 : 4.74047;
  const bins = 12;
  const maxR = 24;
  const sums = new Float64Array(bins);
  const counts = new Uint32Array(bins);

  // Total baryonic mass inside disk
  const baryonicBodies = bodies.filter((b) => b.alive && !b.isTestParticle);
  let totalBaryonic = 0;
  for (const b of baryonicBodies) totalBaryonic += b.mass;

  for (const b of bodies) {
    if (!b.alive || b.id === smbh.id) continue;
    const dx = b.x - smbh.x;
    const dy = b.y - smbh.y;
    const dz = b.z - smbh.z;
    const r = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const bin = Math.floor((r / maxR) * bins);
    if (bin >= 0 && bin < bins) {
      const dvx = b.vx - smbh.vx;
      const dvy = b.vy - smbh.vy;
      const dvz = b.vz - smbh.vz;
      const v = Math.sqrt(dvx * dvx + dvy * dvy + dvz * dvz);
      sums[bin] += v * toKms;
      counts[bin]++;
    }
  }

  const radii: number[] = [];
  const measuredKms: number[] = [];
  const keplerKms: number[] = [];

  for (let i = 0; i < bins; i++) {
    const rMid = ((i + 0.5) / bins) * maxR;
    radii.push(rMid);
    measuredKms.push(counts[i] > 0 ? sums[i] / counts[i] : 0);
    // Keplerian point-mass dropoff for central + bulge mass
    const vKep = Math.sqrt((G * Math.max(totalBaryonic, 1e10)) / Math.max(rMid, 0.5)) * toKms;
    keplerKms.push(vKep);
  }

  return { radii, measuredKms, keplerKms };
}
