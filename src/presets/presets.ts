import { genBodyId } from '../engine/SimulationWorld.ts';
import { computeMainSequenceProps } from '../engine/stellarPhysics.ts';
import type { Body, ScalePresetId, SimulationConfig } from '../engine/types.ts';
import { ASTRO, SI, getG, schwarzschildRadiusSim } from '../engine/units.ts';

export interface PresetDefinition {
  id: ScalePresetId;
  title: string;
  scaleLabel: string;
  subtitle: string;
  defaultCameraDist: number;
  build: () => { bodies: Body[]; config: Partial<SimulationConfig> };
}

/**
 * Helper to create a body in an accurate Keplerian orbit at periapsis or arbitrary anomaly
 * around a given parent body.
 */
function createOrbitingBody(opts: {
  id?: string;
  name: string;
  kind: Body['kind'];
  description?: string;
  parent: Body;
  massMsun: number;
  semiMajorAu: number;
  eccentricity: number;
  inclinationDeg: number;
  phaseRad: number;
  physicalRadius: number;
  visualRadius: number;
  color: string;
  units: SimulationConfig['units'];
  hasRings?: boolean;
  ringColor?: string;
  ringInner?: number;
  ringOuter?: number;
  obliquity?: number;
  isTestParticle?: boolean;
}): Body {
  const G = getG(opts.units);
  const mu = G * (opts.parent.mass + (opts.isTestParticle ? 0 : opts.massMsun));
  const a = opts.semiMajorAu;
  const e = opts.eccentricity;
  const inc = (opts.inclinationDeg * Math.PI) / 180;

  // Position at true anomaly nu = 0 (periapsis) rotated by phaseRad in XZ, then tilted by inclination
  const rPeri = a * (1 - e);
  const vPeri = Math.sqrt((mu / a) * ((1 + e) / Math.max(1 - e, 1e-5)));

  const cosP = Math.cos(opts.phaseRad);
  const sinP = Math.sin(opts.phaseRad);

  // Orbital plane coordinates (x_orb, 0, z_orb), counter-clockwise prograde
  const xOrb = rPeri * cosP;
  const zOrb = -rPeri * sinP;
  const vxOrb = -vPeri * sinP;
  const vzOrb = -vPeri * cosP;

  // Tilt around X axis by inclination
  const y = zOrb * Math.sin(inc);
  const z = zOrb * Math.cos(inc);
  const vy = vzOrb * Math.sin(inc);
  const vz = vzOrb * Math.cos(inc);

  const isStar = opts.kind === 'star' || opts.kind === 'red_giant';
  const starProps = isStar ? computeMainSequenceProps(opts.massMsun) : null;

  return {
    id: opts.id ?? genBodyId(opts.kind),
    name: opts.name,
    kind: opts.kind,
    description: opts.description,
    x: opts.parent.x + xOrb,
    y: opts.parent.y + y,
    z: opts.parent.z + z,
    vx: opts.parent.vx + vxOrb,
    vy: opts.parent.vy + vy,
    vz: opts.parent.vz + vz,
    ax: 0,
    ay: 0,
    az: 0,
    mass: opts.massMsun,
    initialMass: opts.massMsun,
    physicalRadius: opts.physicalRadius,
    visualRadius: opts.visualRadius,
    color: opts.color,
    hasRings: opts.hasRings,
    ringColor: opts.ringColor,
    ringInner: opts.ringInner,
    ringOuter: opts.ringOuter,
    obliquity: opts.obliquity,
    temperatureK: starProps?.temperatureK,
    luminosityLsun: starProps?.luminosityLsun,
    spectralClass: starProps?.spectralClass,
    evolutionStage: isStar ? 'main_sequence' : 'substellar',
    ageYr: 0,
    mainSeqLifetimeYr: starProps?.mainSeqLifetimeYr,
    isTestParticle: opts.isTestParticle,
    trail: [],
    primaryId: opts.parent.id,
    alive: true,
  };
}

/** Shift system to center-of-momentum frame (zero net linear momentum & CoM at origin) */
function centerMomentum(bodies: Body[]): void {
  let totalM = 0;
  let cx = 0, cy = 0, cz = 0;
  let px = 0, py = 0, pz = 0;
  for (const b of bodies) {
    if (b.isTestParticle) continue;
    totalM += b.mass;
    cx += b.mass * b.x;
    cy += b.mass * b.y;
    cz += b.mass * b.z;
    px += b.mass * b.vx;
    py += b.mass * b.vy;
    pz += b.mass * b.vz;
  }
  if (totalM <= 0) return;
  cx /= totalM; cy /= totalM; cz /= totalM;
  px /= totalM; py /= totalM; pz /= totalM;
  for (const b of bodies) {
    b.x -= cx; b.y -= cy; b.z -= cz;
    b.vx -= px; b.vy -= py; b.vz -= pz;
  }
}

function makeStar(
  id: string,
  name: string,
  massMsun: number,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  visualRadius: number,
  description?: string,
): Body {
  const props = computeMainSequenceProps(massMsun);
  return {
    id,
    name,
    kind: 'star',
    description,
    x, y, z, vx, vy, vz,
    ax: 0, ay: 0, az: 0,
    mass: massMsun,
    initialMass: massMsun,
    physicalRadius: props.radiusRsun * ASTRO.R_SUN_AU,
    visualRadius,
    color: props.color,
    temperatureK: props.temperatureK,
    luminosityLsun: props.luminosityLsun,
    spectralClass: props.spectralClass,
    evolutionStage: 'main_sequence',
    ageYr: 0,
    mainSeqLifetimeYr: props.mainSeqLifetimeYr,
    trail: [],
    alive: true,
  };
}

