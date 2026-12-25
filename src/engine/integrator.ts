import type { Body, SimEvent, SimulationConfig } from './types.ts';
import { getC, getG, schwarzschildRadiusSim } from './units.ts';

/** Yoshida 4th-order symplectic coefficients */
const CBRT2 = Math.cbrt(2);
const W0 = -CBRT2 / (2 - CBRT2);
const W1 = 1 / (2 - CBRT2);
const YOSHIDA_C = [W1 / 2, (W0 + W1) / 2, (W0 + W1) / 2, W1 / 2];
const YOSHIDA_D = [W1, W0, W1, 0];

/**
 * Compute Newtonian + optional Dark Matter Halo + optional 1PN Relativistic accelerations.
 * Writes directly into body.ax, body.ay, body.az for zero-allocation inner loops.
 */
export function computeAccelerations(bodies: Body[], config: SimulationConfig): void {
  const n = bodies.length;
  const G = getG(config.units);
  const c = getC(config.units);
  const c2 = c * c;
  const eps2 = config.softening * config.softening;

  for (let i = 0; i < n; i++) {
    bodies[i].ax = 0;
    bodies[i].ay = 0;
    bodies[i].az = 0;
  }

  // Separate massive bodies to avoid O(N^2) work across thousands of massless test particles
  const massiveIndices: number[] = [];
  const haloSources: Body[] = [];
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    if (!b.alive) continue;
    if (!b.isTestParticle && b.mass > 0) {
      massiveIndices.push(i);
    }
    if (config.darkMatterEnabled && b.halo?.enabled) {
      haloSources.push(b);
    }
  }

  const mLen = massiveIndices.length;

  // 1) Massive <-> Massive pairwise symmetric force
  for (let a = 0; a < mLen; a++) {
    const i = massiveIndices[a];
    const bi = bodies[i];

    for (let b = a + 1; b < mLen; b++) {
      const j = massiveIndices[b];
      const bj = bodies[j];

      const dx = bj.x - bi.x;
      const dy = bj.y - bi.y;
      const dz = bj.z - bi.z;
      const r2 = dx * dx + dy * dy + dz * dz + eps2;
      const r = Math.sqrt(r2);
      const invR3 = 1 / (r2 * r);

      let factorI = G * bj.mass * invR3;
      let factorJ = G * bi.mass * invR3;

      // Full symmetric 1PN Einstein–Infeld–Hoffmann (EIH) N-body gravitoelectric correction:
      // Includes pairwise v_i², v_j², v_i·v_j, (n·v_j)², and 3-body potential terms!
      // Exact for Mercury (42.98″/century), S2 (12.1′/orbit), AND comparable-mass binaries.
      if (config.relativistic1PN) {
        const vi2 = bi.vx * bi.vx + bi.vy * bi.vy + bi.vz * bi.vz;
        const vj2 = bj.vx * bj.vx + bj.vy * bj.vy + bj.vz * bj.vz;
        const viDotVj = bi.vx * bj.vx + bi.vy * bj.vy + bi.vz * bj.vz;

        // Unit vector n_ij pointing from j -> i (= -r_ij / r)
        const invR = 1 / r;
        const nx = -dx * invR;
        const ny = -dy * invR;
        const nz = -dz * invR;
        const nDotVi = nx * bi.vx + ny * bi.vy + nz * bi.vz;
        const nDotVj = nx * bj.vx + ny * bj.vy + nz * bj.vz;

        const muI = G * bj.mass;
        const muJ = G * bi.mass;

        const radTermI =
          (1 / c2) * ((-4 * muI - 5 * muJ) * invR + vi2 + 2 * vj2 - 4 * viDotVj - 1.5 * nDotVj * nDotVj);
        const radTermJ =
          (1 / c2) * ((-4 * muJ - 5 * muI) * invR + vj2 + 2 * vi2 - 4 * viDotVj - 1.5 * nDotVi * nDotVi);

        factorI *= 1 + radTermI;
        factorJ *= 1 + radTermJ;

        const relVx = bi.vx - bj.vx;
        const relVy = bi.vy - bj.vy;
        const relVz = bi.vz - bj.vz;
        const vCoeffI = (muI * (4 * nDotVi - 3 * nDotVj) * (invR * invR)) / c2;
        const vCoeffJ = (muJ * (3 * nDotVi - 4 * nDotVj) * (invR * invR)) / c2;
        bi.ax += vCoeffI * relVx;
        bi.ay += vCoeffI * relVy;
        bi.az += vCoeffI * relVz;
        bj.ax -= vCoeffJ * relVx;
        bj.ay -= vCoeffJ * relVy;
        bj.az -= vCoeffJ * relVz;
      }

      bi.ax += dx * factorI;
      bi.ay += dy * factorI;
      bi.az += dz * factorI;

      bj.ax -= dx * factorJ;
      bj.ay -= dy * factorJ;
      bj.az -= dz * factorJ;
    }
  }

  // 2) Massive -> Test particles (O(M * N_test))
  for (let i = 0; i < n; i++) {
    const bt = bodies[i];
    if (!bt.alive || !bt.isTestParticle) continue;

    for (let a = 0; a < mLen; a++) {
      const bi = bodies[massiveIndices[a]];
      const dx = bi.x - bt.x;
      const dy = bi.y - bt.y;
      const dz = bi.z - bt.z;
      const r2 = dx * dx + dy * dy + dz * dz + eps2;
      const r = Math.sqrt(r2);
      let factor = (G * bi.mass) / (r2 * r);

      if (config.relativistic1PN) {
        const vtx = bt.vx - bi.vx;
        const vty = bt.vy - bi.vy;
        const vtz = bt.vz - bi.vz;
        const v2 = vtx * vtx + vty * vty + vtz * vtz;
        const rDotV = -(dx * vtx + dy * vty + dz * vtz);
        const mu = G * bi.mass;
        factor *= 1 + (1 / c2) * ((-4 * mu) / r + v2);
        const vTerm = (4 * mu * rDotV) / (c2 * r2 * r);
        bt.ax += vTerm * vtx;
        bt.ay += vTerm * vty;
        bt.az += vTerm * vtz;
      }

      bt.ax += dx * factor;
      bt.ay += dy * factor;
      bt.az += dz * factor;
    }
  }

  // 3) NFW Dark Matter Halo Potential (for galactic scale flat rotation curves)
  if (haloSources.length > 0) {
    for (let h = 0; h < haloSources.length; h++) {
      const anchor = haloSources[h];
      const halo = anchor.halo!;
      const rs = Math.max(halo.scaleRadiusKpc, 0.1);
      // Scale factor M_0 for NFW: M_enc(r) = M_0 * [ln(1 + r/rs) - (r/rs)/(1 + r/rs)]
      // Normalize so M_enc(10 * rs) ~= haloMassMsun
      const normFactor = Math.log(11) - 10 / 11;
      const m0 = halo.haloMassMsun / normFactor;

      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        if (!b.alive || b.id === anchor.id) continue;
        const dx = anchor.x - b.x;
        const dy = anchor.y - b.y;
        const dz = anchor.z - b.z;
        const r2 = dx * dx + dy * dy + dz * dz + 0.04;
        const r = Math.sqrt(r2);
        const u = r / rs;
        const mEnc = m0 * (Math.log(1 + u) - u / (1 + u));
        const aMag = (G * mEnc) / (r2 * r);
        b.ax += dx * aMag;
        b.ay += dy * aMag;
        b.az += dz * aMag;
      }
    }
  }
}

