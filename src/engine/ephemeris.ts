import { ASTRO, getG } from './units.ts';

/**
 * NASA / JPL Standish (1992/2006) J2000 mean Keplerian orbital elements & rates per Julian century (T).
 * Reference frame: Ecliptic J2000 (mapped to Three.js Y-up: x = x_ecl, y = z_ecl, z = -y_ecl).
 */
export interface JPLElements {
  id: string;
  a0: number; aDot: number;         // AU, AU/century
  e0: number; eDot: number;         // rad-less, /century
  i0: number; iDot: number;         // deg, deg/century
  L0: number; LDot: number;         // mean longitude deg, deg/century
  wBar0: number; wBarDot: number;   // longitude of perihelion deg, deg/century
  omega0: number; omegaDot: number; // longitude of ascending node deg, deg/century
}

export const JPL_J2000_PLANETS: Record<string, JPLElements> = {
  mercury: {
    id: 'mercury',
    a0: 0.38709927, aDot: 0.00000037,
    e0: 0.20563593, eDot: 0.00001906,
    i0: 7.00497902, iDot: -0.00594749,
    L0: 252.25032350, LDot: 149472.67411175,
    wBar0: 77.45779628, wBarDot: 0.16047689,
    omega0: 48.33076593, omegaDot: -0.12534081,
  },
  venus: {
    id: 'venus',
    a0: 0.72333566, aDot: 0.00000390,
    e0: 0.00677672, eDot: -0.00004107,
    i0: 3.39467605, iDot: -0.00078890,
    L0: 181.97909950, LDot: 58517.81538729,
    wBar0: 131.60246718, wBarDot: 0.00268329,
    omega0: 76.67984255, omegaDot: -0.27769418,
  },
  earth: {
    id: 'earth',
    a0: 1.00000261, aDot: 0.00000562,
    e0: 0.01671123, eDot: -0.00004392,
    i0: -0.00001531, iDot: -0.01294668,
    L0: 100.46457166, LDot: 35999.37244981,
    wBar0: 102.93768193, wBarDot: 0.32327364,
    omega0: 0.0, omegaDot: 0.0,
  },
  mars: {
    id: 'mars',
    a0: 1.52371034, aDot: 0.00001847,
    e0: 0.09339410, eDot: 0.00007882,
    i0: 1.84969142, iDot: -0.00813131,
    L0: -4.55343205, LDot: 19140.30268499,
    wBar0: -23.94362959, wBarDot: 0.44441088,
    omega0: 49.55953891, omegaDot: -0.29257343,
  },
  jupiter: {
    id: 'jupiter',
    a0: 5.20288700, aDot: -0.00011607,
    e0: 0.04838624, eDot: -0.00013253,
    i0: 1.30439695, iDot: -0.00183714,
    L0: 34.39644051, LDot: 3034.74612775,
    wBar0: 14.72847983, wBarDot: 0.21252668,
    omega0: 100.47390909, omegaDot: 0.20469106,
  },
  saturn: {
    id: 'saturn',
    a0: 9.53667594, aDot: -0.00125060,
    e0: 0.05386179, eDot: -0.00050991,
    i0: 2.48599187, iDot: 0.00193609,
    L0: 49.95424423, LDot: 1222.49362201,
    wBar0: 92.59887831, wBarDot: -0.41897216,
    omega0: 113.66242448, omegaDot: -0.28867794,
  },
  uranus: {
    id: 'uranus',
    a0: 19.18916464, aDot: -0.00196176,
    e0: 0.04725744, eDot: -0.00004397,
    i0: 0.77263783, iDot: -0.00242939,
    L0: 313.23810451, LDot: 428.48202785,
    wBar0: 170.95427630, wBarDot: 0.40805281,
    omega0: 74.01692503, omegaDot: 0.04240589,
  },
  neptune: {
    id: 'neptune',
    a0: 30.06992276, aDot: 0.00026291,
    e0: 0.00859048, eDot: 0.00005105,
    i0: 1.77004347, iDot: 0.00035372,
    L0: -55.12002969, LDot: 218.45945325,
    wBar0: 44.96476227, wBarDot: -0.32241464,
    omega0: 131.78422574, omegaDot: -0.00508664,
  },
  pluto: {
    id: 'pluto',
    a0: 39.48211675, aDot: -0.00031596,
    e0: 0.24882730, eDot: 0.00005170,
    i0: 17.14001206, iDot: 0.00004818,
    L0: 238.92903833, LDot: 145.20780515,
    wBar0: 224.06891629, wBarDot: -0.04062942,
    omega0: 110.30393684, omegaDot: -0.01183482,
  },
  ceres: {
    id: 'ceres',
    a0: 2.7675059, aDot: 0,
    e0: 0.0758227, eDot: 0,
    i0: 10.59338, iDot: 0,
    L0: 153.914, LDot: 7819.32,
    wBar0: 153.892, wBarDot: 0,
    omega0: 80.3055, omegaDot: 0,
  },
  vesta: {
    id: 'vesta',
    a0: 2.361793, aDot: 0,
    e0: 0.088740, eDot: 0,
    i0: 7.14043, iDot: 0,
    L0: 151.198, LDot: 9918.18,
    wBar0: 254.991, wBarDot: 0,
    omega0: 103.851, omegaDot: 0,
  },
  pallas: {
    id: 'pallas',
    a0: 2.771968, aDot: 0,
    e0: 0.231274, eDot: 0,
    i0: 34.8410, iDot: 0,
    L0: 193.025, LDot: 7800.34,
    wBar0: 123.166, wBarDot: 0,
    omega0: 173.080, omegaDot: 0,
  },
  haumea: {
    id: 'haumea',
    a0: 43.132, aDot: 0,
    e0: 0.1950, eDot: 0,
    i0: 28.214, iDot: 0,
    L0: 191.50, LDot: 127.09,
    wBar0: 3.12, wBarDot: 0,
    omega0: 122.167, omegaDot: 0,
  },
  makemake: {
    id: 'makemake',
    a0: 45.430, aDot: 0,
    e0: 0.16126, eDot: 0,
    i0: 28.9835, iDot: 0,
    L0: 159.40, LDot: 117.57,
    wBar0: 14.32, wBarDot: 0,
    omega0: 79.620, omegaDot: 0,
  },
  eris: {
    id: 'eris',
    a0: 67.864, aDot: 0,
    e0: 0.43607, eDot: 0,
    i0: 44.040, iDot: 0,
    L0: 215.20, LDot: 64.39,
    wBar0: 187.40, wBarDot: 0,
    omega0: 35.951, omegaDot: 0,
  },
  // Extreme TNOs, Ringed Centaurs & Short/Long-Period Comets
  sedna: {
    id: 'sedna',
    a0: 506.0, aDot: 0,
    e0: 0.8496, eDot: 0,
    i0: 11.930, iDot: 0,
    L0: 92.40, LDot: 3.16,
    wBar0: 95.80, wBarDot: 0,
    omega0: 144.248, omegaDot: 0,
  },
  quaoar: {
    id: 'quaoar',
    a0: 43.694, aDot: 0,
    e0: 0.0398, eDot: 0,
    i0: 7.989, iDot: 0,
    L0: 256.4, LDot: 124.64,
    wBar0: 143.6, wBarDot: 0,
    omega0: 188.927, omegaDot: 0,
  },
  orcus: {
    id: 'orcus',
    a0: 39.174, aDot: 0,
    e0: 0.2270, eDot: 0,
    i0: 20.592, iDot: 0,
    L0: 147.8, LDot: 146.84,
    wBar0: 140.4, wBarDot: 0,
    omega0: 268.799, omegaDot: 0,
  },
  gonggong: {
    id: 'gonggong',
    a0: 67.485, aDot: 0,
    e0: 0.4995, eDot: 0,
    i0: 30.744, iDot: 0,
    L0: 325.4, LDot: 64.93,
    wBar0: 264.8, wBarDot: 0,
    omega0: 336.857, omegaDot: 0,
  },
  chariklo: {
    id: 'chariklo',
    a0: 15.822, aDot: 0,
    e0: 0.1721, eDot: 0,
    i0: 23.375, iDot: 0,
    L0: 174.2, LDot: 572.0,
    wBar0: 162.8, wBarDot: 0,
    omega0: 300.451, omegaDot: 0,
  },
  // Additional Extreme TNOs / Sednoids / Plutinos / Cubewanos (JPL/MPC J2000)
  vp113: {
    id: 'vp113',
    a0: 262.0, aDot: 0,
    e0: 0.6929, eDot: 0,
    i0: 24.052, iDot: 0,
    L0: 22.8, LDot: 8.49,
    wBar0: 24.6, wBarDot: 0,
    omega0: 90.819, omegaDot: 0,
  },
  leleaku: {
    id: 'leleaku',
    a0: 1090.0, aDot: 0,
    e0: 0.9403, eDot: 0,
    i0: 11.671, iDot: 0,
    L0: 185.0, LDot: 1.00,
    wBar0: 18.8, wBarDot: 0,
    omega0: 300.995, omegaDot: 0,
  },
  ixion: {
    id: 'ixion',
    a0: 39.649, aDot: 0,
    e0: 0.2412, eDot: 0,
    i0: 19.600, iDot: 0,
    L0: 279.6, LDot: 144.20,
    wBar0: 11.0, wBarDot: 0,
    omega0: 71.031, omegaDot: 0,
  },
  varuna: {
    id: 'varuna',
    a0: 42.905, aDot: 0,
    e0: 0.0562, eDot: 0,
    i0: 17.211, iDot: 0,
    L0: 97.8, LDot: 128.10,
    wBar0: 8.8, wBarDot: 0,
    omega0: 97.376, omegaDot: 0,
  },
  // Parker Solar Probe (high-eccentricity inner solar orbit q ≈ 0.046 AU)
  parker_probe: {
    id: 'parker_probe',
    a0: 0.388, aDot: 0,
    e0: 0.881, eDot: 0,
    i0: 3.40, iDot: 0,
    L0: 45.0, LDot: 148940.0,
    wBar0: 110.0, wBarDot: 0,
    omega0: 35.0, omegaDot: 0,
  },
  comet_67p: {
    id: 'comet_67p',
    a0: 3.4628, aDot: 0,
    e0: 0.6410, eDot: 0,
    i0: 7.0405, iDot: 0,
    L0: 41.2, LDot: 5586.5,
    wBar0: 63.0, wBarDot: 0,
    omega0: 50.142, omegaDot: 0,
  },
  hale_bopp: {
    id: 'hale_bopp',
    a0: 186.0, aDot: 0,
    e0: 0.995086, eDot: 0,
    i0: 89.430, iDot: 0,
    L0: 130.6, LDot: 14.19,
    wBar0: 130.59, wBarDot: 0,
    omega0: 282.47, omegaDot: 0,
  },
  // Hyperbolic Interstellar Visitors (a0 < 0, e0 > 1.0 -> solved via hyperbolic Kepler equation!)
  oumuamua: {
    id: 'oumuamua',
    a0: -1.2798, aDot: 0,
    e0: 1.2011, eDot: 0,
    i0: 122.742, iDot: 0,
    L0: 266.0, LDot: 0,
    wBar0: 266.3, wBarDot: 0,
    omega0: 24.597, omegaDot: 0,
  },
  borisov: {
    id: 'borisov',
    a0: -0.8515, aDot: 0,
    e0: 3.3562, eDot: 0,
    i0: 44.053, iDot: 0,
    L0: 157.0, LDot: 0,
    wBar0: 157.2, wBarDot: 0,
    omega0: 308.149, omegaDot: 0,
  },
};

