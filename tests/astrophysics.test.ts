import { describe, expect, it } from 'vitest';
import { SimulationWorld } from '../src/engine/SimulationWorld.ts';
import { collapseStarToRemnant, computeMainSequenceProps } from '../src/engine/stellarPhysics.ts';
import { computeGalacticRotationCurve, computeOrbitalElements } from '../src/engine/telemetry.ts';
import { ASTRO, hawkingTemperatureK, schwarzschildRadiusMeters } from '../src/engine/units.ts';
import { PRESETS } from '../src/presets/presets.ts';
import { CosmosEngine } from '../src/universe/CosmosEngine.ts';
import { computeScaleFactor, evaluateCosmicEpoch } from '../src/universe/cosmology.ts';
import { applySavedCosmos, serializeCosmos } from '../src/universe/persistence.ts';

describe('Astrophysical Constants & Relativistic Quantities', () => {
  it('computes accurate G_AU (~4*pi^2) and Solar Schwarzschild radius (~2.953 km)', () => {
    expect(ASTRO.G_AU).toBeCloseTo(4 * Math.PI * Math.PI, 2);
    const rsSunKm = schwarzschildRadiusMeters(1.0) / 1000;
    expect(rsSunKm).toBeCloseTo(2.95325, 3);
  });

  it('computes Hawking temperature inversely proportional to mass', () => {
    const t1 = hawkingTemperatureK(1.0);
    const t10 = hawkingTemperatureK(10.0);
    expect(t1).toBeGreaterThan(5e-8);
    expect(t1).toBeLessThan(7e-8);
    expect(t1 / t10).toBeCloseTo(10.0, 6);
  });
});

describe('N-Body Integrator & Conservation Laws', () => {
  it('conserves energy to < 1e-7 over 10 years in Solar System with Yoshida 4th-order', () => {
    const solarPreset = PRESETS.find((p) => p.id === 'solar_system')!;
    const { bodies, config } = solarPreset.build();
    const world = new SimulationWorld();
    world.loadBodies(bodies, { ...config, relativistic1PN: false, dt: 0.002, substeps: 4 }, 'solar_system');

    // Step 10 simulated years (10 / (0.002 * 4) = 1250 frames)
    for (let i = 0; i < 1250; i++) {
      world.stepFrame();
    }

    expect(world.simTime).toBeCloseTo(10.0, 4);
    expect(world.telemetry.relativeEnergyDrift).toBeLessThan(1e-7);
    // Instantaneous virial ratio 2T/|U| oscillates around 1.0 by Jupiter's eccentricity (~0.049)
    expect(world.telemetry.virialRatio).toBeGreaterThan(0.95);
    expect(world.telemetry.virialRatio).toBeLessThan(1.06);
  });

  it('computes accurate osculating Keplerian orbital elements for Earth', () => {
    const solarPreset = PRESETS.find((p) => p.id === 'solar_system')!;
    const { bodies, config } = solarPreset.build();
    const world = new SimulationWorld();
    world.loadBodies(bodies, config, 'solar_system');

    const earth = world.bodies.find((b) => b.id === 'earth')!;
    const orb = computeOrbitalElements(earth, world.bodies, world.config)!;
    expect(orb).not.toBeNull();
    expect(orb.bound).toBe(true);
    expect(orb.semiMajorAxis).toBeCloseTo(1.0, 2);
    expect(orb.eccentricity).toBeCloseTo(0.0167, 2);
    expect(orb.periodSim).toBeCloseTo(1.0, 2);
  });

  it('exhibits measurable 1PN relativistic precession in Black Hole Lab', () => {
    const bhPreset = PRESETS.find((p) => p.id === 'black_hole_lab')!;
    const runWithPN = (enable1PN: boolean) => {
      const { bodies, config } = bhPreset.build();
      const world = new SimulationWorld();
      world.loadBodies(bodies, { ...config, relativistic1PN: enable1PN, collisionMode: 'none' }, 'black_hole_lab');
      for (let i = 0; i < 600; i++) {
        world.stepFrame();
      }
      return world.bodies.find((b) => b.id === 's2')!;
    };

    const s2Newton = runWithPN(false);
    const s2Rel = runWithPN(true);
    const sep = Math.hypot(s2Rel.x - s2Newton.x, s2Rel.y - s2Newton.y, s2Rel.z - s2Newton.z);
    expect(sep).toBeGreaterThan(0.5);
  });
});

describe('Stellar Evolution & Galactic Dark Matter Halo', () => {
  it('evolves remnants accurately by initial stellar mass (<8 -> WD, 8-20 -> NS, >20 -> BH)', () => {
    const makeTestStar = (mass: number) => {
      const props = computeMainSequenceProps(mass);
      return {
        id: `s_${mass}`,
        name: `Star ${mass}`,
        kind: 'star' as const,
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0,
        mass,
        initialMass: mass,
        physicalRadius: props.radiusRsun * ASTRO.R_SUN_AU,
        visualRadius: 0.5,
        color: props.color,
        ageYr: 0,
        trail: [],
        alive: true,
      };
    };

    const wd = makeTestStar(2.0);
    collapseStarToRemnant(wd, 1, []);
    expect(wd.kind).toBe('white_dwarf');

    const ns = makeTestStar(12.0);
    collapseStarToRemnant(ns, 1, []);
    expect(ns.kind).toBe('neutron_star');

    const bh = makeTestStar(25.0);
    collapseStarToRemnant(bh, 1, []);
    expect(bh.kind).toBe('black_hole');
  });

  it('maintains a flat outer rotation curve in Milky Way preset with Dark Matter Halo', () => {
    const mwPreset = PRESETS.find((p) => p.id === 'milky_way')!;
    const { bodies, config } = mwPreset.build();
    const world = new SimulationWorld();
    world.loadBodies(bodies, config, 'milky_way');

    const curve = computeGalacticRotationCurve(world.bodies, world.config);
    // Outer bin (~17-21 kpc) should stay significantly above Keplerian point-mass prediction!
    const outerIdx = curve.measuredKms.length - 3;
    expect(curve.measuredKms[outerIdx]).toBeGreaterThan(curve.keplerKms[outerIdx] * 1.4);
  });
});

describe('Cosmology Timeline & Unified Persistence', () => {
  it('computes monotonic ΛCDM scale factor a(t) and fades CMB after recombination', () => {
    const aEarly = computeScaleFactor(0.01);
    const aNow = computeScaleFactor(13.8);
    const aFuture = computeScaleFactor(40.0);
    expect(aNow).toBeCloseTo(1.0, 2);
    expect(aEarly).toBeLessThan(aNow);
    expect(aFuture).toBeGreaterThan(aNow);

    const epCMB = evaluateCosmicEpoch(0.0);
    const epNow = evaluateCosmicEpoch(0.5);
    expect(epCMB.cmbOpacity).toBeGreaterThan(0.8);
    expect(epNow.cmbOpacity).toBe(0);
    expect(epNow.redshiftZ).toBeCloseTo(0, 2);
  });

  it('round-trips unified cosmos state cleanly via JSON serialization', () => {
    const c1 = new CosmosEngine();
    const snap = serializeCosmos(c1, { x: 10, y: 20, z: 30 });
    expect(snap.regions.length).toBeGreaterThanOrEqual(10);
    const c2 = new CosmosEngine();
    expect(applySavedCosmos(c2, snap)).toBe(true);
    expect(c2.regions.length).toBe(c1.regions.length);
  });
});
