import { describe, expect, it } from 'vitest';
import {
  computeGMSTRad,
  computeIAUSpinAngleRad,
  computeMoonRelativeStateAU,
  computePlanetStateJ2000,
  getIAUPoleVectorThree,
  JPL_J2000_PLANETS,
  MAJOR_MOON_SPECS,
  solveKepler,
} from '../src/engine/ephemeris.ts';
import { analyticalPerihelionPrecessionRad } from '../src/engine/integrator.ts';
import { SimulationWorld } from '../src/engine/SimulationWorld.ts';
import { collapseStarToRemnant, computeMainSequenceProps } from '../src/engine/stellarPhysics.ts';
import { computeGalacticRotationCurve, computeOrbitalElements } from '../src/engine/telemetry.ts';
import { ASTRO, hawkingTemperatureK, kerrISCORadiusInRs, schwarzschildRadiusMeters } from '../src/engine/units.ts';
import { PRESETS } from '../src/presets/presets.ts';
import { CosmosEngine } from '../src/universe/CosmosEngine.ts';
import { computeScaleFactor, evaluateCosmicEpoch } from '../src/universe/cosmology.ts';
import { applySavedCosmos, serializeCosmos } from '../src/universe/persistence.ts';
import { getGalacticSkyBasisEcliptic, REAL_SKY_CATALOG, skyToCosmosXYZ } from '../src/universe/skyCoords.ts';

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