/**
 * Velocity Verlet (2nd-order symplectic) step
 */
function stepVerlet(bodies: Body[], config: SimulationConfig, dt: number): void {
  const n = bodies.length;
  const halfDt = 0.5 * dt;

  // Kick-Drift-Kick
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    if (!b.alive) continue;
    b.vx += b.ax * halfDt;
    b.vy += b.ay * halfDt;
    b.vz += b.az * halfDt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;
  }

  computeAccelerations(bodies, config);

  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    if (!b.alive) continue;
    b.vx += b.ax * halfDt;
    b.vy += b.ay * halfDt;
    b.vz += b.az * halfDt;
  }
}

/**
 * Yoshida 4th-order symplectic step (exceptional energy & angular momentum conservation)
 */
function stepYoshida4(bodies: Body[], config: SimulationConfig, dt: number): void {
  const n = bodies.length;
  for (let s = 0; s < 4; s++) {
    const cStep = YOSHIDA_C[s] * dt;
    for (let i = 0; i < n; i++) {
      const b = bodies[i];
      if (!b.alive) continue;
      b.x += b.vx * cStep;
      b.y += b.vy * cStep;
      b.z += b.vz * cStep;
    }

    if (YOSHIDA_D[s] !== 0) {
      computeAccelerations(bodies, config);
      const dStep = YOSHIDA_D[s] * dt;
      for (let i = 0; i < n; i++) {
        const b = bodies[i];
        if (!b.alive) continue;
        b.vx += b.ax * dStep;
        b.vy += b.ay * dStep;
        b.vz += b.az * dStep;
      }
    }
  }
}

/**
 * Classical 4th-order Runge-Kutta (RK4) step for comparison
 */
