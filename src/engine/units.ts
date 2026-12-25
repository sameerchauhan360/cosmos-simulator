export type UnitSystem = 'au_yr_msun' | 'kpc_myr_msun';

/** Exact SI physical constants (CODATA / IAU 2012/2015) */
export const SI = {
  G: 6.67430e-11,           // m^3 kg^-1 s^-2
  C: 299792458,             // m s^-1
  HBAR: 1.054571817e-34,    // J s
  KB: 1.380649e-23,         // J K^-1
  SIGMA_SB: 5.670374419e-8, // W m^-2 K^-4
  AU_M: 1.495978707e11,     // m
  LY_M: 9.4607304725808e15, // m
  PC_M: 3.085677581491367e16, // m
  KPC_M: 3.085677581491367e19, // m
  YEAR_S: 31557600,         // s (Julian year = 365.25 days)
  MYR_S: 3.15576e13,        // s
  M_SUN: 1.98847e30,        // kg
  M_EARTH: 5.97219e24,      // kg
  M_JUPITER: 1.89813e27,    // kg
  R_SUN_M: 6.957e8,         // m
  R_EARTH_M: 6.371e6,       // m
  L_SUN_W: 3.828e26,        // W
  T_SUN_K: 5772,            // K
} as const;

/** Derived astronomical constants */
export const ASTRO = {
  /** Gravitational constant in AU^3 / (M_sun * yr^2) */
  G_AU: (SI.G * SI.M_SUN * SI.YEAR_S * SI.YEAR_S) / (SI.AU_M ** 3),
  /** Gravitational constant in kpc^3 / (M_sun * Myr^2) */
  G_KPC: (SI.G * SI.M_SUN * SI.MYR_S * SI.MYR_S) / (SI.KPC_M ** 3),
  /** Speed of light in AU / yr */
  C_AU: (SI.C * SI.YEAR_S) / SI.AU_M,
  /** Speed of light in kpc / Myr */
  C_KPC: (SI.C * SI.MYR_S) / SI.KPC_M,
  /** Solar radius in AU */
  R_SUN_AU: SI.R_SUN_M / SI.AU_M,
  /** Earth radius in AU */
  R_EARTH_AU: SI.R_EARTH_M / SI.AU_M,
  /** Earth mass in Solar Masses */
  M_EARTH_MSUN: SI.M_EARTH / SI.M_SUN,
  /** Jupiter mass in Solar Masses */
  M_JUPITER_MSUN: SI.M_JUPITER / SI.M_SUN,
  /** AU to km */
  AU_KM: SI.AU_M / 1000,
  /** kpc to light years */
  KPC_LY: SI.KPC_M / SI.LY_M,
  /** AU/yr to km/s */
  AU_YR_TO_KMS: SI.AU_M / (SI.YEAR_S * 1000),
  /** kpc/Myr to km/s */
  KPC_MYR_TO_KMS: SI.KPC_M / (SI.MYR_S * 1000),
} as const;

export function getG(units: UnitSystem): number {
  return units === 'au_yr_msun' ? ASTRO.G_AU : ASTRO.G_KPC;
}

export function getC(units: UnitSystem): number {
  return units === 'au_yr_msun' ? ASTRO.C_AU : ASTRO.C_KPC;
}

/** Schwarzschild radius in meters for a given mass in Solar Masses */
export function schwarzschildRadiusMeters(massMsun: number): number {
  return (2 * SI.G * (massMsun * SI.M_SUN)) / (SI.C * SI.C);
}

/** Schwarzschild radius in simulation length units */
export function schwarzschildRadiusSim(massMsun: number, units: UnitSystem): number {
  const rsMeters = schwarzschildRadiusMeters(massMsun);
  return units === 'au_yr_msun' ? rsMeters / SI.AU_M : rsMeters / SI.KPC_M;
}

/** Hawking radiation temperature in Kelvin: T_H = hbar * c^3 / (8 * pi * G * M * k_B) */
export function hawkingTemperatureK(massMsun: number): number {
  const massKg = Math.max(massMsun * SI.M_SUN, 1e10);
  return (SI.HBAR * Math.pow(SI.C, 3)) / (8 * Math.PI * SI.G * massKg * SI.KB);
}

/** Eddington Luminosity in L_sun: L_Edd ~ 3.2e4 * (M / M_sun) L_sun */
export function eddingtonLuminosityLsun(massMsun: number): number {
  return 3.2e4 * massMsun;
}