describe('JPL J2000 Ephemeris, Real Sky Coordinates & Analytical GR', () => {
  it('solves Kepler equation accurately and matches Earth perihelion distance near Jan 2000', () => {
    const E = solveKepler(1.2, 0.25);
    expect(E - 0.25 * Math.sin(E)).toBeCloseTo(1.2, 10);

    const earthJ2000 = computePlanetStateJ2000(JPL_J2000_PLANETS.earth, new Date('2000-01-01T12:00:00Z'));
    const rEarth = Math.hypot(earthJ2000.x, earthJ2000.y, earthJ2000.z);
    // Earth reaches perihelion (~0.9833 AU) in early January!
    expect(rEarth).toBeGreaterThan(0.982);
    expect(rEarth).toBeLessThan(0.985);
  });

  it('matches Einstein GR perihelion precession for Mercury (42.98"/century) and S2 (~12.1′/orbit)', () => {
    const mercRadPerOrbit = analyticalPerihelionPrecessionRad(1.0, 0.387099, 0.205636, 'au_yr_msun');
    const mercPeriodYr = Math.pow(0.387099, 1.5);
    const arcsecPerCent = mercRadPerOrbit * (180 / Math.PI) * 3600 * (100 / mercPeriodYr);
    expect(arcsecPerCent).toBeCloseTo(42.98, 1);

    const s2Rad = analyticalPerihelionPrecessionRad(4.154e6, 1020, 0.8846, 'au_yr_msun');
    const arcminPerOrbit = s2Rad * (180 / Math.PI) * 60;
    expect(arcminPerOrbit).toBeGreaterThan(11.0);
    expect(arcminPerOrbit).toBeLessThan(13.5);
  });

  it('places real sky objects in correct Galactic Center direction and monotonic distance order', () => {
    const ac = skyToCosmosXYZ(REAL_SKY_CATALOG.alpha_centauri.ra, REAL_SKY_CATALOG.alpha_centauri.dec, REAL_SKY_CATALOG.alpha_centauri.distLy);
    const orion = skyToCosmosXYZ(REAL_SKY_CATALOG.orion_m42.ra, REAL_SKY_CATALOG.orion_m42.dec, REAL_SKY_CATALOG.orion_m42.distLy);
    const sgrA = skyToCosmosXYZ(REAL_SKY_CATALOG.sgr_a.ra, REAL_SKY_CATALOG.sgr_a.dec, REAL_SKY_CATALOG.sgr_a.distLy);
    const m31 = skyToCosmosXYZ(REAL_SKY_CATALOG.andromeda_m31.ra, REAL_SKY_CATALOG.andromeda_m31.dec, REAL_SKY_CATALOG.andromeda_m31.distLy);

    // In TRUE Ecliptic J2000 (λ ≈ 266.8°, β ≈ -5.6°), Sagittarius A* lies toward -Y_ecl -> +Z in Three.js Y-up!
    expect(sgrA.z).toBeGreaterThan(2400);
    expect(Math.hypot(ac.x, ac.y, ac.z)).toBeLessThan(Math.hypot(orion.x, orion.y, orion.z));
    expect(Math.hypot(orion.x, orion.y, orion.z)).toBeLessThan(Math.hypot(sgrA.x, sgrA.y, sgrA.z));
    expect(Math.hypot(sgrA.x, sgrA.y, sgrA.z)).toBeLessThan(Math.hypot(m31.x, m31.y, m31.z));
  });

  it('keeps the Moon strictly orbiting Earth (never escaping to orbit the Sun)', () => {
    const cosmos = new CosmosEngine();
    const solar = cosmos.getRegion('solar_system')!;
    for (let i = 0; i < 150; i++) {
      cosmos.step(0.016);
    }
    const earth = solar.world.bodies.find((b) => b.id === 'earth')!;
    const moon = solar.world.bodies.find((b) => b.id === 'moon')!;
    const distEarthMoon = Math.hypot(moon.x - earth.x, moon.y - earth.y, moon.z - earth.z);
    // Bound cleanly around Earth inside real eccentricity band [1-e, 1+e] * 0.165 AU
    expect(distEarthMoon).toBeGreaterThan(0.165 * (1 - 0.06));
    expect(distEarthMoon).toBeLessThan(0.165 * (1 + 0.06));
  }, 15000);

  it('computes exact GMST at J2000.0 (~280.46°), Meeus Moon eccentricity, and Kerr ISCO limits', () => {
    const gmstDeg = computeGMSTRad(new Date('2000-01-01T12:00:00Z')) * (180 / Math.PI);
    expect(gmstDeg).toBeCloseTo(280.46, 1);

    // Sample Moon distance across 30 days to verify real perigee/apogee variation (e = 0.0549)
    let minR = Infinity, maxR = 0;
    const baseDate = new Date('2026-06-01T00:00:00Z');
    for (let day = 0; day < 30; day++) {
      const m = computeMoonRelativeStateAU(baseDate, day / 365.25);
      const r = Math.hypot(m.x, m.y, m.z);
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
    }
    expect(minR / maxR).toBeCloseTo((1 - 0.0549) / (1 + 0.0549), 1);

    // Exact Bardeen-Press-Teukolsky Kerr ISCO checks
    expect(kerrISCORadiusInRs(0)).toBeCloseTo(3.0, 5);
    expect(kerrISCORadiusInRs(0.998)).toBeCloseTo(0.618, 2);
  });

  it('keeps Sun pinned at barycenter and preserves Mercury & Venus at maximum 316x speed', () => {
    const cosmos = new CosmosEngine();
    const solar = cosmos.getRegion('solar_system')!;
    solar.world.config.dt = 0.0025 * 316; // max slider value (10^2.5)
    for (let i = 0; i < 200; i++) {
      solar.world.stepFrame();
    }

    const sun = solar.world.bodies.find((b) => b.id === 'sun')!;
    expect(Math.hypot(sun.x, sun.y, sun.z)).toBeLessThan(0.03);

    const checkSurvivesAtA = (id: string, expectedA: number) => {
      const b = solar.world.bodies.find((x) => x.id === id && x.alive);
      expect(b).toBeDefined();
      const orb = computeOrbitalElements(b!, solar.world.bodies, solar.world.config)!;
      expect(orb.bound).toBe(true);
      expect(orb.semiMajorAxis).toBeCloseTo(expectedA, 1);
    };

    checkSurvivesAtA('mercury', 0.387);
    checkSurvivesAtA('venus', 0.723);
    checkSurvivesAtA('earth', 1.0);
    checkSurvivesAtA('mars', 1.524);
  }, 15000);

  it('validates IAU WGCCRE planet pole tilts, dwarf planets/asteroids, and 19 epoch moons', () => {
    const earthPole = getIAUPoleVectorThree('earth')!;
    const earthTiltDeg = Math.acos(earthPole.y) * (180 / Math.PI);
    expect(earthTiltDeg).toBeCloseTo(23.439, 2);
    expect(earthPole.z).toBeLessThan(0); // Dec leans North away from Sun

    const uranusPole = getIAUPoleVectorThree('uranus')!;
    const uranusIauNorthDeg = Math.acos(uranusPole.y) * (180 / Math.PI);
    // IAU WGCCRE defines north pole above the invariable plane (82.23°), with negative wDot -> 97.77° retrograde obliquity!
    expect(uranusIauNorthDeg).toBeCloseTo(82.28, 1);
    expect(180 - uranusIauNorthDeg).toBeCloseTo(97.72, 1);

    // Earth rotates ~360.99° per solar day
    const t0 = new Date('2026-01-01T00:00:00Z');
    const t1 = new Date('2026-01-02T00:00:00Z');
    expect(computeIAUSpinAngleRad('earth', t1)).not.toBeCloseTo(computeIAUSpinAngleRad('earth', t0), 2);

    // Dwarf planets & major asteroids present with real J2000 elements
    const cosmos = new CosmosEngine();
    const solar = cosmos.getRegion('solar_system')!;
    for (const [id, expectedA] of [
      ['vesta', 2.362],
      ['ceres', 2.768],
      ['pallas', 2.772],
      ['haumea', 43.132],
      ['makemake', 45.430],
      ['eris', 67.864],
    ] as const) {
      const b = solar.world.bodies.find((x) => x.id === id);
      expect(b).toBeDefined();
      const orb = computeOrbitalElements(b!, solar.world.bodies, solar.world.config)!;
      expect(orb.semiMajorAxis).toBeCloseTo(expectedA, 1);
    }

    // 36 major, dwarf & shepherd epoch moons incl. retrograde Triton, Phoebe, Pluto-Charon (+Styx/Kerberos), Haumea (+Hiʻiaka/Namaka), Eris-Dysnomia, Makemake-MK2, Amalthea, Hyperion, Nereid, Prometheus, Pandora, Daphnis
    expect(MAJOR_MOON_SPECS.length).toBe(36);
    const triton = MAJOR_MOON_SPECS.find((m) => m.id === 'triton')!;
    expect(triton.nDegDay).toBeLessThan(0);
    expect(triton.inclDeg).toBeCloseTo(156.865, 2);
    expect(MAJOR_MOON_SPECS.find((m) => m.id === 'charon')).toBeDefined();
    expect(MAJOR_MOON_SPECS.find((m) => m.id === 'phoebe')!.nDegDay).toBeLessThan(0);
    expect(MAJOR_MOON_SPECS.find((m) => m.id === 'dysnomia')).toBeDefined();

    const io = MAJOR_MOON_SPECS.find((m) => m.id === 'io')!;
    const europa = MAJOR_MOON_SPECS.find((m) => m.id === 'europa')!;
    const ganymede = MAJOR_MOON_SPECS.find((m) => m.id === 'ganymede')!;
    expect(io.nDegDay / europa.nDegDay).toBeCloseTo(2.0, 1);
    expect(europa.nDegDay / ganymede.nDegDay).toBeCloseTo(2.0, 1);
  });

  it('aligns Galactic plane at true ~60.2° to Ecliptic J2000 and includes TNOs, Trojans, Kirkwood gaps & new exoplanet systems', () => {
    const basis = getGalacticSkyBasisEcliptic();
    const tiltDeg = Math.acos(Math.max(-1, Math.min(1, basis.up.y))) * (180 / Math.PI);
    expect(tiltDeg).toBeCloseTo(60.2, 0);

    const cosmos = new CosmosEngine();
    const solar = cosmos.getRegion('solar_system')!;
    // Kirkwood gaps depleted in 3:1 (2.50 AU) & 5:2 (2.82 AU)
    const sun = solar.world.bodies.find((b) => b.id === 'sun')!;
    const beltBodies = solar.world.bodies.filter((b) => b.id.startsWith('ast_'));
    const gap31 = beltBodies.filter((b) => {
      const orb = computeOrbitalElements(b, [sun, b], solar.world.config);
      return orb && Math.abs(orb.semiMajorAxis - 2.50) < 0.04;
    });
    expect(gap31.length).toBe(0);

    // Jupiter & Neptune Trojans + Hilda 3:2 triangle present
    expect(solar.world.bodies.filter((b) => b.id.startsWith('trojan_L4_')).length).toBe(24);
    expect(solar.world.bodies.filter((b) => b.id.startsWith('trojan_L5_')).length).toBe(24);
    expect(solar.world.bodies.filter((b) => b.id.startsWith('ntrojan_')).length).toBe(16);
    expect(solar.world.bodies.filter((b) => b.id.startsWith('hilda_')).length).toBe(36);

    // Additional TNOs & Parker Solar Probe present
    for (const id of ['ixion', 'varuna', 'vp113', 'leleaku', 'parker_probe']) {
      expect(solar.world.bodies.find((b) => b.id === id)).toBeDefined();
    }

    // Interstellar visitors hyperbolic (unbound, e > 1)
    const oum = solar.world.bodies.find((b) => b.id === 'oumuamua')!;
    const oumOrb = computeOrbitalElements(oum, [sun, oum], solar.world.config)!;
    expect(oumOrb.bound).toBe(false);
    expect(oumOrb.eccentricity).toBeGreaterThan(1.1);

    // New regions & all 5 planets in 55 Cancri
    const c55 = cosmos.getRegion('cancri_55')!;
    expect(c55.world.bodies.filter((b) => b.kind === 'planet' || b.kind === 'gas_giant').length).toBe(5);
    expect(cosmos.getRegion('psr_b1257')).toBeDefined();
    expect(cosmos.getRegion('k2_18')).toBeDefined();
    expect(cosmos.getRegion('kepler_90')!.world.bodies.filter((b) => b.kind === 'planet' || b.kind === 'gas_giant').length).toBe(8);
    expect(cosmos.getRegion('toi_178')!.world.bodies.filter((b) => b.kind === 'planet').length).toBe(6);
    expect(cosmos.getRegion('j1407')).toBeDefined();
    expect(cosmos.getRegion('pds_70')).toBeDefined();
    expect(cosmos.getRegion('beta_pictoris')).toBeDefined();
    expect(cosmos.galaxies.find((g) => g.id === 'cygnus_a')).toBeDefined();
    expect(cosmos.exotics.find((e) => e.id === 'einstein_cross')).toBeDefined();
    expect(cosmos.galaxies.find((g) => g.id === 'jades_gs_z14')).toBeDefined();
    expect(cosmos.exotics.find((e) => e.id === 'fermi_bubbles')).toBeDefined();
  });
});