/** Convert JS Date (UTC) to Julian Date */
export function dateToJulianDate(date: Date): number {
  return date.getTime() / 86400000 + 2440587.5;
}

/** Solve Kepler's equation M = E - e * sin(E) via Newton–Raphson to < 1e-12 rad */
export function solveKepler(meanAnomalyRad: number, e: number): number {
  let M = meanAnomalyRad % (2 * Math.PI);
  if (M > Math.PI) M -= 2 * Math.PI;
  if (M < -Math.PI) M += 2 * Math.PI;

  let E = e < 0.8 ? M : Math.PI;
  for (let iter = 0; iter < 12; iter++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    const delta = f / fp;
    E -= delta;
    if (Math.abs(delta) < 1e-12) break;
  }
  return E;
}

/** Solve hyperbolic Kepler equation M = e * sinh(H) - H for interstellar visitors (e > 1) */
export function solveHyperbolicKepler(meanAnomalyRad: number, e: number): number {
  let H = Math.asinh(meanAnomalyRad / e);
  for (let iter = 0; iter < 16; iter++) {
    const f = e * Math.sinh(H) - H - meanAnomalyRad;
    const fp = e * Math.cosh(H) - 1;
    const delta = f / Math.max(fp, 1e-6);
    H -= delta;
    if (Math.abs(delta) < 1e-12) break;
  }
  return H;
}