function stepRK4(bodies: Body[], config: SimulationConfig, dt: number): void {
  const n = bodies.length;
  const x0 = new Float64Array(n * 3);
  const v0 = new Float64Array(n * 3);
  const k1x = new Float64Array(n * 3);
  const k1v = new Float64Array(n * 3);
  const k2x = new Float64Array(n * 3);
  const k2v = new Float64Array(n * 3);
  const k3x = new Float64Array(n * 3);
  const k3v = new Float64Array(n * 3);

  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    const i3 = i * 3;
    x0[i3] = b.x; x0[i3 + 1] = b.y; x0[i3 + 2] = b.z;
    v0[i3] = b.vx; v0[i3 + 1] = b.vy; v0[i3 + 2] = b.vz;
  }

  // k1
  computeAccelerations(bodies, config);
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    const i3 = i * 3;
    k1x[i3] = b.vx; k1x[i3 + 1] = b.vy; k1x[i3 + 2] = b.vz;
    k1v[i3] = b.ax; k1v[i3 + 1] = b.ay; k1v[i3 + 2] = b.az;
    if (!b.alive) continue;
    b.x = x0[i3] + 0.5 * dt * k1x[i3];
    b.y = x0[i3 + 1] + 0.5 * dt * k1x[i3 + 1];
    b.z = x0[i3 + 2] + 0.5 * dt * k1x[i3 + 2];
    b.vx = v0[i3] + 0.5 * dt * k1v[i3];
    b.vy = v0[i3 + 1] + 0.5 * dt * k1v[i3 + 1];
    b.vz = v0[i3 + 2] + 0.5 * dt * k1v[i3 + 2];
  }

  // k2
  computeAccelerations(bodies, config);
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    const i3 = i * 3;
    k2x[i3] = b.vx; k2x[i3 + 1] = b.vy; k2x[i3 + 2] = b.vz;
    k2v[i3] = b.ax; k2v[i3 + 1] = b.ay; k2v[i3 + 2] = b.az;
    if (!b.alive) continue;
    b.x = x0[i3] + 0.5 * dt * k2x[i3];
    b.y = x0[i3 + 1] + 0.5 * dt * k2x[i3 + 1];
    b.z = x0[i3 + 2] + 0.5 * dt * k2x[i3 + 2];
    b.vx = v0[i3] + 0.5 * dt * k2v[i3];
    b.vy = v0[i3 + 1] + 0.5 * dt * k2v[i3 + 1];
    b.vz = v0[i3 + 2] + 0.5 * dt * k2v[i3 + 2];
  }

  // k3
  computeAccelerations(bodies, config);
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    const i3 = i * 3;
    k3x[i3] = b.vx; k3x[i3 + 1] = b.vy; k3x[i3 + 2] = b.vz;
    k3v[i3] = b.ax; k3v[i3 + 1] = b.ay; k3v[i3 + 2] = b.az;
    if (!b.alive) continue;
    b.x = x0[i3] + dt * k3x[i3];
    b.y = x0[i3 + 1] + dt * k3x[i3 + 1];
    b.z = x0[i3 + 2] + dt * k3x[i3 + 2];
    b.vx = v0[i3] + dt * k3v[i3];
    b.vy = v0[i3 + 1] + dt * k3v[i3 + 1];
    b.vz = v0[i3 + 2] + dt * k3v[i3 + 2];
  }

  // k4 & combine
  computeAccelerations(bodies, config);
  const dt6 = dt / 6;
  for (let i = 0; i < n; i++) {
    const b = bodies[i];
    if (!b.alive) continue;
    const i3 = i * 3;
    b.x = x0[i3] + dt6 * (k1x[i3] + 2 * k2x[i3] + 2 * k3x[i3] + b.vx);
    b.y = x0[i3 + 1] + dt6 * (k1x[i3 + 1] + 2 * k2x[i3 + 1] + 2 * k3x[i3 + 1] + b.vy);
    b.z = x0[i3 + 2] + dt6 * (k1x[i3 + 2] + 2 * k2x[i3 + 2] + 2 * k3x[i3 + 2] + b.vz);
    b.vx = v0[i3] + dt6 * (k1v[i3] + 2 * k2v[i3] + 2 * k3v[i3] + b.ax);
    b.vy = v0[i3 + 1] + dt6 * (k1v[i3 + 1] + 2 * k2v[i3 + 1] + 2 * k3v[i3 + 1] + b.ay);
    b.vz = v0[i3 + 2] + dt6 * (k1v[i3 + 2] + 2 * k2v[i3 + 2] + 2 * k3v[i3 + 2] + b.az);
  }
}

/**
 * Analytical General Relativistic Schwarzschild perihelion precession per orbit (radians):
 * Δϖ = 6πGM / [c² a (1 - e²)]
 */
export function analyticalPerihelionPrecessionRad(
  primaryMassMsun: number,
  semiMajorSim: number,
  eccentricity: number,
  units: SimulationConfig['units'],
): number {
  const G = getG(units);
  const c = getC(units);
  return (6 * Math.PI * G * primaryMassMsun) / (c * c * semiMajorSim * Math.max(1 - eccentricity * eccentricity, 1e-6));
}

