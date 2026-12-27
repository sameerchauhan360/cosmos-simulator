/**
 * Convert real J2000 equatorial coordinates (RA in hours, Dec in degrees, distance in light-years)
 * directly into the TRUE **Ecliptic J2000** Three.js Y-up frame used by the Solar System:
 *   +X = Vernal Equinox (γ)
 *   +Y = North Ecliptic Pole (NEP)
 *   -Z = +Y_ecliptic (Summer Solstice direction)
 *
 * This guarantees the real 60.2° tilt between the Milky Way Galactic plane and the
 * Ecliptic planetary plane, keeping skybox, stars, nebulae, and galaxies unified!
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

const DEG = Math.PI / 180;
export const ECLIPTIC_OBLIQUITY_RAD = 23.4392911 * DEG;

/** IAU J2000 Equatorial -> Galactic rotation matrix (rows) */
export const R_EQ_TO_GAL: readonly (readonly [number, number, number])[] = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [ 0.4941094279, -0.4448296300,  0.7469822445],
  [-0.8676661490, -0.1980763734,  0.4559837762],
];

/** Convert Equatorial J2000 unit vector -> Three.js Y-up Ecliptic J2000 unit vector */
export function equatorialToEclipticThree(xEq: number, yEq: number, zEq: number): Vec3 {
  const ce = Math.cos(ECLIPTIC_OBLIQUITY_RAD);
  const se = Math.sin(ECLIPTIC_OBLIQUITY_RAD);
  const xEcl = xEq;
  const yEcl = yEq * ce + zEq * se;
  const zEcl = -yEq * se + zEq * ce;
  return { x: xEcl, y: zEcl, z: -yEcl };
}

/** Convert Galactic J2000 unit vector -> Three.js Y-up Ecliptic J2000 unit vector */
export function galacticToEclipticThree(gx: number, gy: number, gz: number): Vec3 {
  // Inverse (transpose) of orthogonal R_EQ_TO_GAL
  const xEq = R_EQ_TO_GAL[0][0] * gx + R_EQ_TO_GAL[1][0] * gy + R_EQ_TO_GAL[2][0] * gz;
  const yEq = R_EQ_TO_GAL[0][1] * gx + R_EQ_TO_GAL[1][1] * gy + R_EQ_TO_GAL[2][1] * gz;
  const zEq = R_EQ_TO_GAL[0][2] * gx + R_EQ_TO_GAL[1][2] * gy + R_EQ_TO_GAL[2][2] * gz;
  return equatorialToEclipticThree(xEq, yEq, zEq);
}

/**
 * Exact orthonormal basis matrix (column vectors) mapping skyMesh local coordinates:
 *   local +X (u=0.5 Galactic Center Sgr A*) -> Ecliptic direction of Sgr A*
 *   local +Y (North Galactic Pole)          -> Ecliptic direction of NGP (60.2° tilt!)
 *   local +Z (u=0.25 l=90°? right-handed!)  -> local X × local Y
 */
export function getGalacticSkyBasisEcliptic(): {
  right: Vec3;   // maps local +X (u=0.5 Galactic Center)
  up: Vec3;      // maps local +Y (North Galactic Pole)
  forward: Vec3; // maps local +Z (right-handed cross)
} {
  // Galactic (+1, 0, 0) = Sgr A*
  const gc = galacticToEclipticThree(1, 0, 0);
  // Galactic (0, 0, +1) = North Galactic Pole (~60.2° from North Ecliptic Pole!)
  const ngp = galacticToEclipticThree(0, 0, 1);
  // In Three.js SphereGeometry, u=0.5 is (+1,0,0), u=0.25 is (0,0,+1) = l=-90° (right-handed: +X × +Y = +Z)
  const fx = gc.y * ngp.z - gc.z * ngp.y;
  const fy = gc.z * ngp.x - gc.x * ngp.z;
  const fz = gc.x * ngp.y - gc.y * ngp.x;
  const fLen = Math.hypot(fx, fy, fz) || 1;
  return {
    right: gc,
    up: ngp,
    forward: { x: fx / fLen, y: fy / fLen, z: fz / fLen },
  };
}