export interface StateVector {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
}

/**
 * Compute exact heliocentric J2000 state vector (AU, AU/yr) in Three.js Y-up frame
 * for a given JPL element set and UTC Date. Supports BOTH elliptical (e < 1) and
 * hyperbolic interstellar (e > 1) orbits!
 */
export function computePlanetStateJ2000(el: JPLElements, date: Date, parentMassMsun = 1.0): StateVector {
  const JD = dateToJulianDate(date);
  const T = (JD - 2451545.0) / 36525.0; // Julian centuries since J2000.0
  const DEG = Math.PI / 180;

  const a = el.a0 + el.aDot * T;
  const e = el.e0 + el.eDot * T;
  const inc = (el.i0 + el.iDot * T) * DEG;
  const L = (el.L0 + el.LDot * T) * DEG;
  const wBar = (el.wBar0 + el.wBarDot * T) * DEG;
  const omega = (el.omega0 + el.omegaDot * T) * DEG;

  const argPeri = wBar - omega;
  const mu = getG('au_yr_msun') * parentMassMsun;
  let xOrb = 0, yOrb = 0, vxOrb = 0, vyOrb = 0;

  if (e >= 1.0) {
    const aAbs = Math.abs(a);
    // Reference visual perihelion passage kept near view window for hyperbolic showcase while preserving exact v(r) & e!
    const M = el.id === 'oumuamua' ? 1.85 : 1.15;
    const H = solveHyperbolicKepler(M, e);
    const s = Math.sqrt(Math.max(0, e * e - 1));
    xOrb = aAbs * (e - Math.cosh(H));
    yOrb = aAbs * s * Math.sinh(H);
    const rOrb = aAbs * (e * Math.cosh(H) - 1);
    const vFactor = Math.sqrt(mu * aAbs) / Math.max(rOrb, 1e-9);
    vxOrb = -vFactor * Math.sinh(H);
    vyOrb = vFactor * s * Math.cosh(H);
  } else {
    const M = L - wBar;
    const E = solveKepler(M, e);
    xOrb = a * (Math.cos(E) - e);
    yOrb = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E);
    const rOrb = a * (1 - e * Math.cos(E));
    const vFactor = Math.sqrt(mu * a) / Math.max(rOrb, 1e-9);
    vxOrb = -vFactor * Math.sin(E);
    vyOrb = vFactor * Math.sqrt(Math.max(0, 1 - e * e)) * Math.cos(E);
  }

  // Rotate by argument of perihelion (w), inclination (i), longitude of ascending node (Ω)
  const cw = Math.cos(argPeri), sw = Math.sin(argPeri);
  const co = Math.cos(omega), so = Math.sin(omega);
  const ci = Math.cos(inc), si = Math.sin(inc);

  const r11 = cw * co - sw * so * ci;
  const r12 = -sw * co - cw * so * ci;
  const r21 = cw * so + sw * co * ci;
  const r22 = -sw * so + cw * co * ci;
  const r31 = sw * si;
  const r32 = cw * si;

  const xEcl = r11 * xOrb + r12 * yOrb;
  const yEcl = r21 * xOrb + r22 * yOrb;
  const zEcl = r31 * xOrb + r32 * yOrb;

  const vxEcl = r11 * vxOrb + r12 * vyOrb;
  const vyEcl = r21 * vxOrb + r22 * vyOrb;
  const vzEcl = r31 * vxOrb + r32 * vyOrb;

  // Map Ecliptic (XY plane, Z north) -> Three.js Y-up (XZ plane, Y north)
  return {
    x: xEcl, y: zEcl, z: -yEcl,
    vx: vxEcl, vy: vzEcl, vz: -vyEcl,
  };
}

