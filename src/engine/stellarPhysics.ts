import type { Body, EvolutionStage, SimEvent } from './types.ts';
import { ASTRO, SI, schwarzschildRadiusSim } from './units.ts';

export interface StellarProperties {
  luminosityLsun: number;
  radiusRsun: number;
  temperatureK: number;
  spectralClass: string;
  color: string;
  mainSeqLifetimeYr: number;
}

/**
 * Compute piecewise main-sequence mass-luminosity, mass-radius,
 * Stefan-Boltzmann effective temperature, and main-sequence lifetime.
 */
export function computeMainSequenceProps(massMsun: number): StellarProperties {
  const m = Math.max(massMsun, 0.01);
  let luminosityLsun: number;
  if (m < 0.43) {
    luminosityLsun = 0.23 * Math.pow(m, 2.3);
  } else if (m < 2) {
    luminosityLsun = Math.pow(m, 4.0);
  } else if (m < 55) {
    luminosityLsun = 1.4 * Math.pow(m, 3.5);
  } else {
    luminosityLsun = 32000 * m;
  }

  let radiusRsun: number;
  if (m < 1.0) {
    radiusRsun = Math.pow(m, 0.8);
  } else {
    radiusRsun = Math.pow(m, 0.57);
  }

  // Stefan-Boltzmann law: L / L_sun = (R / R_sun)^2 * (T / T_sun)^4
  const temperatureK = SI.T_SUN_K * Math.pow(luminosityLsun / (radiusRsun * radiusRsun), 0.25);

  // Main sequence lifetime ~ 1e10 * (M / L) years
  const mainSeqLifetimeYr = Math.max(2.5e6, 1.0e10 * (m / luminosityLsun));

  const spectralClass = classifySpectral(temperatureK, 'main_sequence');
  const color = temperatureToHex(temperatureK);

  return {
    luminosityLsun,
    radiusRsun,
    temperatureK,
    spectralClass,
    color,
    mainSeqLifetimeYr,
  };
}

export function classifySpectral(tempK: number, stage: EvolutionStage): string {
  if (stage === 'black_hole') return 'BH (Event Horizon)';
  if (stage === 'neutron_star') return 'NS (Pulsar)';
  if (stage === 'white_dwarf') return 'DA (White Dwarf)';
  if (stage === 'substellar') return 'L/T (Brown Dwarf)';

  let cls = 'M';
  if (tempK >= 30000) cls = 'O';
  else if (tempK >= 10000) cls = 'B';
  else if (tempK >= 7500) cls = 'A';
  else if (tempK >= 6000) cls = 'F';
  else if (tempK >= 5200) cls = 'G';
  else if (tempK >= 3700) cls = 'K';

  if (stage === 'red_giant') return `${cls} III/Ia (Giant)`;
  return `${cls} V`;
}

/**
 * Approximate Planckian blackbody RGB color from Kelvin temperature (1,000 K – 45,000 K)
 * using Tanner Helland's empirical blackbody fit.
 */
export function temperatureToHex(kelvin: number): string {
  const t = Math.min(45000, Math.max(1000, kelvin)) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }

  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v: number) => clampByte(v).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Advance stellar evolution for a single star and emit astrophysical events
 * (Red Giant expansion -> Planetary Nebula / Core-Collapse Supernova -> Remnant).
 */
