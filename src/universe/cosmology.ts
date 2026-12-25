/**
 * Simplified flat ΛCDM Friedmann scale factor a(t) model (Ω_m = 0.315, Ω_Λ = 0.685, t_0 = 13.8 Gyr)
 * used by the Cosmic Epoch Timeline slider to scale intergalactic space and cross-fade the CMB!
 */
const OMEGA_M = 0.315;
const OMEGA_L = 0.685;
const H0_GYR = 0.0689; // ~67.4 km/s/Mpc in Gyr^-1

export interface CosmicEpoch {
  ageGyr: number;
  scaleFactor: number;
  redshiftZ: number;
  cmbOpacity: number;
  label: string;
}

/**
 * Analytic flat-ΛCDM scale factor:
 * a(t) = (Ω_m / Ω_Λ)^(1/3) * sinh(1.5 * H0 * sqrt(Ω_Λ) * t)^(2/3)
 * normalized so a(13.8 Gyr) ≈ 1.000.
 */
export function computeScaleFactor(ageGyr: number): number {
  const t = Math.max(0.00038, ageGyr); // clamp to recombination (380,000 yr)
  const k = 1.5 * H0_GYR * Math.sqrt(OMEGA_L);
  const raw = Math.cbrt(OMEGA_M / OMEGA_L) * Math.pow(Math.sinh(k * t), 2 / 3);
  const rawNow = Math.cbrt(OMEGA_M / OMEGA_L) * Math.pow(Math.sinh(k * 13.8), 2 / 3);
  return raw / rawNow;
}

export function evaluateCosmicEpoch(sliderT: number): CosmicEpoch {
  // sliderT in [0, 1]: 0 -> 380 kyr (CMB), 0.5 -> 13.8 Gyr (Present), 1.0 -> 80 Gyr (Far Future)
  const clamped = Math.max(0, Math.min(1, sliderT));
  const ageGyr =
    clamped <= 0.5
      ? 0.00038 * Math.pow(13.8 / 0.00038, clamped / 0.5)
      : 13.8 + (clamped - 0.5) * 2 * (80 - 13.8);

  const a = computeScaleFactor(ageGyr);
  const z = Math.max(0, 1 / Math.max(a, 1e-4) - 1);

  let label = 'Present Day';
  if (ageGyr < 0.01) label = 'Recombination (CMB)';
  else if (ageGyr < 0.4) label = 'Cosmic Dark Ages';
  else if (ageGyr < 2.0) label = 'First Galaxies';
  else if (ageGyr < 9.0) label = 'Cosmic Noon';
  else if (ageGyr < 18.0) label = 'Present Epoch';
  else label = 'Dark Energy Acceleration';

  // CMB glow strongest near recombination, fading to 0 by ~0.3 Gyr
  const cmbOpacity = ageGyr < 0.05 ? 0.92 : ageGyr < 0.6 ? Math.max(0, 1 - Math.log10(ageGyr / 0.05) / Math.log10(12)) * 0.92 : 0;

  return { ageGyr, scaleFactor: a, redshiftZ: z, cmbOpacity, label };
}
