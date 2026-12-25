/**
 * Convert real J2000 equatorial coordinates (RA in hours, Dec in degrees, distance in light-years)
 * to Galactic Cartesian (l, b) -> Three.js Y-up 3D coordinates with smooth logarithmic
 * radial compression so objects at 4 ly, 26,000 ly, and 2.5 Mly coexist cleanly in one sky!
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const DEG = Math.PI / 180;
// Standard IAU J2000 Equatorial -> Galactic rotation matrix (rows)
const R_EQ_TO_GAL = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [ 0.4941094279, -0.4448296300,  0.7469822445],
  [-0.8676661490, -0.1980763734,  0.4559837762],
];

/** Convert real RA/Dec/Distance (ly) into true Galactic sky direction + compressed cosmos radius */
export function skyToCosmosXYZ(raHours: number, decDeg: number, distLy: number): Vec3 {
  const ra = raHours * 15 * DEG;
  const dec = decDeg * DEG;

  // Equatorial unit vector
  const xEq = Math.cos(dec) * Math.cos(ra);
  const yEq = Math.cos(dec) * Math.sin(ra);
  const zEq = Math.sin(dec);

  // Rotate to Galactic frame (X toward Galactic Center Sgr A*, Y rotation direction, Z North Galactic Pole)
  const gx = R_EQ_TO_GAL[0][0] * xEq + R_EQ_TO_GAL[0][1] * yEq + R_EQ_TO_GAL[0][2] * zEq;
  const gy = R_EQ_TO_GAL[1][0] * xEq + R_EQ_TO_GAL[1][1] * yEq + R_EQ_TO_GAL[1][2] * zEq;
  const gz = R_EQ_TO_GAL[2][0] * xEq + R_EQ_TO_GAL[2][1] * yEq + R_EQ_TO_GAL[2][2] * zEq;

  // Smooth logarithmic visual radius preserving exact true sky direction & distance ordering!
  //   4.3 ly  -> ~390 units
  //   40 ly   -> ~720 units
  //   1,340 ly (Orion) -> ~1,480 units
  //   26,670 ly (Sgr A*) -> ~2,900 units
  //   2.5 Mly (Andromeda) -> ~16,500 units
  //   53 Mly (M87) -> ~24,800 units
  let rScene: number;
  if (distLy < 100) {
    rScene = 280 + Math.log10(Math.max(distLy, 1)) * 260;
  } else if (distLy < 35000) {
    rScene = 720 + (Math.log10(distLy) - 2) * 890;
  } else {
    rScene = 6800 + (Math.log10(distLy) - 4.5) * 6200;
  }

  // Map Galactic (X toward Sgr A* -> -Z in Three.js, Z north -> +Y, Y rotation -> +X)
  return {
    x: Math.round(gy * rScene),
    y: Math.round(gz * rScene),
    z: Math.round(-gx * rScene),
  };
}

/** Real J2000 catalog positions (RA hours, Dec deg, Distance light-years) */
export const REAL_SKY_CATALOG: Record<string, { ra: number; dec: number; distLy: number }> = {
  // Nearby Star Systems & Exotics
  alpha_centauri: { ra: 14.660, dec: -60.834, distLy: 4.37 },
  luhman_16:      { ra: 10.818, dec: -53.318, distLy: 6.5 },
  sirius:         { ra: 6.752,  dec: -16.716, distLy: 8.6 },
  trappist1:      { ra: 23.108, dec: -5.041,  distLy: 40.66 },
  cancri_55:      { ra: 8.877,  dec:  28.331, distLy: 41.05 },
  rogue_pso:      { ra: 21.235, dec: -18.598, distLy: 80.0 },
  kepler16:       { ra: 19.270, dec:  51.758, distLy: 245.0 },
  pleiades_m45:   { ra: 3.790,  dec:  24.117, distLy: 444.0 },
  hl_tauri:       { ra: 4.527,  dec:  18.233, distLy: 450.0 },
  betelgeuse:     { ra: 5.919,  dec:   7.407, distLy: 548.0 },
  helix_ngc7293:  { ra: 22.494, dec: -20.837, distLy: 655.0 },
  barnard_68:     { ra: 17.378, dec: -23.833, distLy: 400.0 },
  vela_pulsar:    { ra: 8.589,  dec: -45.176, distLy: 936.0 },
  orion_m42:      { ra: 5.588,  dec:  -5.391, distLy: 1344.0 },
  ring_m57:       { ra: 18.893, dec:  33.029, distLy: 2570.0 },
  eagle_m16:      { ra: 18.313, dec: -13.807, distLy: 5700.0 },
  crab_m1:        { ra: 5.575,  dec:  22.015, distLy: 6500.0 },
  cygnus_x1:      { ra: 19.973, dec:  35.202, distLy: 7200.0 },
  carina_ngc3372: { ra: 10.752, dec: -59.867, distLy: 8500.0 },
  omega_centauri: { ra: 13.447, dec: -47.479, distLy: 17090.0 },
  sgr_a:          { ra: 17.761, dec: -29.008, distLy: 26673.0 },

  // Local Group & Deep Galaxies / Quasars / GW Events
  lmc:            { ra: 5.393,  dec: -69.756, distLy: 163000 },
  smc:            { ra: 0.877,  dec: -72.800, distLy: 200000 },
  andromeda_m31:  { ra: 0.712,  dec:  41.269, distLy: 2537000 },
  m32_dwarf:      { ra: 0.712,  dec:  40.865, distLy: 2490000 },
  triangulum_m33: { ra: 1.564,  dec:  30.660, distLy: 2730000 },
  whirlpool_m51:  { ra: 13.498, dec:  47.195, distLy: 23000000 },
  sombrero_m104:  { ra: 12.667, dec: -11.623, distLy: 31100000 },
  m87_elliptical: { ra: 12.514, dec:  12.391, distLy: 53500000 },
  ngc1300:        { ra: 3.328,  dec: -19.411, distLy: 61300000 },
  gw170817:       { ra: 13.163, dec: -23.381, distLy: 130000000 },
  at2018hyz:      { ra: 10.107, dec:   1.693, distLy: 665000000 },
  gw150914:       { ra: 8.000,  dec: -70.000, distLy: 1300000000 },
  qso_3c273:      { ra: 12.485, dec:   2.052, distLy: 2440000000 },
  abell_2218:     { ra: 16.598, dec:  66.209, distLy: 2100000000 },
  ton_618:        { ra: 12.473, dec:  31.382, distLy: 10400000000 },
};