/** Deterministic PRNG (Mulberry32) so presets are reproducible */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const PRESETS: PresetDefinition[] = [
  {
    id: 'solar_system',
    title: 'Solar System',
    scaleLabel: '0.4 – 950 AU',
    subtitle: 'J2000 planets, 26 moons, Kirkwood-gapped Belt, Trojans, TNOs & interstellar visitors',
    defaultCameraDist: 56,
    build: () => {
      const units = 'au_yr_msun' as const;
      const sun = makeStar(
        'sun',
        'Sun (Sol)',
        1.0,
        0, 0, 0, 0, 0, 0,
        0.72,
        'G2V main-sequence yellow dwarf containing 99.86% of the Solar System mass.',
      );
      sun.ageYr = 4.6e9;

      const bodies: Body[] = [sun];

      const mercury = createOrbitingBody({
        id: 'mercury', name: 'Mercury', kind: 'planet', parent: sun,
        description: 'Closest planet; exhibits 43″/century relativistic perihelion precession.',
        massMsun: 1.6601e-7, semiMajorAu: 0.3871, eccentricity: 0.2056,
        inclinationDeg: 7.0, phaseRad: 0.5,
        physicalRadius: 2439.7e3 / SI.AU_M, visualRadius: 0.2, color: '#b5afa9', units,
      });

      const venus = createOrbitingBody({
        id: 'venus', name: 'Venus', kind: 'planet', parent: sun,
        description: 'Runaway greenhouse terrestrial world with near-circular orbit.',
        massMsun: 2.4478e-6, semiMajorAu: 0.7233, eccentricity: 0.0068,
        inclinationDeg: 3.39, phaseRad: 1.8,
        physicalRadius: 6051.8e3 / SI.AU_M, visualRadius: 0.26, color: '#f2ca6b', units,
      });

      const earth = createOrbitingBody({
        id: 'earth', name: 'Earth', kind: 'planet', parent: sun,
        description: 'Oceanic terrestrial planet in the conservative circumstellar habitable zone.',
        massMsun: ASTRO.M_EARTH_MSUN, semiMajorAu: 1.0, eccentricity: 0.0167,
        inclinationDeg: 0.0, phaseRad: 3.1,
        physicalRadius: ASTRO.R_EARTH_AU, visualRadius: 0.28, color: '#4fa8ff', units,
        obliquity: 0.409,
      });

      // Moon bound hierarchically to Earth (prevents Sun tidal escape at scaled radii while preserving 27.32d period & 5.14° inclination)
      const moon = createOrbitingBody({
        id: 'moon', name: 'Moon (Luna)', kind: 'moon', parent: earth,
        description: 'Earth’s natural satellite (27.32 d sidereal orbit, 29.53 d phase cycle, 5.14° inclination).',
        massMsun: 3.694e-8, semiMajorAu: 0.00257, eccentricity: 0.0549,
        inclinationDeg: 5.14, phaseRad: 0.8,
        physicalRadius: 1737.4e3 / SI.AU_M, visualRadius: 0.095, color: '#cbd5e1', units,
        isTestParticle: true,
      });

      const mars = createOrbitingBody({
        id: 'mars', name: 'Mars', kind: 'planet', parent: sun,
        description: 'Cold desert world with Olympus Mons and two captured moons.',
        massMsun: 3.227e-7, semiMajorAu: 1.5237, eccentricity: 0.0934,
        inclinationDeg: 1.85, phaseRad: 4.5,
        physicalRadius: 3389.5e3 / SI.AU_M, visualRadius: 0.23, color: '#ef6b4a', units,
      });

      const ceres = createOrbitingBody({
        id: 'ceres', name: 'Ceres', kind: 'dwarf_planet', parent: sun,
        description: 'Largest dwarf planet in the Main Asteroid Belt (2.77 AU).',
        massMsun: 4.72e-10, semiMajorAu: 2.7675, eccentricity: 0.0758,
        inclinationDeg: 10.59, phaseRad: 0.9,
        physicalRadius: 473e3 / SI.AU_M, visualRadius: 0.14, color: '#a8a29e', units,
      });

      const vesta = createOrbitingBody({
        id: 'vesta', name: '4 Vesta', kind: 'dwarf_planet', parent: sun,
        description: 'Second-most-massive Main Belt body with Rheasilvia impact basin (2.36 AU).',
        massMsun: 1.30e-10, semiMajorAu: 2.3618, eccentricity: 0.0887,
        inclinationDeg: 7.14, phaseRad: 1.5,
        physicalRadius: 262.7e3 / SI.AU_M, visualRadius: 0.11, color: '#b4afa8', units,
      });

      const pallas = createOrbitingBody({
        id: 'pallas', name: '2 Pallas', kind: 'dwarf_planet', parent: sun,
        description: 'Highly inclined (34.8°) large Main Belt protoplanet (2.77 AU).',
        massMsun: 1.03e-10, semiMajorAu: 2.7720, eccentricity: 0.2313,
        inclinationDeg: 34.84, phaseRad: 3.3,
        physicalRadius: 256e3 / SI.AU_M, visualRadius: 0.11, color: '#9ca3af', units,
      });

      const jupiter = createOrbitingBody({
        id: 'jupiter', name: 'Jupiter', kind: 'gas_giant', parent: sun,
        description: 'Largest gas giant; sculpts the asteroid belt via Kirkwood resonances.',
        massMsun: ASTRO.M_JUPITER_MSUN, semiMajorAu: 5.2044, eccentricity: 0.0489,
        inclinationDeg: 1.30, phaseRad: 2.3,
        physicalRadius: 69911e3 / SI.AU_M, visualRadius: 0.68, color: '#f5b878', units,
      });

      const saturn = createOrbitingBody({
        id: 'saturn', name: 'Saturn', kind: 'gas_giant', parent: sun,
        description: 'Ringed gas giant whose icy rings lie within its Roche limit.',
        massMsun: 2.8588e-4, semiMajorAu: 9.5826, eccentricity: 0.0565,
        inclinationDeg: 2.49, phaseRad: 5.1,
        physicalRadius: 58232e3 / SI.AU_M, visualRadius: 0.56, color: '#fde68a', units,
        hasRings: true, ringColor: '#d6c39c', ringInner: 1.35, ringOuter: 2.35, obliquity: 0.466,
      });

      const uranus = createOrbitingBody({
        id: 'uranus', name: 'Uranus', kind: 'gas_giant', parent: sun,
        description: 'Ice giant with an extreme 97.8° axial tilt.',
        massMsun: 4.366e-5, semiMajorAu: 19.218, eccentricity: 0.0472,
        inclinationDeg: 0.77, phaseRad: 1.1,
        physicalRadius: 25362e3 / SI.AU_M, visualRadius: 0.44, color: '#67e8f9', units,
        hasRings: true, ringColor: '#99f6e4', ringInner: 1.4, ringOuter: 1.75, obliquity: 1.706,
      });

      const neptune = createOrbitingBody({
        id: 'neptune', name: 'Neptune', kind: 'gas_giant', parent: sun,
        description: 'Outermost major ice giant with supersonic winds.',
        massMsun: 5.151e-5, semiMajorAu: 30.11, eccentricity: 0.0086,
        inclinationDeg: 1.77, phaseRad: 3.9,
        physicalRadius: 24622e3 / SI.AU_M, visualRadius: 0.42, color: '#3b82f6', units,
      });

      const pluto = createOrbitingBody({
        id: 'pluto', name: 'Pluto', kind: 'dwarf_planet', parent: sun,
        description: 'Kuiper Belt dwarf planet in 2:3 resonance with Neptune.',
        massMsun: 6.55e-9, semiMajorAu: 39.48, eccentricity: 0.2488,
        inclinationDeg: 17.16, phaseRad: 0.3,
        physicalRadius: 1188.3e3 / SI.AU_M, visualRadius: 0.2, color: '#d6d3d1', units,
      });

      const haumea = createOrbitingBody({
        id: 'haumea', name: 'Haumea', kind: 'dwarf_planet', parent: sun,
        description: 'Fastest-spinning large body (3.92 hr), triaxial Kuiper dwarf planet with ring.',
        massMsun: 2.01e-9, semiMajorAu: 43.132, eccentricity: 0.1950,
        inclinationDeg: 28.21, phaseRad: 2.4,
        physicalRadius: 816e3 / SI.AU_M, visualRadius: 0.16, color: '#e2e8f0', units,
        hasRings: true, ringColor: '#cbd5e1', ringInner: 1.55, ringOuter: 1.72, obliquity: 0.48,
      });

      const makemake = createOrbitingBody({
        id: 'makemake', name: 'Makemake', kind: 'dwarf_planet', parent: sun,
        description: 'Bright methane-ice Kuiper Belt dwarf planet (~45.4 AU, 306 yr orbit).',
        massMsun: 1.56e-9, semiMajorAu: 45.430, eccentricity: 0.1613,
        inclinationDeg: 28.98, phaseRad: 5.2,
        physicalRadius: 715e3 / SI.AU_M, visualRadius: 0.16, color: '#f1c2a0', units,
      });

      const eris = createOrbitingBody({
        id: 'eris', name: 'Eris', kind: 'dwarf_planet', parent: sun,
        description: 'Massive scattered-disk Kuiper dwarf planet (~67.9 AU average, e = 0.44).',
        massMsun: 8.35e-9, semiMajorAu: 67.864, eccentricity: 0.436,
        inclinationDeg: 44.04, phaseRad: 4.1,
        physicalRadius: 1163e3 / SI.AU_M, visualRadius: 0.19, color: '#e2e8f0', units,
      });

      const sedna = createOrbitingBody({
        id: 'sedna', name: 'Sedna (ETNO)', kind: 'dwarf_planet', parent: sun,
        description: 'Extreme Trans-Neptunian Object / Inner Oort Cloud (76–937 AU, ~11,400 yr orbit).',
        massMsun: 5e-10, semiMajorAu: 506.0, eccentricity: 0.8496,
        inclinationDeg: 11.93, phaseRad: 1.4,
        physicalRadius: 498e3 / SI.AU_M, visualRadius: 0.16, color: '#c25b4e', units,
      });

      const quaoar = createOrbitingBody({
        id: 'quaoar', name: 'Quaoar', kind: 'dwarf_planet', parent: sun,
        description: 'Kuiper dwarf planet (~43.7 AU) famous for rings orbiting outside its Roche limit!',
        massMsun: 6.0e-10, semiMajorAu: 43.694, eccentricity: 0.0398,
        inclinationDeg: 7.99, phaseRad: 2.8,
        physicalRadius: 555e3 / SI.AU_M, visualRadius: 0.15, color: '#c7a495', units,
        hasRings: true, ringColor: '#d6c5bc', ringInner: 1.65, ringOuter: 1.85, obliquity: 0.25,
      });

      const orcus = createOrbitingBody({
        id: 'orcus', name: 'Orcus', kind: 'dwarf_planet', parent: sun,
        description: 'Plutino dwarf planet (~39.2 AU) in 2:3 resonance with Neptune.',
        massMsun: 3.2e-10, semiMajorAu: 39.174, eccentricity: 0.227,
        inclinationDeg: 20.59, phaseRad: 4.9,
        physicalRadius: 458e3 / SI.AU_M, visualRadius: 0.14, color: '#b8b5b2', units,
      });

      const gonggong = createOrbitingBody({
        id: 'gonggong', name: 'Gonggong', kind: 'dwarf_planet', parent: sun,
        description: 'Scattered-disk red dwarf planet (~67.5 AU, e = 0.50).',
        massMsun: 8.8e-10, semiMajorAu: 67.485, eccentricity: 0.4995,
        inclinationDeg: 30.74, phaseRad: 0.4,
        physicalRadius: 615e3 / SI.AU_M, visualRadius: 0.15, color: '#b85346', units,
      });

      const chariklo = createOrbitingBody({
        id: 'chariklo', name: '10199 Chariklo', kind: 'dwarf_planet', parent: sun,
        description: 'Ringed Centaur orbiting between Saturn and Uranus (15.8 AU).',
        massMsun: 1e-12, semiMajorAu: 15.822, eccentricity: 0.1721,
        inclinationDeg: 23.38, phaseRad: 3.5,
        physicalRadius: 125e3 / SI.AU_M, visualRadius: 0.11, color: '#9ca3af', units,
        hasRings: true, ringColor: '#cbd5e1', ringInner: 1.5, ringOuter: 1.78, obliquity: 0.4,
      });

      const comet67p = createOrbitingBody({
        id: 'comet_67p', name: '67P/Churyumov–Gerasimenko', kind: 'comet', parent: sun,
        description: 'Jupiter-family comet visited by ESA Rosetta (6.44 yr period).',
        massMsun: 5e-18, semiMajorAu: 3.4628, eccentricity: 0.641,
        inclinationDeg: 7.04, phaseRad: 1.1,
        physicalRadius: 2.1e3 / SI.AU_M, visualRadius: 0.09, color: '#a8d8ea', units,
        isTestParticle: true,
      });

      const oumuamua = createOrbitingBody({
        id: 'oumuamua', name: "1I/'Oumuamua", kind: 'comet', parent: sun,
        description: 'First known interstellar visitor (hyperbolic e = 1.201, i = 122.7°).',
        massMsun: 1e-20, semiMajorAu: 2.2, eccentricity: 0.3,
        inclinationDeg: 122.74, phaseRad: 2.0,
        physicalRadius: 200 / SI.AU_M, visualRadius: 0.095, color: '#d4a373', units,
        isTestParticle: true,
      });

      const borisov = createOrbitingBody({
        id: 'borisov', name: '2I/Borisov', kind: 'comet', parent: sun,
        description: 'First interstellar comet (hyperbolic e = 3.356, active CO/H₂O coma).',
        massMsun: 1e-19, semiMajorAu: 3.0, eccentricity: 0.4,
        inclinationDeg: 44.05, phaseRad: 4.1,
        physicalRadius: 500 / SI.AU_M, visualRadius: 0.1, color: '#7dd3fc', units,
        isTestParticle: true,
      });

      const halley = createOrbitingBody({
        id: 'halley', name: "1P/Halley", kind: 'comet', parent: sun,
        description: 'Periodic comet (75.3 yr) with extreme eccentricity e = 0.967.',
        massMsun: 1e-16, semiMajorAu: 17.834, eccentricity: 0.9671,
        inclinationDeg: 18.5, phaseRad: 2.7,
        physicalRadius: 5.5e3 / SI.AU_M, visualRadius: 0.12, color: '#a5f3fc', units,
        isTestParticle: true,
      });

      const haleBopp = createOrbitingBody({
        id: 'hale_bopp', name: 'C/1995 O1 (Hale–Bopp)', kind: 'comet', parent: sun,
        description: 'Great long-period comet (~2,530 yr orbit, e = 0.995, i = 89.4°).',
        massMsun: 1e-16, semiMajorAu: 186.0, eccentricity: 0.995,
        inclinationDeg: 89.43, phaseRad: 1.9,
        physicalRadius: 30e3 / SI.AU_M, visualRadius: 0.125, color: '#bae6fd', units,
        isTestParticle: true,
      });

      const ixion = createOrbitingBody({
        id: 'ixion', name: '28978 Ixion', kind: 'dwarf_planet', parent: sun,
        description: 'Plutino Kuiper dwarf planet candidate (39.6 AU, 2:3 resonance with Neptune).',
        massMsun: 2.0e-10, semiMajorAu: 39.649, eccentricity: 0.2412,
        inclinationDeg: 19.60, phaseRad: 1.3,
        physicalRadius: 354e3 / SI.AU_M, visualRadius: 0.13, color: '#c4a490', units,
      });

      const varuna = createOrbitingBody({
        id: 'varuna', name: '20000 Varuna', kind: 'dwarf_planet', parent: sun,
        description: 'Fast-spinning cubewano (6.34 hr period, ~42.9 AU).',
        massMsun: 1.8e-10, semiMajorAu: 42.905, eccentricity: 0.0562,
        inclinationDeg: 17.21, phaseRad: 3.7,
        physicalRadius: 334e3 / SI.AU_M, visualRadius: 0.13, color: '#bfa693', units,
      });

      const vp113 = createOrbitingBody({
        id: 'vp113', name: '2012 VP113 (Biden)', kind: 'dwarf_planet', parent: sun,
        description: 'Inner Oort Cloud sednoid (perihelion 80.5 AU, a ≈ 262 AU, e = 0.69).',
        massMsun: 1.5e-10, semiMajorAu: 262.0, eccentricity: 0.6929,
        inclinationDeg: 24.05, phaseRad: 2.2,
        physicalRadius: 287e3 / SI.AU_M, visualRadius: 0.135, color: '#d48c7a', units,
      });

      const leleaku = createOrbitingBody({
        id: 'leleaku', name: 'Leleākūhonua (2015 TG387)', kind: 'dwarf_planet', parent: sun,
        description: 'Extreme Inner Oort Cloud TNO (65–2,115 AU, ~36,000 yr orbit).',
        massMsun: 3e-11, semiMajorAu: 1090.0, eccentricity: 0.9403,
        inclinationDeg: 11.67, phaseRad: 0.7,
        physicalRadius: 150e3 / SI.AU_M, visualRadius: 0.125, color: '#b89488', units,
      });

      const parkerProbe = createOrbitingBody({
        id: 'parker_probe', name: 'Parker Solar Probe', kind: 'comet', parent: sun,
        description: 'Closest human spacecraft to the Sun (q ≈ 0.046 AU, e = 0.881).',
        massMsun: 0, semiMajorAu: 0.388, eccentricity: 0.881,
        inclinationDeg: 3.40, phaseRad: 1.0,
        physicalRadius: 1e-8, visualRadius: 0.065, color: '#fde047', units,
        isTestParticle: true,
      });

      bodies.push(
        mercury, venus, earth, moon, mars, vesta, ceres, pallas,
        jupiter, saturn, chariklo, uranus, neptune,
        pluto, orcus, ixion, haumea, varuna, quaoar, makemake, gonggong, eris, vp113, sedna, leleaku,
        halley, comet67p, haleBopp, oumuamua, borisov, parkerProbe,
      );

      // Main Asteroid Belt with REAL Kirkwood Gaps (3:1 @ 2.50 AU, 5:2 @ 2.82 AU, 7:3 @ 2.95 AU, 2:1 @ 3.27 AU!)
      const rng = mulberry32(42);
      const kirkwoodGaps: [number, number][] = [[2.50, 0.06], [2.82, 0.045], [2.95, 0.035], [3.27, 0.055]];
      let placed = 0;
      let guard = 0;
      while (placed < 190 && guard < 1200) {
        guard++;
        const a = 2.12 + rng() * 1.24;
        if (kirkwoodGaps.some(([center, halfW]) => Math.abs(a - center) < halfW)) continue;
        const e = rng() * 0.14;
        const inc = (rng() - 0.5) * 14;
        const phase = rng() * Math.PI * 2;
        bodies.push(
          createOrbitingBody({
            id: `ast_${placed}`,
            name: `Asteroid #${placed + 1}`,
            kind: 'asteroid',
            parent: sun,
            massMsun: 0,
            semiMajorAu: a,
            eccentricity: e,
            inclinationDeg: inc,
            phaseRad: phase,
            physicalRadius: 1e-6,
            visualRadius: 0.045,
            color: '#9ca3af',
            units,
            isTestParticle: true,
          }),
        );
        placed++;
      }

      // Jupiter L4 (Greek) & L5 (Trojan) Asteroid Camps (±60° ahead/behind Jupiter!)
      const jupPhase = Math.atan2(-jupiter.z, jupiter.x);
      for (let ti = 0; ti < 48; ti++) {
        const isL4 = ti < 24;
        const lagOffset = (isL4 ? 1 : -1) * (Math.PI / 3);
        const spread = (rng() - 0.5) * 0.34;
        const a = 5.18 + (rng() - 0.5) * 0.24;
        bodies.push(
          createOrbitingBody({
            id: `trojan_${isL4 ? 'L4' : 'L5'}_${ti}`,
            name: `${isL4 ? 'Greek (L4)' : 'Trojan (L5)'} #${(ti % 24) + 1}`,
            kind: 'asteroid',
            parent: sun,
            massMsun: 0,
            semiMajorAu: a,
            eccentricity: rng() * 0.08,
            inclinationDeg: (rng() - 0.5) * 16,
            phaseRad: jupPhase + lagOffset + spread,
            physicalRadius: 1e-6,
            visualRadius: 0.055,
            color: isL4 ? '#c4b5a0' : '#a8a29e',
            units,
            isTestParticle: true,
          }),
        );
      }

      // Neptune L4 & L5 Trojans (±60° ahead/behind Neptune at ~30.1 AU!)
      const nepPhase = Math.atan2(-neptune.z, neptune.x);
      for (let ni = 0; ni < 16; ni++) {
        const isL4 = ni < 8;
        bodies.push(
          createOrbitingBody({
            id: `ntrojan_${isL4 ? 'L4' : 'L5'}_${ni}`,
            name: `Neptune ${isL4 ? 'L4' : 'L5'} Trojan #${(ni % 8) + 1}`,
            kind: 'asteroid',
            parent: sun,
            massMsun: 0,
            semiMajorAu: 30.11 + (rng() - 0.5) * 0.25,
            eccentricity: rng() * 0.06,
            inclinationDeg: (rng() - 0.5) * 20,
            phaseRad: nepPhase + (isL4 ? 1 : -1) * (Math.PI / 3) + (rng() - 0.5) * 0.3,
            physicalRadius: 1e-6,
            visualRadius: 0.08,
            color: '#93c5fd',
            units,
            isTestParticle: true,
          }),
        );
      }

      // Hilda Asteroids (3:2 resonance with Jupiter at ~3.97 AU forming the real 3-cornered triangle!)
      for (let hi = 0; hi < 36; hi++) {
        const corner = hi % 3;
        const cornerAngle = jupPhase + (corner * 2 * Math.PI) / 3 + (rng() - 0.5) * 0.28;
        bodies.push(
          createOrbitingBody({
            id: `hilda_${hi}`,
            name: `Hilda #${hi + 1}`,
            kind: 'asteroid',
            parent: sun,
            massMsun: 0,
            semiMajorAu: 3.97 + (rng() - 0.5) * 0.16,
            eccentricity: 0.07 + rng() * 0.15,
            inclinationDeg: (rng() - 0.5) * 14,
            phaseRad: cornerAngle,
            physicalRadius: 1e-6,
            visualRadius: 0.055,
            color: '#b8a99a',
            units,
            isTestParticle: true,
          }),
        );
      }

      centerMomentum(bodies);

      return {
        bodies,
        config: {
          units,
          integrator: 'yoshida4',
          relativistic1PN: true,
          softening: 1e-5,
          dt: 0.0025,
          substeps: 4,
          sceneScale: 4.5,
          darkMatterEnabled: false,
          stellarEvolutionEnabled: false,
          collisionMode: 'disrupt',
        },
      };
    },
  },
  {
    id: 'black_hole_lab',
    title: 'Black Hole Lab (Sgr A*)',
    scaleLabel: '100 – 4,000 AU',
    subtitle: '4.297M M☉ SMBH, Relativistic Precession, S-Stars & Accretion Disk',
    defaultCameraDist: 42,
    build: () => {
      const units = 'au_yr_msun' as const;
      const bhMass = 4.297e6; // Sagittarius A* (GRAVITY/EHT 2022–2024 consensus)
      const rs = schwarzschildRadiusSim(bhMass, units);

      const sgrA: Body = {
        id: 'sgr_a',
        name: 'Sagittarius A*',
        kind: 'smbh',
        description: 'Galactic Center supermassive black hole (4.297×10⁶ M☉, Rs ≈ 0.085 AU).',
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0,
        mass: bhMass,
        initialMass: bhMass,
        physicalRadius: rs,
        visualRadius: 1.55,
        color: '#050508',
        spectralClass: 'SMBH (Kerr/Schwarzschild)',
        evolutionStage: 'black_hole',
        ageYr: 1.3e10,
        trail: [],
        alive: true,
      };

      const bodies: Body[] = [sgrA];

      // S2 star: real high-eccentricity star (a ~ 1020 AU, e = 0.8846, period ~ 16.05 yr)
      const s2 = createOrbitingBody({
        id: 's2', name: 'S2 (S0-2)', kind: 'star', parent: sgrA,
        description: 'Famous B0V star reaching 7,650 km/s (2.55% c) at periapsis with visible Schwarzschild precession.',
        massMsun: 14.0, semiMajorAu: 1020, eccentricity: 0.8846,
        inclinationDeg: 18, phaseRad: 0.3,
        physicalRadius: 7 * ASTRO.R_SUN_AU, visualRadius: 0.38, color: '#93c5fd', units,
      });

      const s62 = createOrbitingBody({
        id: 's62', name: 'S62', kind: 'star', parent: sgrA,
        description: 'Ultra-close high-eccentricity star skimming near the relativistic core.',
        massMsun: 6.2, semiMajorAu: 740, eccentricity: 0.91,
        inclinationDeg: -26, phaseRad: 2.2,
        physicalRadius: 3.5 * ASTRO.R_SUN_AU, visualRadius: 0.3, color: '#bae6fd', units,
      });

      const s14 = createOrbitingBody({
        id: 's14', name: 'S14', kind: 'star', parent: sgrA,
        description: 'Extreme eccentricity S-star plunging near the tidal disruption radius.',
        massMsun: 4.5, semiMajorAu: 1450, eccentricity: 0.84,
        inclinationDeg: 42, phaseRad: 4.0,
        physicalRadius: 2.8 * ASTRO.R_SUN_AU, visualRadius: 0.28, color: '#fef08a', units,
      });

      const doomedStar = createOrbitingBody({
        id: 'g2', name: 'G2 Cloud / Rogue Star', kind: 'red_giant', parent: sgrA,
        description: 'Low-mass object spiraling close to the tidal disruption threshold.',
        massMsun: 0.85, semiMajorAu: 460, eccentricity: 0.62,
        inclinationDeg: 6, phaseRad: 1.4,
        physicalRadius: 25, visualRadius: 0.26, color: '#fb923c', units,
      });
      // Give G2 slight drag/sub-orbital velocity so it spirals or precesses tightly
      doomedStar.vx *= 0.88;
      doomedStar.vz *= 0.88;

      bodies.push(s2, s62, s14, doomedStar);

      // Orbiting hot plasma / planetesimal ring around the accretion torus (250 particles)
      const rng = mulberry32(99);
      for (let i = 0; i < 240; i++) {
        const a = 180 + rng() * 420;
        const e = rng() * 0.08;
        const inc = (rng() - 0.5) * 6;
        const phase = rng() * Math.PI * 2;
        bodies.push(
          createOrbitingBody({
            id: `disk_${i}`,
            name: `Accretion Clump #${i + 1}`,
            kind: 'asteroid',
            parent: sgrA,
            massMsun: 0,
            semiMajorAu: a,
            eccentricity: e,
            inclinationDeg: inc,
            phaseRad: phase,
            physicalRadius: 0.01,
            visualRadius: 0.075,
            color: i % 3 === 0 ? '#fde047' : '#f97316',
            units,
            isTestParticle: true,
          }),
        );
      }

      centerMomentum(bodies);

      return {
        bodies,
        config: {
          units,
          integrator: 'yoshida4',
          relativistic1PN: true,
          softening: 5.0,
          dt: 0.015,
          substeps: 4,
          sceneScale: 0.018,
          darkMatterEnabled: false,
          stellarEvolutionEnabled: false,
          collisionMode: 'disrupt',
        },
      };
    },
  },
  {
    id: 'milky_way',
    title: 'Milky Way Galaxy',
    scaleLabel: '0.5 – 40 kpc',
    subtitle: 'Barred spiral galaxy with SMBH + toggleable NFW Dark Matter Halo',
    defaultCameraDist: 56,
    build: () => {
      const units = 'kpc_myr_msun' as const;
      const G = getG(units);
      const smbhMass = 4.297e6;
      const bulgeMass = 4.2e10; // Galactic bulge + inner disk baryonic core
      const haloMass = 9.5e11;
      const scaleRadiusKpc = 14.0;
      const normFactor = Math.log(11) - 10 / 11;
      const m0 = haloMass / normFactor;

      const sgrA: Body = {
        id: 'mw_core',
        name: 'Galactic Core (Sgr A* + Bulge)',
        kind: 'smbh',
        description: 'Central supermassive black hole embedded in the Milky Way stellar bulge.',
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0,
        mass: smbhMass + bulgeMass,
        initialMass: smbhMass + bulgeMass,
        physicalRadius: 0.25,
        visualRadius: 1.1,
        color: '#fef08a',
        spectralClass: 'Galactic Nucleus + SMBH',
        evolutionStage: 'black_hole',
        ageYr: 1.36e10,
        trail: [],
        halo: {
          enabled: true,
          haloMassMsun: haloMass,
          scaleRadiusKpc,
        },
        alive: true,
      };

      const bodies: Body[] = [sgrA];
      const rng = mulberry32(2026);
      const totalStars = 1500;
      const arms = 4;

      // Add a Solar Neighborhood marker star at 8.18 kpc!
      const rSun = 8.18;
      const uSun = rSun / scaleRadiusKpc;
      const mHaloSun = m0 * (Math.log(1 + uSun) - uSun / (1 + uSun));
      const vSun = Math.sqrt((G * (sgrA.mass + mHaloSun)) / rSun);
      bodies.push({
        id: 'sol_marker',
        name: 'Solar Neighborhood (8.2 kpc)',
        kind: 'star',
        description: 'Location of our Solar System in the Orion Spur (~220 km/s orbital speed).',
        x: rSun, y: 0, z: 0,
        vx: 0, vy: 0, vz: -vSun,
        ax: 0, ay: 0, az: 0,
        mass: 1.0,
        initialMass: 1.0,
        physicalRadius: 0.01,
        visualRadius: 0.24,
        color: '#38bdf8',
        temperatureK: 5772,
        luminosityLsun: 1.0,
        spectralClass: 'G2V (Orion Spur)',
        evolutionStage: 'main_sequence',
        ageYr: 4.6e9,
        isTestParticle: true,
        trail: [],
        primaryId: sgrA.id,
        alive: true,
      });

      for (let i = 0; i < totalStars; i++) {
        const isBulge = i < 220;
        const r = isBulge
          ? 0.4 + Math.pow(rng(), 1.6) * 3.0
          : 2.0 + Math.pow(rng(), 0.95) * 20.0;

        const armIndex = i % arms;
        const armAngle = (armIndex / arms) * Math.PI * 2;
        const spiralTwist = r * 0.34;
        const scatter = isBulge ? rng() * Math.PI * 2 : (rng() - 0.5) * (0.45 + 0.02 * r);
        const theta = armAngle + spiralTwist + scatter;

        const x = r * Math.cos(theta);
        const z = r * Math.sin(theta);
        const y = (rng() - 0.5) * (isBulge ? 1.1 : 0.38 * Math.exp(-r / 12));

        const u = r / scaleRadiusKpc;
        const mHaloEnc = m0 * (Math.log(1 + u) - u / (1 + u));
        const vCirc = Math.sqrt((G * (sgrA.mass + mHaloEnc)) / Math.max(r, 0.3));
        const vPerturb = 1 + (rng() - 0.5) * 0.06;

        const vx = Math.sin(theta) * vCirc * vPerturb;
        const vz = -Math.cos(theta) * vCirc * vPerturb;
        const vy = (rng() - 0.5) * 0.012;

        // Blue hot OB stars in outer spiral arms, warm yellow/orange in bulge
        const color = isBulge
          ? '#fde68a'
          : rng() < 0.35
            ? '#7dd3fc'
            : rng() < 0.7
              ? '#e0f2fe'
              : '#fcd34d';

        bodies.push({
          id: `mw_star_${i}`,
          name: `Spiral Star #${i + 1}`,
          kind: 'galaxy_particle',
          x, y, z, vx, vy, vz,
          ax: 0, ay: 0, az: 0,
          mass: 0,
          initialMass: 1,
          physicalRadius: 0.005,
          visualRadius: isBulge ? 0.1 : 0.085,
          color,
          ageYr: 5e9,
          isTestParticle: true,
          trail: [],
          primaryId: sgrA.id,
          alive: true,
        });
      }

      return {
        bodies,
        config: {
          units,
          integrator: 'verlet',
          relativistic1PN: false,
          softening: 0.35,
          dt: 0.35,
          substeps: 2,
          sceneScale: 1.5,
          darkMatterEnabled: true,
          stellarEvolutionEnabled: false,
          collisionMode: 'none',
        },
      };
    },
  },
  {
    id: 'galaxy_collision',
    title: 'Milky Way × Andromeda',
    scaleLabel: '10 – 120 kpc',
    subtitle: 'Major galactic merger with tidal tails & dual SMBH cores',
    defaultCameraDist: 82,
    build: () => {
      const units = 'kpc_myr_msun' as const;
      const G = getG(units);
      const bodies: Body[] = [];
      const rng = mulberry32(777);

      const spawnGalaxy = (
        idPrefix: string,
        name: string,
        coreMass: number,
        haloMass: number,
        cx: number, cy: number, cz: number,
        cvx: number, cvy: number, cvz: number,
        tiltX: number,
        tiltZ: number,
        starCount: number,
        palette: [string, string],
      ) => {
        const rs = 12.0;
        const norm = Math.log(11) - 10 / 11;
        const m0 = haloMass / norm;

        const core: Body = {
          id: `${idPrefix}_core`,
          name,
          kind: 'smbh',
          description: `Galactic core + bulge (${(coreMass / 1e10).toFixed(1)}×10¹⁰ M☉ baryonic + DM halo).`,
          x: cx, y: cy, z: cz,
          vx: cvx, vy: cvy, vz: cvz,
          ax: 0, ay: 0, az: 0,
          mass: coreMass,
          initialMass: coreMass,
          physicalRadius: 0.4,
          visualRadius: 1.05,
          color: palette[0],
          spectralClass: 'Galactic Core (SMBH)',
          evolutionStage: 'black_hole',
          ageYr: 1.3e10,
          trail: [],
          halo: {
            enabled: true,
            haloMassMsun: haloMass,
            scaleRadiusKpc: rs,
          },
          alive: true,
        };
        bodies.push(core);

        const cosX = Math.cos(tiltX), sinX = Math.sin(tiltX);
        const cosZ = Math.cos(tiltZ), sinZ = Math.sin(tiltZ);

        const rotate = (x: number, y: number, z: number): [number, number, number] => {
          const y1 = y * cosX - z * sinX;
          const z1 = y * sinX + z * cosX;
          const x2 = x * cosZ - y1 * sinZ;
          const y2 = x * sinZ + y1 * cosZ;
          return [x2, y2, z1];
        };

        for (let i = 0; i < starCount; i++) {
          const r = 1.2 + Math.pow(rng(), 0.9) * 14.5;
          const arm = (i % 2) * Math.PI;
          const theta = arm + r * 0.35 + (rng() - 0.5) * 0.55;
          const lx = r * Math.cos(theta);
          const lz = r * Math.sin(theta);
          const ly = (rng() - 0.5) * 0.45;

          const u = r / rs;
          const mHalo = m0 * (Math.log(1 + u) - u / (1 + u));
          const v = Math.sqrt((G * (coreMass + mHalo)) / Math.max(r, 0.5));
          const lvx = Math.sin(theta) * v;
          const lvz = -Math.cos(theta) * v;

          const [rx, ry, rz] = rotate(lx, ly, lz);
          const [rvx, rvy, rvz] = rotate(lvx, 0, lvz);

          bodies.push({
            id: `${idPrefix}_s_${i}`,
            name: `${name} Star #${i + 1}`,
            kind: 'galaxy_particle',
            x: cx + rx, y: cy + ry, z: cz + rz,
            vx: cvx + rvx, vy: cvy + rvy, vz: cvz + rvz,
            ax: 0, ay: 0, az: 0,
            mass: 0,
            initialMass: 1,
            physicalRadius: 0.01,
            visualRadius: 0.09,
            color: i % 3 === 0 ? palette[0] : palette[1],
            ageYr: 8e9,
            isTestParticle: true,
            trail: [],
            primaryId: core.id,
            alive: true,
          });
        }
      };

      spawnGalaxy(
        'mw', 'Milky Way Core', 4.5e10, 6.5e11,
        -22, -2, -6,
        0.055, 0.005, 0.032,
        0.25, 0.15,
        650,
        ['#fde68a', '#7dd3fc'],
      );

      spawnGalaxy(
        'm31', 'Andromeda (M31) Core', 6.5e10, 9.0e11,
        22, 3, 6,
        -0.042, -0.004, -0.025,
        -0.65, -0.35,
        800,
        ['#fed7aa', '#a5b4fc'],
      );

      centerMomentum(bodies);

      return {
        bodies,
        config: {
          units,
          integrator: 'verlet',
          relativistic1PN: false,
          softening: 0.85,
          dt: 0.5,
          substeps: 2,
          sceneScale: 1.0,
          darkMatterEnabled: true,
          stellarEvolutionEnabled: false,
          collisionMode: 'none',
        },
      };
    },
  },
  {
    id: 'trappist1',
    title: 'TRAPPIST-1 System',
    scaleLabel: '0.01 – 0.08 AU',
    subtitle: 'Ultra-cool M8V dwarf with 7 resonant Earth-sized exoplanets',
    defaultCameraDist: 38,
    build: () => {
      const units = 'au_yr_msun' as const;
      const star = makeStar(
        'trappist_a',
        'TRAPPIST-1',
        0.0898,
        0, 0, 0, 0, 0, 0,
        0.85,
        'Ultra-cool M8V red dwarf (~2,566 K); 7 terrestrial planets packed inside 0.062 AU.',
      );
      star.temperatureK = 2566;
      star.luminosityLsun = 0.000553;
      star.color = '#ff6a45';
      star.spectralClass = 'M8V';

      const bodies: Body[] = [star];
      const planets: Array<[string, number, number, number, string, string]> = [
        ['TRAPPIST-1b', 0.01154, 1.374, 0.0062, '#fb7185', 'Super-heated inner rocky world (1.51 d period).'],
        ['TRAPPIST-1c', 0.01580, 1.308, 0.0065, '#f97316', 'Dense Venus-like inner rocky planet.'],
        ['TRAPPIST-1d', 0.02227, 0.388, 0.0084, '#facc15', 'Sub-Earth near inner edge of habitable zone.'],
        ['TRAPPIST-1e', 0.02925, 0.692, 0.0051, '#34d399', 'Prime Earth-mass habitable zone candidate!'],
        ['TRAPPIST-1f', 0.03849, 1.039, 0.0101, '#38bdf8', 'Habitable zone ocean/ice world.'],
        ['TRAPPIST-1g', 0.04683, 1.321, 0.0021, '#60a5fa', 'Largest planet in system; outer habitable zone.'],
        ['TRAPPIST-1h', 0.06189, 0.326, 0.0057, '#cbd5e1', 'Cold outer ice-covered resonant planet (18.8 d period).'],
      ];

      planets.forEach(([name, a, mEarth, e, color, desc], idx) => {
        bodies.push(
          createOrbitingBody({
            id: `trap_${idx}`,
            name,
            kind: 'planet',
            description: desc,
            parent: star,
            massMsun: mEarth * ASTRO.M_EARTH_MSUN,
            semiMajorAu: a,
            eccentricity: e,
            inclinationDeg: (idx % 2 === 0 ? 1 : -1) * 0.25,
            phaseRad: idx * 1.15,
            physicalRadius: ASTRO.R_EARTH_AU,
            visualRadius: 0.22 + (mEarth > 1 ? 0.06 : 0),
            color,
            units,
          }),
        );
      });

      centerMomentum(bodies);

      return {
        bodies,
        config: {
          units,
          integrator: 'yoshida4',
          relativistic1PN: true,
          softening: 1e-6,
          dt: 0.00015,
          substeps: 4,
          sceneScale: 240,
          darkMatterEnabled: false,
          stellarEvolutionEnabled: false,
          collisionMode: 'merge',
        },
      };
    },
  },
  {
    id: 'binary_stars',
    title: 'Binary Star System',
    scaleLabel: '0.3 – 12 AU',
    subtitle: 'G+K eccentric binary pair with S-type & P-type circumbinary planets',
    defaultCameraDist: 44,
    build: () => {
      const units = 'au_yr_msun' as const;
      const G = getG(units);
      const m1 = 1.15;
      const m2 = 0.78;
      const aBin = 1.2;
      const eBin = 0.28;
      const rPeri = aBin * (1 - eBin);
      const vRel = Math.sqrt((G * (m1 + m2) / aBin) * ((1 + eBin) / (1 - eBin)));

      const starA = makeStar(
        'star_a', 'Alpha Primary (G0V)', m1,
        -(m2 / (m1 + m2)) * rPeri, 0, 0,
        0, 0, (m2 / (m1 + m2)) * vRel,
        0.55,
        'F/G-type primary star in a 0.95-year eccentric binary.',
      );
      const starB = makeStar(
        'star_b', 'Beta Companion (K2V)', m2,
        (m1 / (m1 + m2)) * rPeri, 0, 0,
        0, 0, -(m1 / (m1 + m2)) * vRel,
        0.44,
        'Orange K-type companion orbiting the shared barycenter.',
      );

      // Virtual barycenter reference for P-type circumbinary planets
      const baryRef: Body = {
        ...starA,
        id: 'bary',
        name: 'Binary Barycenter',
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
        mass: m1 + m2,
      };

      const p1 = createOrbitingBody({
        id: 'circ_1', name: 'Kepler-16b Analog', kind: 'gas_giant', parent: baryRef,
        description: 'Circumbinary (P-type) planet orbiting outside the binary stability limit.',
        massMsun: ASTRO.M_JUPITER_MSUN * 0.4, semiMajorAu: 4.2, eccentricity: 0.04,
        inclinationDeg: 1.8, phaseRad: 1.1,
        physicalRadius: 6 * ASTRO.R_EARTH_AU, visualRadius: 0.34, color: '#a78bfa', units,
        hasRings: true, ringColor: '#c4b5fd', ringInner: 1.4, ringOuter: 2.1, obliquity: 0.25,
      });

      const p2 = createOrbitingBody({
        id: 'circ_2', name: 'Tatooine Prime', kind: 'planet', parent: baryRef,
        description: 'Circumbinary terrestrial planet experiencing double sunsets.',
        massMsun: ASTRO.M_EARTH_MSUN * 1.4, semiMajorAu: 6.4, eccentricity: 0.02,
        inclinationDeg: -0.9, phaseRad: 3.8,
        physicalRadius: 1.15 * ASTRO.R_EARTH_AU, visualRadius: 0.24, color: '#f59e0b', units,
      });

      const p3 = createOrbitingBody({
        id: 'circ_3', name: 'Outer Ice Giant', kind: 'gas_giant', parent: baryRef,
        description: 'Distant circumbinary ice giant.',
        massMsun: ASTRO.M_JUPITER_MSUN * 0.12, semiMajorAu: 9.8, eccentricity: 0.06,
        inclinationDeg: 4.2, phaseRad: 5.2,
        physicalRadius: 4 * ASTRO.R_EARTH_AU, visualRadius: 0.28, color: '#38bdf8', units,
      });

      const bodies = [starA, starB, p1, p2, p3];
      centerMomentum(bodies);

      return {
        bodies,
        config: {
          units,
          integrator: 'yoshida4',
          relativistic1PN: true,
          softening: 1e-4,
          dt: 0.002,
          substeps: 4,
          sceneScale: 3.2,
          darkMatterEnabled: false,
          stellarEvolutionEnabled: false,
          collisionMode: 'disrupt',
        },
      };
    },
  },
  {
    id: 'stellar_evolution',
    title: 'Stellar Evolution & Supernovae',
    scaleLabel: '1 – 15 AU',
    subtitle: 'Watch massive stars swell into Red Giants & collapse into Neutron Stars / BHs',
    defaultCameraDist: 42,
    build: () => {
      const units = 'au_yr_msun' as const;
      const hyper = makeStar(
        'hypergiant', 'Betelgeuse (18 M☉ Red Supergiant)', 18.0,
        0, 0, 0, 0, 0, 0,
        0.95,
        'M1-2 Ia-ab red supergiant (~16.5–19 M☉) nearing core collapse.',
      );
      // Pre-age to 94% of main-sequence lifetime so user sees Red Supergiant + collapse quickly!
      hyper.ageYr = (hyper.mainSeqLifetimeYr ?? 5e6) * 0.94;

      const companion = createOrbitingBody({
        id: 'b_star', name: 'Rigel-B Analog (11 M☉)', kind: 'star', parent: hyper,
        description: 'B-type star destined to explode as a Core-Collapse Supernova -> Neutron Star.',
        massMsun: 11.0, semiMajorAu: 6.2, eccentricity: 0.08,
        inclinationDeg: 3.5, phaseRad: 0.4,
        physicalRadius: 4.5 * ASTRO.R_SUN_AU, visualRadius: 0.56, color: '#93c5fd', units,
      });
      companion.ageYr = (companion.mainSeqLifetimeYr ?? 1.2e7) * 0.85;

      const planet1 = createOrbitingBody({
        id: 'exo_1', name: 'Inner Super-Earth', kind: 'planet', parent: hyper,
        description: 'Watch how sudden mass loss during supernova unbinds or eccentricizes this orbit!',
        massMsun: ASTRO.M_EARTH_MSUN * 3, semiMajorAu: 2.8, eccentricity: 0.02,
        inclinationDeg: 0, phaseRad: 2.6,
        physicalRadius: 1.5 * ASTRO.R_EARTH_AU, visualRadius: 0.22, color: '#34d399', units,
      });

      const planet2 = createOrbitingBody({
        id: 'exo_2', name: 'Outer Gas Giant', kind: 'gas_giant', parent: hyper,
        description: 'Circumbinary/outer giant riding the shockwave.',
        massMsun: ASTRO.M_JUPITER_MSUN * 2, semiMajorAu: 9.5, eccentricity: 0.04,
        inclinationDeg: -2.0, phaseRad: 4.4,
        physicalRadius: 11 * ASTRO.R_EARTH_AU, visualRadius: 0.38, color: '#f59e0b', units,
      });

      const bodies = [hyper, companion, planet1, planet2];
      centerMomentum(bodies);

      return {
        bodies,
        config: {
          units,
          integrator: 'yoshida4',
          relativistic1PN: false,
          softening: 1e-4,
          dt: 0.002,
          substeps: 4,
          sceneScale: 2.6,
          darkMatterEnabled: false,
          stellarEvolutionEnabled: true,
          stellarEvolutionRate: 1.5e7,
          collisionMode: 'disrupt',
        },
      };
    },
  },
  {
    id: 'sandbox',
    title: 'N-Body Sandbox',
    scaleLabel: '0.1 – 50 AU',
    subtitle: 'Click & drag in 3D space to slingshot stars, planets, and black holes',
    defaultCameraDist: 36,
    build: () => {
      const units = 'au_yr_msun' as const;
      const sun = makeStar(
        'sb_sun', 'Central Star (1.0 M☉)', 1.0,
        0, 0, 0, 0, 0, 0, 0.65,
        'Starting anchor star. Use the Spawner on the left to launch planets, stars, or black holes!',
      );
      const starterPlanet = createOrbitingBody({
        id: 'sb_earth', name: 'Test Planet', kind: 'planet', parent: sun,
        massMsun: ASTRO.M_EARTH_MSUN, semiMajorAu: 1.8, eccentricity: 0.05,
        inclinationDeg: 0, phaseRad: 1.0,
        physicalRadius: ASTRO.R_EARTH_AU, visualRadius: 0.22, color: '#38bdf8', units,
      });
      const bodies = [sun, starterPlanet];
      centerMomentum(bodies);
      return {
        bodies,
        config: {
          units,
          integrator: 'yoshida4',
          relativistic1PN: false,
          softening: 1e-4,
          dt: 0.0025,
          substeps: 4,
          sceneScale: 4.5,
          darkMatterEnabled: false,
          stellarEvolutionEnabled: false,
          collisionMode: 'disrupt',
        },
      };
    },
  },
];