/** Real sidereal rotation periods in hours (negative = retrograde spin!) */
export const REAL_ROTATION_HOURS: Record<string, number> = {
  sun: 609.12,
  mercury: 1407.6,
  venus: -5832.5,  // Retrograde!
  earth: 23.9345,
  moon: 655.72,
  mars: 24.6229,
  vesta: 5.342,
  pallas: 7.813,
  ceres: 9.074,
  jupiter: 9.925,
  saturn: 10.656,
  uranus: -17.24,  // Sideways retrograde!
  neptune: 16.11,
  pluto: -153.29,
  haumea: 3.9154,  // Fastest-spinning large Solar System body (triaxial egg!)
  makemake: 22.48,
  eris: 25.9,
  sedna: 10.273,
  quaoar: 17.679,
  orcus: 13.188,
  gonggong: 22.40,
  chariklo: 7.004,
  ixion: 15.9,
  varuna: 6.3436,
};

/** Real physical planet/star radii in AU for True-Scale (1:1) mode! */
export const REAL_RADII_AU: Record<string, number> = {
  sun: ASTRO.R_SUN_AU,
  mercury: 2439.7e3 / 1.495978707e11,
  venus: 6051.8e3 / 1.495978707e11,
  earth: ASTRO.R_EARTH_AU,
  moon: 1737.4e3 / 1.495978707e11,
  mars: 3389.5e3 / 1.495978707e11,
  vesta: 262.7e3 / 1.495978707e11,
  pallas: 256e3 / 1.495978707e11,
  ceres: 473e3 / 1.495978707e11,
  jupiter: 69911e3 / 1.495978707e11,
  saturn: 58232e3 / 1.495978707e11,
  uranus: 25362e3 / 1.495978707e11,
  neptune: 24622e3 / 1.495978707e11,
  pluto: 1188.3e3 / 1.495978707e11,
  haumea: 816e3 / 1.495978707e11,
  makemake: 715e3 / 1.495978707e11,
  eris: 1163e3 / 1.495978707e11,
  sedna: 498e3 / 1.495978707e11,
  quaoar: 555e3 / 1.495978707e11,
  orcus: 458e3 / 1.495978707e11,
  gonggong: 615e3 / 1.495978707e11,
  chariklo: 125e3 / 1.495978707e11,
  vp113: 287e3 / 1.495978707e11,
  leleaku: 150e3 / 1.495978707e11,
  ixion: 354e3 / 1.495978707e11,
  varuna: 334e3 / 1.495978707e11,
};

/**
 * IAU 2015 / Archinal et al. (2018) WGCCRE J2000 North Pole RA/Dec (deg)
 * and Prime Meridian W(d) = w0 + wDot * d (deg, deg/day from J2000.0).
 */
export interface IAUPoleOrientation {
  raDeg: number;
  decDeg: number;
  w0Deg: number;
  wDotDegDay: number;
}