/** Convert RA (hr), Dec (deg), Distance (ly) -> true Ecliptic J2000 sky direction + log-compressed cosmos radius */
export function skyToCosmosXYZ(raHours: number, decDeg: number, distLy: number): Vec3 {
  const ra = raHours * 15 * DEG;
  const dec = decDeg * DEG;
  const xEq = Math.cos(dec) * Math.cos(ra);
  const yEq = Math.cos(dec) * Math.sin(ra);
  const zEq = Math.sin(dec);
  const dir = equatorialToEclipticThree(xEq, yEq, zEq);

  // Smooth logarithmic visual radius preserving exact true sky direction & monotonic distance ordering!
  let rScene: number;
  if (distLy < 100) {
    rScene = 280 + Math.log10(Math.max(distLy, 1)) * 260;
  } else if (distLy < 35000) {
    rScene = 720 + (Math.log10(distLy) - 2) * 890;
  } else {
    rScene = 6800 + (Math.log10(distLy) - 4.5) * 6200;
  }

  return {
    x: Math.round(dir.x * rScene),
    y: Math.round(dir.y * rScene),
    z: Math.round(dir.z * rScene),
  };
}

/** Convert RA (hr), Dec (deg) -> unit direction vector in Ecliptic J2000 Three.js frame */
export function skyToUnitDirEcliptic(raHours: number, decDeg: number): Vec3 {
  const ra = raHours * 15 * DEG;
  const dec = decDeg * DEG;
  return equatorialToEclipticThree(
    Math.cos(dec) * Math.cos(ra),
    Math.cos(dec) * Math.sin(ra),
    Math.sin(dec),
  );
}