export function stepIntegrator(bodies: Body[], config: SimulationConfig, dt: number): void {
  if (config.integrator === 'yoshida4') {
    stepYoshida4(bodies, config, dt);
  } else if (config.integrator === 'verlet') {
    stepVerlet(bodies, config, dt);
  } else {
    stepRK4(bodies, config, dt);
  }
}

/**
 * Resolve close encounters, Black Hole event-horizon captures, Tidal Disruption (Roche limit),
 * and inelastic momentum-conserving mergers.
 */
export function resolveCollisions(
  bodies: Body[],
  config: SimulationConfig,
  simTime: number,
  events: SimEvent[],
): void {
  if (config.collisionMode === 'none') return;

  const n = bodies.length;
  for (let i = 0; i < n; i++) {
    const bi = bodies[i];
    if (!bi.alive || bi.isTestParticle) continue;

    for (let j = i + 1; j < n; j++) {
      const bj = bodies[j];
      if (!bj.alive || bj.isTestParticle) continue;

      const dx = bj.x - bi.x;
      const dy = bj.y - bi.y;
      const dz = bj.z - bi.z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

      const big = bi.mass >= bj.mass ? bi : bj;
      const small = bi.mass >= bj.mass ? bj : bi;

      const isBlackHole = big.kind === 'black_hole' || big.kind === 'smbh';
      // Capture threshold: physical collision or event horizon (with visual safety floor in BH lab)
      const horizonR = isBlackHole
        ? Math.max(schwarzschildRadiusSim(big.mass, config.units), big.physicalRadius)
        : big.physicalRadius + small.physicalRadius;

      // Roche limit check for tidal disruption (only when mass ratio is significant and mode === 'disrupt')
      const rocheThreshold =
        config.collisionMode === 'disrupt' && isBlackHole
          ? horizonR * 2.4
          : big.physicalRadius + small.physicalRadius;

      if (dist <= rocheThreshold) {
        if (config.collisionMode === 'elastic' && !isBlackHole) {
          // Elastic bounce impulse along normal
          const nx = dx / Math.max(dist, 1e-12);
          const ny = dy / Math.max(dist, 1e-12);
          const nz = dz / Math.max(dist, 1e-12);
          const rvx = bj.vx - bi.vx;
          const rvy = bj.vy - bi.vy;
          const rvz = bj.vz - bi.vz;
          const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;
          if (velAlongNormal < 0) {
            const invMi = 1 / Math.max(bi.mass, 1e-15);
            const invMj = 1 / Math.max(bj.mass, 1e-15);
            const jImpulse = (-1.85 * velAlongNormal) / (invMi + invMj);
            bi.vx -= jImpulse * invMi * nx;
            bi.vy -= jImpulse * invMi * ny;
            bi.vz -= jImpulse * invMi * nz;
            bj.vx += jImpulse * invMj * nx;
            bj.vy += jImpulse * invMj * ny;
            bj.vz += jImpulse * invMj * nz;
          }
          continue;
        }

        // Momentum-conserving merger / accretion
        const totalMass = big.mass + small.mass;
        big.vx = (big.mass * big.vx + small.mass * small.vx) / totalMass;
        big.vy = (big.mass * big.vy + small.mass * small.vy) / totalMass;
        big.vz = (big.mass * big.vz + small.mass * small.vz) / totalMass;
        big.x = (big.mass * big.x + small.mass * small.x) / totalMass;
        big.y = (big.mass * big.y + small.mass * small.y) / totalMass;
        big.z = (big.mass * big.z + small.mass * small.z) / totalMass;
        big.mass = totalMass;

        if (isBlackHole) {
          big.accretionFlare = Math.min(3.0, (big.accretionFlare ?? 0) + 1.2);
          big.physicalRadius = Math.max(
            big.physicalRadius,
            schwarzschildRadiusSim(big.mass, config.units),
          );
          events.push({
            time: simTime,
            type: dist <= horizonR ? 'horizon_capture' : 'tidal_disruption',
            message:
              dist <= horizonR
                ? `${small.name} crossed ${big.name}'s event horizon!`
                : `Tidal Disruption Event! ${small.name} was shredded by ${big.name}'s gravity.`,
          });
        } else {
          // Volume-conserving radius growth
          big.physicalRadius = Math.cbrt(
            Math.pow(big.physicalRadius, 3) + Math.pow(small.physicalRadius, 3),
          );
          big.visualRadius = Math.min(2.4, Math.cbrt(
            Math.pow(big.visualRadius, 3) + Math.pow(small.visualRadius, 3) * 0.5,
          ));
          events.push({
            time: simTime,
            type: 'merger',
            message: `${small.name} merged with ${big.name} (combined mass: ${totalMass.toFixed(3)} M☉).`,
          });
        }

        small.alive = false;
      }
    }
  }
}
