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
    a0: 2.7675, aDot: 0,
    e0: 0.07582, eDot: 0,
    i0: 10.593, iDot: 0,
    L0: 153.9, LDot: 7817.6,
    wBar0: 153.8, wBarDot: 0,
    omega0: 80.305, omegaDot: 0,
  },
  eris: {
    id: 'eris',
    a0: 67.781, aDot: 0,
    e0: 0.43607, eDot: 0,
    i0: 44.04, iDot: 0,
    L0: 215.2, LDot: 64.5,
    wBar0: 187.4, wBarDot: 0,
    omega0: 35.95, omegaDot: 0,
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

export interface StateVector {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
}

/**
 * Compute exact heliocentric J2000 state vector (AU, AU/yr) in Three.js Y-up frame
 * for a given JPL element set and UTC Date.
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
  const M = L - wBar;
  const E = solveKepler(M, e);

  // Orbital plane position (x', y', 0) and velocity
  const xOrb = a * (Math.cos(E) - e);
  const yOrb = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E);
  const rOrb = a * (1 - e * Math.cos(E));

  const mu = getG('au_yr_msun') * parentMassMsun;
  const vFactor = Math.sqrt(mu * a) / Math.max(rOrb, 1e-9);
  const vxOrb = -vFactor * Math.sin(E);
  const vyOrb = vFactor * Math.sqrt(Math.max(0, 1 - e * e)) * Math.cos(E);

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
  ceres: 9.074,
  jupiter: 9.925,
  saturn: 10.656,
  uranus: -17.24,  // Sideways retrograde!
  neptune: 16.11,
  pluto: -153.29,
  eris: 25.9,
};

/** Real physical planet/star radii in AU for True-Scale (1:1) mode! */
export const REAL_RADII_AU: Record<string, number> = {
  sun: ASTRO.R_SUN_AU,
  mercury: 2439.7e3 / 1.495978707e11,
  venus: 6051.8e3 / 1.495978707e11,
  earth: ASTRO.R_EARTH_AU,
  moon: 1737.4e3 / 1.495978707e11,
  mars: 3389.5e3 / 1.495978707e11,
  ceres: 473e3 / 1.495978707e11,
  jupiter: 69911e3 / 1.495978707e11,
  saturn: 58232e3 / 1.495978707e11,
  uranus: 25362e3 / 1.495978707e11,
  neptune: 24622e3 / 1.495978707e11,
  pluto: 1188.3e3 / 1.495978707e11,
  eris: 1163e3 / 1.495978707e11,
};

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