/** Real J2000 catalog positions (RA hours, Dec deg, Distance light-years) */
export const REAL_SKY_CATALOG: Record<string, { ra: number; dec: number; distLy: number }> = {
  // Nearby Star Systems, Exoplanet Hosts & Stellar Exotics
  alpha_centauri: { ra: 14.660, dec: -60.834, distLy: 4.37 },
  luhman_16:      { ra: 10.818, dec: -53.318, distLy: 6.5 },
  sirius:         { ra: 6.752,  dec: -16.716, distLy: 8.6 },
  fomalhaut:      { ra: 22.961, dec: -29.622, distLy: 25.13 },
  trappist1:      { ra: 23.108, dec: -5.041,  distLy: 40.66 },
  cancri_55:      { ra: 8.877,  dec:  28.331, distLy: 41.05 },
  rogue_pso:      { ra: 21.235, dec: -18.598, distLy: 80.0 },
  k2_18:          { ra: 11.504, dec:   7.589, distLy: 124.0 },
  kepler16:       { ra: 19.270, dec:  51.758, distLy: 245.0 },
  pleiades_m45:   { ra: 3.790,  dec:  24.117, distLy: 444.0 },
  hl_tauri:       { ra: 4.527,  dec:  18.233, distLy: 450.0 },
  betelgeuse:     { ra: 5.919,  dec:   7.407, distLy: 548.0 },
  helix_ngc7293:  { ra: 22.494, dec: -20.837, distLy: 655.0 },
  barnard_68:     { ra: 17.378, dec: -23.833, distLy: 400.0 },
  vela_pulsar:    { ra: 8.589,  dec: -45.176, distLy: 936.0 },
  orion_m42:      { ra: 5.588,  dec:  -5.391, distLy: 1344.0 },
  psr_j0737:      { ra: 7.630,  dec: -30.661, distLy: 2400.0 },
  veil_nebula:    { ra: 20.761, dec:  30.717, distLy: 2400.0 },
  psr_b1257:      { ra: 13.002, dec:  12.683, distLy: 2300.0 },
  ring_m57:       { ra: 18.893, dec:  33.029, distLy: 2570.0 },
  eagle_m16:      { ra: 18.313, dec: -13.807, distLy: 5700.0 },
  crab_m1:        { ra: 5.575,  dec:  22.015, distLy: 6500.0 },
  cygnus_x1:      { ra: 19.973, dec:  35.202, distLy: 7200.0 },
  eta_carinae:    { ra: 10.751, dec: -59.685, distLy: 7500.0 },
  wr_104:         { ra: 18.034, dec: -23.629, distLy: 8400.0 },
  carina_ngc3372: { ra: 10.752, dec: -59.867, distLy: 8500.0 },
  cassiopeia_a:   { ra: 23.390, dec:  58.815, distLy: 11000.0 },
  omega_centauri: { ra: 13.447, dec: -47.479, distLy: 17090.0 },
  ss_433:         { ra: 19.197, dec:   4.983, distLy: 18000.0 },
  sgr_a:          { ra: 17.761, dec: -29.008, distLy: 26673.0 },
  fermi_bubbles:  { ra: 17.761, dec: -29.008, distLy: 26673.0 },
  magnetar_sgr1806: { ra: 18.144, dec: -20.411, distLy: 28000.0 },

  // Local Group, Galaxies, Mergers & Deep-Universe JWST Frontier
  sgr_dwarf:      { ra: 18.918, dec: -30.545, distLy: 65000 },
  lmc:            { ra: 5.393,  dec: -69.756, distLy: 163000 },
  sn_1987a:       { ra: 5.591,  dec: -69.270, distLy: 168000 },
  smc:            { ra: 0.877,  dec: -72.800, distLy: 200000 },
  andromeda_m31:  { ra: 0.712,  dec:  41.269, distLy: 2537000 },
  m32_dwarf:      { ra: 0.712,  dec:  40.865, distLy: 2490000 },
  triangulum_m33: { ra: 1.564,  dec:  30.660, distLy: 2730000 },
  m82_starburst:  { ra: 9.931,  dec:  69.680, distLy: 12000000 },
  centaurus_a:    { ra: 13.424, dec: -43.019, distLy: 13000000 },
  whirlpool_m51:  { ra: 13.498, dec:  47.195, distLy: 23000000 },
  sombrero_m104:  { ra: 12.667, dec: -11.623, distLy: 31100000 },
  antennae:       { ra: 12.032, dec: -18.882, distLy: 45000000 },
  m87_elliptical: { ra: 12.514, dec:  12.391, distLy: 53500000 },
  ngc1300:        { ra: 3.328,  dec: -19.411, distLy: 61300000 },
  gw170817:       { ra: 13.163, dec: -23.381, distLy: 130000000 },
  cartwheel:      { ra: 0.629,  dec: -33.716, distLy: 500000000 },
  hoags_object:   { ra: 15.288, dec:  21.586, distLy: 600000000 },
  at2018hyz:      { ra: 10.107, dec:   1.693, distLy: 665000000 },
  bootes_void:    { ra: 14.833, dec:  46.000, distLy: 700000000 },
  gw150914:       { ra: 8.000,  dec: -70.000, distLy: 1300000000 },
  abell_2218:     { ra: 16.598, dec:  66.209, distLy: 2100000000 },
  qso_3c273:      { ra: 12.485, dec:   2.052, distLy: 2440000000 },
  frb_121102:     { ra: 5.533,  dec:  33.148, distLy: 3000000000 },
  ton_618:        { ra: 12.473, dec:  31.382, distLy: 10400000000 },
  jades_gs_z14:   { ra: 3.539,  dec: -27.798, distLy: 33600000000 },
  // Phase 2 Exoplanet Systems & Relativistic Galaxies / Lensing
  beta_pictoris:  { ra: 5.788,  dec: -51.066, distLy: 63.4 },
  toi_178:        { ra: 0.487,  dec: -30.454, distLy: 205.0 },
  pds_70:         { ra: 14.136, dec: -40.964, distLy: 370.0 },
  j1407:          { ra: 14.080, dec: -39.760, distLy: 434.0 },
  kepler_90:      { ra: 18.962, dec:  49.305, distLy: 2840.0 },
  cygnus_a:       { ra: 19.991, dec:  40.734, distLy: 760000000 },
  einstein_cross: { ra: 22.675, dec:   3.359, distLy: 8000000000 },
  // Remaining Part 1 Catalog (stars, variables, exoplanets, nebulae, clusters, galaxies, LSS)
  wise_0855:      { ra: 8.920,  dec:  -7.245, distLy: 7.4 },
  vega:           { ra: 18.616, dec:  38.784, distLy: 25.04 },
  lhs_1140:       { ra: 0.749,  dec: -15.272, distLy: 48.8 },
  hd_209458:      { ra: 22.053, dec:  18.884, distLy: 159.0 },
  delta_cephei:   { ra: 22.486, dec:  58.415, distLy: 887.0 },
  hh_47:          { ra: 8.431,  dec: -51.010, distLy: 1470.0 },
  kepler_1520:    { ra: 19.397, dec:  51.404, distLy: 1500.0 },
  vy_cma:         { ra: 7.383,  dec: -25.768, distLy: 3900.0 },
  ic_443:         { ra: 6.283,  dec:  22.600, distLy: 5000.0 },
  stephenson_218: { ra: 18.510, dec:  -6.017, distLy: 19000.0 },
  r136a1:         { ra: 5.645,  dec: -69.101, distLy: 163000.0 },
  ngc_1052_df2:   { ra: 2.696,  dec:  -8.403, distLy: 65000000 },
  stephans_q:     { ra: 22.600, dec:  33.967, distLy: 290000000 },
  mice_gal:       { ra: 12.770, dec:  30.722, distLy: 290000000 },
  shapley:        { ra: 13.450, dec: -31.500, distLy: 650000000 },
  oj_287:         { ra: 8.914,  dec:  20.109, distLy: 3500000000 },
  jwst_lrd:       { ra: 10.008, dec:   2.300, distLy: 24000000000 },
};