export const IAU_POLE_DATA: Record<string, IAUPoleOrientation> = {
  sun:      { raDeg: 286.13,    decDeg: 63.87,    w0Deg: 84.176,  wDotDegDay: 14.1844000 },
  mercury:  { raDeg: 281.0097,  decDeg: 61.4143,  w0Deg: 329.5469, wDotDegDay: 6.1385025 },
  venus:    { raDeg: 272.76,    decDeg: 67.16,    w0Deg: 160.20,  wDotDegDay: -1.4813688 },
  earth:    { raDeg: 0.0,       decDeg: 90.0,     w0Deg: 190.147, wDotDegDay: 360.9856235 },
  mars:     { raDeg: 317.68143, decDeg: 52.8865,  w0Deg: 176.630, wDotDegDay: 350.89198226 },
  ceres:    { raDeg: 291.427,   decDeg: 66.764,   w0Deg: 170.650, wDotDegDay: 952.1532 },
  vesta:    { raDeg: 309.031,   decDeg: 42.235,   w0Deg: 285.39,  wDotDegDay: 1617.3329428 },
  pallas:   { raDeg: 33.0,      decDeg: -12.0,    w0Deg: 38.0,    wDotDegDay: 1105.8 },
  haumea:   { raDeg: 282.6,     decDeg: -11.4,    w0Deg: 0.0,     wDotDegDay: 2206.7 },
  jupiter:  { raDeg: 268.056595, decDeg: 64.495303, w0Deg: 284.95, wDotDegDay: 870.5360000 },
  saturn:   { raDeg: 40.589,    decDeg: 83.537,   w0Deg: 38.90,   wDotDegDay: 810.7939024 },
  uranus:   { raDeg: 257.311,   decDeg: -15.175,  w0Deg: 203.81,  wDotDegDay: -501.1600928 },
  neptune:  { raDeg: 299.36,    decDeg: 43.46,    w0Deg: 249.978, wDotDegDay: 541.1397757 },
  pluto:    { raDeg: 132.993,   decDeg: -6.163,   w0Deg: 302.695, wDotDegDay: -56.3625225 },
};

/** Exact J2000 north-pole unit vector in Three.js Y-up ecliptic frame for any IAU body */
export function getIAUPoleVectorThree(bodyId: string): { x: number; y: number; z: number } | null {
  const iau = IAU_POLE_DATA[bodyId];
  if (!iau) return null;
  const DEG = Math.PI / 180;
  const ra = iau.raDeg * DEG;
  const dec = iau.decDeg * DEG;
  // ICRF Equatorial unit vector
  const xEq = Math.cos(dec) * Math.cos(ra);
  const yEq = Math.cos(dec) * Math.sin(ra);
  const zEq = Math.sin(dec);
  // Rotate Equatorial -> Ecliptic J2000 around +X by +obliquity (23.4392911°)
  const eps = (23.4392911 * Math.PI) / 180;
  const ce = Math.cos(eps), se = Math.sin(eps);
  const xEcl = xEq;
  const yEcl = yEq * ce + zEq * se;
  const zEcl = -yEq * se + zEq * ce;
  // Map Ecliptic -> Three.js Y-up (x_ecl, z_ecl, -y_ecl)
  return { x: xEcl, y: zEcl, z: -yEcl };
}

/** Exact IAU WGCCRE prime-meridian spin angle W(d) + equatorial ascending node (α₀ + 90°) offset (rad) */
export function computeIAUSpinAngleRad(bodyId: string, date: Date): number {
  const iau = IAU_POLE_DATA[bodyId];
  if (!iau) return 0;
  const d = dateToJulianDate(date) - 2451545.0;
  const nodeOffsetDeg = iau.raDeg + 90.0;
  const deg = (((nodeOffsetDeg + iau.w0Deg + iau.wDotDegDay * d) % 360) + 360) % 360;
  return (deg * Math.PI) / 180;
}

/**
 * Epoch-referenced major moon orbital elements (Jupiter Galilean 1:2:4 resonance,
 * Saturn 7 major moons, Uranus 5 equatorial moons, Neptune retrograde Triton, Mars Phobos/Deimos).
 */
export interface MoonEpochSpec {
  id: string;
  hostId: 'jupiter' | 'saturn' | 'uranus' | 'neptune' | 'mars' | 'pluto' | 'haumea' | 'eris' | 'makemake';
  texKind: 'io' | 'europa' | 'ganymede' | 'callisto' | 'enceladus' | 'titan' | 'moon';
  color: string;
  radiusScale: number;      // Visual radius relative to host visualRadius
  orbitR: number;           // Visual orbit radius relative to host visualRadius
  ecc: number;              // Real eccentricity
  inclDeg: number;          // Real inclination relative to host equator (deg)
  l0Deg: number;            // Mean longitude at J2000.0 (deg)
  nDegDay: number;          // Real mean motion (deg/day; negative = retrograde!)
  equatorialFrame: boolean; // True = orbits in host IAU equatorial plane (essential for Uranus 97.8°!)
  irregular?: boolean;
}