export function stepStellarEvolution(
  body: Body,
  deltaAgeYr: number,
  simTime: number,
  events: SimEvent[],
): void {
  if (
    body.kind !== 'star' &&
    body.kind !== 'red_giant'
  ) {
    return;
  }
  if (body.initialMass < 0.08) {
    body.evolutionStage = 'substellar';
    return;
  }

  body.ageYr += deltaAgeYr;
  const tauMS = body.mainSeqLifetimeYr ?? computeMainSequenceProps(body.initialMass).mainSeqLifetimeYr;
  body.mainSeqLifetimeYr = tauMS;
  const phase = body.ageYr / tauMS;

  if (phase < 1.0) {
    body.evolutionStage = 'main_sequence';
    return;
  }

  // Red Giant / Supergiant phase: 1.0 <= phase < 1.15
  if (phase < 1.15) {
    if (body.evolutionStage !== 'red_giant') {
      body.evolutionStage = 'red_giant';
      body.kind = 'red_giant';
      events.push({
        time: simTime,
        type: 'remnant',
        message: `${body.name} exhausted core hydrogen and expanded into a Red Giant.`,
      });
    }
    const giantProgress = (phase - 1.0) / 0.15; // 0..1
    const baseProps = computeMainSequenceProps(body.initialMass);
    const maxExpansion = body.initialMass > 8 ? 14 : 8;
    const scale = 1 + (maxExpansion - 1) * Math.sin(giantProgress * Math.PI * 0.5);
    const giantTemp = Math.max(2900, baseProps.temperatureK * (1 - 0.48 * giantProgress));
    body.temperatureK = giantTemp;
    body.luminosityLsun = baseProps.luminosityLsun * (1 + 12 * giantProgress);
    body.physicalRadius = baseProps.radiusRsun * ASTRO.R_SUN_AU * scale;
    body.visualRadius = Math.max(body.visualRadius, 0.25) * (1 + 0.008); // bounded in renderer
    body.visualRadius = Math.min(body.visualRadius, 1.8);
    body.color = temperatureToHex(giantTemp);
    body.spectralClass = classifySpectral(giantTemp, 'red_giant');
    return;
  }

  // End of stellar life -> Remnant formation!
  collapseStarToRemnant(body, simTime, events);
}

/**
 * Trigger immediate stellar collapse / supernova based on initialMass.
 */
export function collapseStarToRemnant(body: Body, simTime: number, events: SimEvent[]): void {
  const mInit = body.initialMass;

  if (mInit < 8.0) {
    // Shed envelope -> Planetary Nebula + White Dwarf
    const wdMass = Math.min(1.38, Math.max(0.5, 0.45 + 0.1 * mInit));
    body.mass = wdMass;
    body.kind = 'white_dwarf';
    body.evolutionStage = 'white_dwarf';
    body.temperatureK = 28000;
    body.luminosityLsun = 0.05;
    body.physicalRadius = 0.012 * ASTRO.R_SUN_AU;
    body.visualRadius = 0.14;
    body.color = '#d9eeff';
    body.spectralClass = 'DA (White Dwarf)';
    body.supernovaTimer = 3.5;
    events.push({
      time: simTime,
      type: 'supernova',
      message: `${body.name} shed a planetary nebula, leaving a ${wdMass.toFixed(2)} M☉ White Dwarf.`,
    });
  } else if (mInit < 20.0) {
    // Core-Collapse Supernova -> Neutron Star
    const nsMass = Math.min(2.1, 1.35 + (mInit - 8) * 0.06);
    body.mass = nsMass;
    body.kind = 'neutron_star';
    body.evolutionStage = 'neutron_star';
    body.temperatureK = 600000;
    body.luminosityLsun = 0.2;
    body.physicalRadius = (12e3) / SI.AU_M;
    body.visualRadius = 0.11;
    body.color = '#7ae6ff';
    body.spectralClass = 'NS (Pulsar)';
    body.supernovaTimer = 5.0;
    events.push({
      time: simTime,
      type: 'supernova',
      message: `SUPERNOVA! ${body.name} exploded and collapsed into a ${nsMass.toFixed(2)} M☉ Neutron Star!`,
    });
  } else {
    // Hypernova / Direct Collapse -> Stellar-Mass Black Hole
    const bhMass = Math.max(3.2, mInit * 0.38);
    body.mass = bhMass;
    body.kind = 'black_hole';
    body.evolutionStage = 'black_hole';
    body.temperatureK = 0;
    body.luminosityLsun = 0;
    body.physicalRadius = schwarzschildRadiusSim(bhMass, 'au_yr_msun');
    body.visualRadius = Math.max(0.28, Math.min(0.9, 0.2 + Math.log10(bhMass) * 0.18));
    body.color = '#050508';
    body.spectralClass = 'BH (Event Horizon)';
    body.supernovaTimer = 6.0;
    body.accretionFlare = 1.8;
    events.push({
      time: simTime,
      type: 'supernova',
      message: `HYPERNOVA! ${body.name} collapsed into a ${bhMass.toFixed(1)} M☉ Black Hole!`,
    });
  }
}