/**
 * Exact Bardeen–Press–Teukolsky (1972) prograde Kerr ISCO radius in units of Rs (2GM/c²).
 *   a* = 0     -> 3.000 Rs (6 GM/c²)
 *   a* = 0.90  -> ~1.160 Rs
 *   a* = 0.998 -> ~0.618 Rs (~1.237 GM/c²)
 */
export function kerrISCORadiusInRs(spinA: number): number {
  const a = Math.max(-0.9999, Math.min(0.9999, spinA));
  const z1 =
    1 + Math.cbrt(1 - a * a) * (Math.cbrt(1 + a) + Math.cbrt(1 - a));
  const z2 = Math.sqrt(3 * a * a + z1 * z1);
  const sign = a >= 0 ? -1 : 1;
  const rInM = 3 + z2 + sign * Math.sqrt(Math.max(0, (3 - z1) * (3 + z1 + 2 * z2)));
  return rInM / 2; // convert from GM/c² to Rs = 2GM/c²
}

/** Gravitational time dilation factor dτ/dt = sqrt(1 - Rs/r) outside a mass */
export function gravitationalTimeDilation(massMsun: number, radiusMeters: number): number {
  const rs = schwarzschildRadiusMeters(massMsun);
  if (radiusMeters <= rs) return 0;
  return Math.sqrt(1 - rs / radiusMeters);
}

/** Format light-travel time from distance in light-years */
export function formatLightTravelTime(distLy: number): string {
  if (distLy < 0.0001) {
    const mins = distLy * 365.25 * 24 * 60;
    return mins < 1 ? `${(mins * 60).toFixed(1)} sec` : `${mins.toFixed(1)} min`;
  }
  if (distLy < 1) return `${(distLy * 365.25 * 24).toFixed(1)} hr`;
  if (distLy < 1000) return `${distLy.toFixed(1)} yr`;
  if (distLy < 1e6) return `${(distLy / 1000).toFixed(1)} kyr`;
  if (distLy < 1e9) return `${(distLy / 1e6).toFixed(2)} Myr`;
  return `${(distLy / 1e9).toFixed(2)} Gyr`;
}

/** Format physical numbers cleanly with scientific notation when extreme */
export function formatSci(value: number, precision = 3): string {
  if (!Number.isFinite(value)) return '—';
  const abs = Math.abs(value);
  if (abs === 0) return '0';
  if (abs >= 1e5 || abs < 1e-3) {
    return value.toExponential(precision - 1);
  }
  return value.toPrecision(precision);
}

export function formatLengthFromSim(simDist: number, units: UnitSystem): string {
  if (units === 'kpc_myr_msun') {
    if (simDist < 0.001) return `${(simDist * ASTRO.KPC_LY).toFixed(1)} ly`;
    if (simDist >= 1000) return `${(simDist / 1000).toFixed(2)} Mpc`;
    return `${simDist.toFixed(2)} kpc`;
  }
  if (simDist < 0.005) {
    const km = simDist * ASTRO.AU_KM;
    return `${formatSci(km, 3)} km`;
  }
  if (simDist > 63241) {
    return `${(simDist / 63241.077).toFixed(2)} ly`;
  }
  return `${simDist.toFixed(3)} AU`;
}

export function formatVelocityFromSim(simVel: number, units: UnitSystem): string {
  const kms = units === 'au_yr_msun'
    ? simVel * ASTRO.AU_YR_TO_KMS
    : simVel * ASTRO.KPC_MYR_TO_KMS;
  if (Math.abs(kms) > 10000) {
    const cFrac = kms / (SI.C / 1000);
    return `${formatSci(kms, 3)} km/s (${cFrac.toFixed(3)} c)`;
  }
  return `${kms.toFixed(2)} km/s`;
}

export function formatMassMsun(massMsun: number): string {
  if (massMsun < 0.0005) {
    const earths = massMsun / ASTRO.M_EARTH_MSUN;
    if (earths < 0.01) return `${formatSci(massMsun * SI.M_SUN, 3)} kg`;
    return `${earths.toFixed(2)} M⊕`;
  }
  if (massMsun < 0.05) {
    const jupiters = massMsun / ASTRO.M_JUPITER_MSUN;
    return `${jupiters.toFixed(2)} M♃`;
  }
  return `${formatSci(massMsun, 3)} M☉`;
}