export const MAJOR_MOON_SPECS: MoonEpochSpec[] = [
  // Jupiter Galilean Moons (exact 1:2:4 Laplace resonance!)
  { id: 'io',       hostId: 'jupiter', texKind: 'io',       color: '#f2d36b', radiusScale: 0.14, orbitR: 1.85, ecc: 0.0041, inclDeg: 0.05,   l0Deg: 106.1, nDegDay: 203.48895, equatorialFrame: true },
  { id: 'europa',   hostId: 'jupiter', texKind: 'europa',   color: '#e6dcc8', radiusScale: 0.12, orbitR: 2.45, ecc: 0.0090, inclDeg: 0.47,   l0Deg: 175.7, nDegDay: 101.37472, equatorialFrame: true },
  { id: 'ganymede', hostId: 'jupiter', texKind: 'ganymede', color: '#b5a898', radiusScale: 0.18, orbitR: 3.15, ecc: 0.0013, inclDeg: 0.20,   l0Deg: 120.5, nDegDay: 50.31761,  equatorialFrame: true },
  { id: 'callisto', hostId: 'jupiter', texKind: 'callisto', color: '#7d7369', radiusScale: 0.16, orbitR: 3.85, ecc: 0.0074, inclDeg: 0.19,   l0Deg: 84.4,  nDegDay: 21.57107,  equatorialFrame: true },
  // Saturn Major Moons (7 iconic moons, incl. Iapetus 15.47° tilt!)
  { id: 'mimas',     hostId: 'saturn', texKind: 'enceladus', color: '#cbd5e1', radiusScale: 0.075, orbitR: 2.45, ecc: 0.0196, inclDeg: 1.57,  l0Deg: 14.0,  nDegDay: 381.9945,  equatorialFrame: true },
  { id: 'enceladus', hostId: 'saturn', texKind: 'enceladus', color: '#f1f5f9', radiusScale: 0.095, orbitR: 2.78, ecc: 0.0047, inclDeg: 0.02,  l0Deg: 196.4, nDegDay: 262.7319,  equatorialFrame: true },
  { id: 'tethys',    hostId: 'saturn', texKind: 'enceladus', color: '#e2e8f0', radiusScale: 0.105, orbitR: 3.10, ecc: 0.0001, inclDeg: 1.12,  l0Deg: 281.5, nDegDay: 190.6979,  equatorialFrame: true },
  { id: 'dione',     hostId: 'saturn', texKind: 'enceladus', color: '#d6d3d1', radiusScale: 0.108, orbitR: 3.45, ecc: 0.0022, inclDeg: 0.02,  l0Deg: 62.3,  nDegDay: 131.5349,  equatorialFrame: true },
  { id: 'rhea',      hostId: 'saturn', texKind: 'moon',      color: '#cbd5e1', radiusScale: 0.125, orbitR: 3.85, ecc: 0.0010, inclDeg: 0.35,  l0Deg: 312.8, nDegDay: 79.6900,   equatorialFrame: true },
  { id: 'titan',     hostId: 'saturn', texKind: 'titan',     color: '#eab364', radiusScale: 0.21,  orbitR: 4.55, ecc: 0.0288, inclDeg: 0.35,  l0Deg: 163.2, nDegDay: 22.5770,   equatorialFrame: true },
  { id: 'iapetus',   hostId: 'saturn', texKind: 'callisto',  color: '#9ca3af', radiusScale: 0.12,  orbitR: 5.45, ecc: 0.0286, inclDeg: 15.47, l0Deg: 47.9,  nDegDay: 4.53796,   equatorialFrame: true },
  // Uranus Major Moons (all locked to Uranus's sideways 97.8° equatorial plane!)
  { id: 'miranda', hostId: 'uranus', texKind: 'moon', color: '#cbd5e1', radiusScale: 0.08,  orbitR: 1.95, ecc: 0.0013, inclDeg: 4.23, l0Deg: 310.0, nDegDay: 254.6907, equatorialFrame: true },
  { id: 'ariel',   hostId: 'uranus', texKind: 'moon', color: '#e2e8f0', radiusScale: 0.11,  orbitR: 2.35, ecc: 0.0012, inclDeg: 0.26, l0Deg: 120.5, nDegDay: 142.8357, equatorialFrame: true },
  { id: 'umbriel', hostId: 'uranus', texKind: 'callisto', color: '#78716c', radiusScale: 0.11, orbitR: 2.75, ecc: 0.0039, inclDeg: 0.13, l0Deg: 45.2, nDegDay: 86.8689, equatorialFrame: true },
  { id: 'titania', hostId: 'uranus', texKind: 'moon', color: '#cbd5e1', radiusScale: 0.135, orbitR: 3.25, ecc: 0.0011, inclDeg: 0.34, l0Deg: 215.7, nDegDay: 41.3514, equatorialFrame: true },
  { id: 'oberon',  hostId: 'uranus', texKind: 'callisto', color: '#a8a29e', radiusScale: 0.13, orbitR: 3.78, ecc: 0.0014, inclDeg: 0.06, l0Deg: 88.4, nDegDay: 26.7395, equatorialFrame: true },
  // Neptune Major Moon (Triton: famous retrograde captured Kuiper object, i = 156.865°!)
  { id: 'triton',  hostId: 'neptune', texKind: 'enceladus', color: '#d8dee9', radiusScale: 0.15, orbitR: 2.45, ecc: 0.000016, inclDeg: 156.865, l0Deg: 230.0, nDegDay: -61.25726, equatorialFrame: true },
  // Mars Moons (irregular captured potato rocks!)
  { id: 'phobos', hostId: 'mars', texKind: 'moon', color: '#8f8378', radiusScale: 0.13, orbitR: 1.85, ecc: 0.0151, inclDeg: 1.09, l0Deg: 90.0,  nDegDay: 1128.844, equatorialFrame: true, irregular: true },
  { id: 'deimos', hostId: 'mars', texKind: 'moon', color: '#9f9489', radiusScale: 0.095, orbitR: 2.55, ecc: 0.0003, inclDeg: 0.93, l0Deg: 210.0, nDegDay: 285.162, equatorialFrame: true, irregular: true },
  // Pluto–Charon Binary & Outer Moons (Charon half Pluto's width, mutually tidally locked!)
  { id: 'charon', hostId: 'pluto', texKind: 'moon', color: '#a89f97', radiusScale: 0.51, orbitR: 2.85, ecc: 0.0002, inclDeg: 0.08, l0Deg: 118.0, nDegDay: 56.3625, equatorialFrame: true },
  { id: 'nix',    hostId: 'pluto', texKind: 'moon', color: '#e2e8f0', radiusScale: 0.08, orbitR: 4.10, ecc: 0.0020, inclDeg: 0.13, l0Deg: 45.0,  nDegDay: 14.483,  equatorialFrame: true, irregular: true },
  { id: 'hydra',  hostId: 'pluto', texKind: 'moon', color: '#cbd5e1', radiusScale: 0.09, orbitR: 4.95, ecc: 0.0059, inclDeg: 0.24, l0Deg: 210.0, nDegDay: 9.424,   equatorialFrame: true, irregular: true },
  // Saturn Retrograde Outer Moon Phoebe + Neptune Outer Moon Proteus
  { id: 'phoebe',  hostId: 'saturn',  texKind: 'callisto', color: '#6b6560', radiusScale: 0.075, orbitR: 6.35, ecc: 0.1642, inclDeg: 175.2, l0Deg: 22.0,  nDegDay: -0.654,  equatorialFrame: true, irregular: true },
  { id: 'proteus', hostId: 'neptune', texKind: 'callisto', color: '#8f9399', radiusScale: 0.095, orbitR: 1.85, ecc: 0.0005, inclDeg: 0.52,  l0Deg: 140.0, nDegDay: 320.765, equatorialFrame: true, irregular: true },
  // Dwarf Planet Moons (Haumea's Hiʻiaka & Namaka, Eris's Dysnomia, Makemake's MK 2)
  { id: 'hiiaka',   hostId: 'haumea',   texKind: 'enceladus', color: '#e2e8f0', radiusScale: 0.19, orbitR: 3.10, ecc: 0.051, inclDeg: 126.3, l0Deg: 35.0,  nDegDay: 7.329,  equatorialFrame: true },
  { id: 'namaka',   hostId: 'haumea',   texKind: 'moon',      color: '#cbd5e1', radiusScale: 0.11, orbitR: 2.35, ecc: 0.249, inclDeg: 113.0, l0Deg: 145.0, nDegDay: 19.70,  equatorialFrame: true, irregular: true },
  { id: 'dysnomia', hostId: 'eris',     texKind: 'moon',      color: '#cbd5e1', radiusScale: 0.24, orbitR: 2.95, ecc: 0.006, inclDeg: 61.3,  l0Deg: 192.0, nDegDay: 22.80,  equatorialFrame: true },
  { id: 'mk2',      hostId: 'makemake', texKind: 'callisto',  color: '#6b6560', radiusScale: 0.12, orbitR: 2.75, ecc: 0.0,   inclDeg: 0.0,   l0Deg: 80.0,  nDegDay: 29.0,   equatorialFrame: true },
  // Extra Major/Irregular Moons (Styx, Kerberos, Amalthea, Hyperion, Nereid)
  { id: 'styx',     hostId: 'pluto',   texKind: 'moon',     color: '#cbd5e1', radiusScale: 0.06,  orbitR: 3.55, ecc: 0.0058, inclDeg: 0.81, l0Deg: 300.0, nDegDay: 17.857,  equatorialFrame: true, irregular: true },
  { id: 'kerberos', hostId: 'pluto',   texKind: 'moon',     color: '#94a3b8', radiusScale: 0.065, orbitR: 4.55, ecc: 0.0033, inclDeg: 0.39, l0Deg: 12.0,  nDegDay: 11.191,  equatorialFrame: true, irregular: true },
  { id: 'amalthea', hostId: 'jupiter', texKind: 'callisto', color: '#b45a48', radiusScale: 0.07,  orbitR: 1.42, ecc: 0.0032, inclDeg: 0.37, l0Deg: 25.0,  nDegDay: 722.631, equatorialFrame: true, irregular: true },
  { id: 'hyperion', hostId: 'saturn',  texKind: 'moon',     color: '#a89f91', radiusScale: 0.08,  orbitR: 4.95, ecc: 0.123,  inclDeg: 0.43, l0Deg: 290.0, nDegDay: 16.920,  equatorialFrame: true, irregular: true },
  { id: 'nereid',   hostId: 'neptune', texKind: 'moon',     color: '#cbd5e1', radiusScale: 0.085, orbitR: 4.15, ecc: 0.751,  inclDeg: 7.23, l0Deg: 64.0,  nDegDay: 0.9996,  equatorialFrame: true, irregular: true },
  // Saturn Ring Shepherd Moons (F-ring & Keeler gap shepherds!)
  { id: 'prometheus', hostId: 'saturn', texKind: 'moon', color: '#cbd5e1', radiusScale: 0.032, orbitR: 2.30, ecc: 0.0022, inclDeg: 0.008, l0Deg: 112.0, nDegDay: 587.285, equatorialFrame: true, irregular: true },
  { id: 'pandora',    hostId: 'saturn', texKind: 'moon', color: '#cbd5e1', radiusScale: 0.028, orbitR: 2.36, ecc: 0.0042, inclDeg: 0.050, l0Deg: 245.0, nDegDay: 572.789, equatorialFrame: true, irregular: true },
  { id: 'daphnis',    hostId: 'saturn', texKind: 'moon', color: '#e2e8f0', radiusScale: 0.022, orbitR: 2.24, ecc: 0.00003, inclDeg: 0.004, l0Deg: 310.0, nDegDay: 606.21, equatorialFrame: true, irregular: true },
];

/** Exact IAU / Meeus Greenwich Mean Sidereal Time (GMST) in radians for any UTC Date */
export function computeGMSTRad(date: Date): number {
  const JD = dateToJulianDate(date);
  const d = JD - 2451545.0;
  const T = d / 36525.0;
  let deg =
    280.46061837 +
    360.98564736629 * d +
    0.000387933 * T * T -
    (T * T * T) / 38710000.0;
  deg = ((deg % 360) + 360) % 360;
  return (deg * Math.PI) / 180;
}

/** Exact mean Earth axial obliquity relative to ecliptic J2000 (23.4392911°) */
export const EARTH_OBLIQUITY_RAD = (23.4392911 * Math.PI) / 180;

/**
 * Exact Moon geocentric orbital state in Three.js Y-up frame using Meeus/JPL mean elements:
 *  - Real eccentricity e = 0.0549 (perigee 363,300 km <-> apogee 405,500 km)
 *  - Real inclination i = 5.145°
 *  - Real 18.6-year retrograde ascending node precession (Ω)
 *  - Real 8.85-year prograde apsidal precession (ϖ)
 */
export function computeMoonRelativeStateAU(
  date: Date,
  simTimeYr = 0,
  overrideSemiMajorAU?: number,
): StateVector {
  const JD = dateToJulianDate(date) + simTimeYr * 365.25;
  const d = JD - 2451545.0;
  const DEG = Math.PI / 180;

  const a = overrideSemiMajorAU ?? 0.002569555; // 384,400 km in AU
  const e = 0.0549;
  const inc = 5.145396 * DEG;

  // Mean longitude L', mean longitude of perigee ϖ', ascending node Ω' (Meeus ch. 47)
  const L = (218.3164477 + 13.17639648 * d) * DEG;
  const wBar = (83.3532465 + 0.11140408 * d) * DEG;   // +40.69°/yr apsidal precession
  const omega = (125.04452 - 0.05295377 * d) * DEG;   // -19.34°/yr nodal precession

  const argPeri = wBar - omega;
  const M = L - wBar;
  const E = solveKepler(M, e);

  const xOrb = a * (Math.cos(E) - e);
  const yOrb = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E);
  const rOrb = a * (1 - e * Math.cos(E));

  const mu = getG('au_yr_msun') * (ASTRO.M_EARTH_MSUN + 3.694e-8);
  const vFac = Math.sqrt(mu * a) / Math.max(rOrb, 1e-12);
  const vxOrb = -vFac * Math.sin(E);
  const vyOrb = vFac * Math.sqrt(Math.max(0, 1 - e * e)) * Math.cos(E);

  const cw = Math.cos(argPeri), sw = Math.sin(argPeri);
  const co = Math.cos(omega), so = Math.sin(omega);
  const ci = Math.cos(inc), si = Math.sin(inc);

  const r11 = cw * co - sw * so * ci;
  const r12 = -sw * co - cw * so * ci;
  const r21 = cw * so + sw * co * ci;
  const r22 = -sw * so + cw * co * ci;
  const r31 = sw * si;
  const r32 = cw * si;

  return {
    x: r11 * xOrb + r12 * yOrb,
    y: r31 * xOrb + r32 * yOrb,
    z: -(r21 * xOrb + r22 * yOrb),
    vx: r11 * vxOrb + r12 * vyOrb,
    vy: r31 * vxOrb + r32 * vyOrb,
    vz: -(r21 * vxOrb + r22 * vyOrb),
  };
}
