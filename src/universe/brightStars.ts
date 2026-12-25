import { skyToUnitDirEcliptic, type Vec3 } from './skyCoords.ts';

/**
 * Real Hipparcos / J2000 Brightest Stars & Iconic Constellation Stick Figures
 * positioned in TRUE Ecliptic J2000 directions matching the Solar System and Milky Way!
 */
export interface BrightStarEntry {
  id: string;
  name: string;
  ra: number;      // hours (J2000)
  dec: number;     // degrees (J2000)
  mag: number;     // apparent visual magnitude V
  color: string;   // approximate Planckian spectral color
}

export const BRIGHT_STARS: BrightStarEntry[] = [
  // Brightest Stars
  { id: 'sir', name: 'Sirius', ra: 6.752, dec: -16.716, mag: -1.46, color: '#cfe4ff' },
  { id: 'can', name: 'Canopus', ra: 6.399, dec: -52.696, mag: -0.74, color: '#f8f5e8' },
  { id: 'alp', name: 'Alpha Centauri', ra: 14.660, dec: -60.834, mag: -0.27, color: '#fff2cc' },
  { id: 'arc', name: 'Arcturus', ra: 14.261, dec: 19.182, mag: -0.05, color: '#ffb870' },
  { id: 'veg', name: 'Vega', ra: 18.616, dec: 38.784, mag: 0.03, color: '#bcd8ff' },
  { id: 'cap', name: 'Capella', ra: 5.278, dec: 45.998, mag: 0.08, color: '#ffeaad' },
  { id: 'pro', name: 'Procyon', ra: 7.655, dec: 5.225, mag: 0.34, color: '#f5f2e6' },
  { id: 'alt', name: 'Altair', ra: 19.846, dec: 8.868, mag: 0.76, color: '#e6f0ff' },
  { id: 'ald', name: 'Aldebaran', ra: 4.599, dec: 16.509, mag: 0.86, color: '#ff9d5c' },
  { id: 'spi', name: 'Spica', ra: 13.420, dec: -11.161, mag: 0.97, color: '#9fc5ff' },
  { id: 'ant', name: 'Antares', ra: 16.490, dec: -26.432, mag: 0.96, color: '#ff7048' },
  { id: 'pol', name: 'Pollux', ra: 7.755, dec: 28.026, mag: 1.14, color: '#ffd08e' },
  { id: 'fom', name: 'Fomalhaut', ra: 22.961, dec: -29.622, mag: 1.16, color: '#d8e8ff' },
  { id: 'den', name: 'Deneb', ra: 20.691, dec: 45.280, mag: 1.25, color: '#dceaff' },
  { id: 'reg', name: 'Regulus', ra: 10.139, dec: 11.967, mag: 1.35, color: '#b4d2ff' },
  { id: 'pol_n', name: 'Polaris', ra: 2.530, dec: 89.264, mag: 1.98, color: '#fff2cc' },

  // Orion
  { id: 'ori_bet', name: 'Betelgeuse', ra: 5.919, dec: 7.407, mag: 0.50, color: '#ff7d47' },
  { id: 'ori_rig', name: 'Rigel', ra: 5.242, dec: -8.202, mag: 0.13, color: '#a8d0ff' },
  { id: 'ori_bel', name: 'Bellatrix', ra: 5.419, dec: 6.350, mag: 1.64, color: '#aecfff' },
  { id: 'ori_aln', name: 'Alnilam', ra: 5.603, dec: -1.202, mag: 1.69, color: '#9fc5ff' },
  { id: 'ori_alt', name: 'Alnitak', ra: 5.679, dec: -1.943, mag: 1.77, color: '#9fc5ff' },
  { id: 'ori_min', name: 'Mintaka', ra: 5.533, dec: -0.299, mag: 2.23, color: '#a6ccff' },
  { id: 'ori_sai', name: 'Saiph', ra: 5.796, dec: -9.670, mag: 2.09, color: '#a4cbff' },

  // Ursa Major (Big Dipper)
  { id: 'uma_dub', name: 'Dubhe', ra: 11.062, dec: 61.751, mag: 1.79, color: '#ffd394' },
  { id: 'uma_mer', name: 'Merak', ra: 11.031, dec: 56.382, mag: 2.37, color: '#dceaff' },
  { id: 'uma_phe', name: 'Phecda', ra: 11.897, dec: 53.695, mag: 2.44, color: '#d8e8ff' },
  { id: 'uma_meg', name: 'Megrez', ra: 12.257, dec: 57.033, mag: 3.31, color: '#d8e8ff' },
  { id: 'uma_ali', name: 'Alioth', ra: 12.900, dec: 55.960, mag: 1.77, color: '#dceaff' },
  { id: 'uma_miz', name: 'Mizar', ra: 13.399, dec: 54.925, mag: 2.23, color: '#e2eeff' },
  { id: 'uma_alk', name: 'Alkaid', ra: 13.792, dec: 49.313, mag: 1.86, color: '#b4d2ff' },

  // Cassiopeia (W shape)
  { id: 'cas_cap', name: 'Caph', ra: 0.153, dec: 59.150, mag: 2.28, color: '#f8f3e4' },
  { id: 'cas_sch', name: 'Schedar', ra: 0.675, dec: 56.537, mag: 2.24, color: '#ffca84' },
  { id: 'cas_gam', name: 'Gamma Cas', ra: 0.945, dec: 60.717, mag: 2.15, color: '#9fc5ff' },
  { id: 'cas_ruc', name: 'Ruchbah', ra: 1.430, dec: 60.235, mag: 2.68, color: '#dceaff' },
  { id: 'cas_seg', name: 'Segin', ra: 1.907, dec: 63.670, mag: 3.35, color: '#aecfff' },

  // Crux (Southern Cross)
  { id: 'cru_acr', name: 'Acrux', ra: 12.443, dec: -63.099, mag: 0.76, color: '#9fc5ff' },
  { id: 'cru_mim', name: 'Mimosa', ra: 12.795, dec: -59.689, mag: 1.25, color: '#a4cbff' },
  { id: 'cru_gam', name: 'Gacrux', ra: 12.519, dec: -57.113, mag: 1.63, color: '#ff9060' },
  { id: 'cru_del', name: 'Imai', ra: 12.252, dec: -58.749, mag: 2.75, color: '#aecfff' },

  // Cygnus (Northern Cross)
  { id: 'cyg_sad', name: 'Sadr', ra: 20.370, dec: 40.257, mag: 2.23, color: '#fff2cc' },
  { id: 'cyg_alb', name: 'Albireo', ra: 19.512, dec: 27.960, mag: 3.05, color: '#ffbe70' },
  { id: 'cyg_gie', name: 'Gienah', ra: 20.770, dec: 33.970, mag: 2.48, color: '#ffd08e' },
  { id: 'cyg_faw', name: 'Fawaris', ra: 19.750, dec: 45.131, mag: 2.86, color: '#d8e8ff' },

  // Scorpius
  { id: 'sco_sha', name: 'Shaula', ra: 17.560, dec: -37.104, mag: 1.62, color: '#a6ccff' },
  { id: 'sco_sar', name: 'Sargas', ra: 17.622, dec: -42.998, mag: 1.87, color: '#fff0c4' },
  { id: 'sco_dsh', name: 'Dschubba', ra: 16.006, dec: -22.622, mag: 2.29, color: '#a6ccff' },
  { id: 'sco_acr', name: 'Graffias', ra: 16.091, dec: -19.805, mag: 2.56, color: '#a6ccff' },
];

export const CONSTELLATION_EDGES: readonly (readonly [string, string])[] = [
  // Orion
  ['ori_bet', 'ori_bel'], ['ori_bet', 'ori_alt'], ['ori_bel', 'ori_min'],
  ['ori_min', 'ori_aln'], ['ori_aln', 'ori_alt'],
  ['ori_min', 'ori_rig'], ['ori_alt', 'ori_sai'], ['ori_rig', 'ori_sai'],
  // Big Dipper
  ['uma_dub', 'uma_mer'], ['uma_mer', 'uma_phe'], ['uma_phe', 'uma_meg'], ['uma_meg', 'uma_dub'],
  ['uma_meg', 'uma_ali'], ['uma_ali', 'uma_miz'], ['uma_miz', 'uma_alk'],
  // Cassiopeia
  ['cas_cap', 'cas_sch'], ['cas_sch', 'cas_gam'], ['cas_gam', 'cas_ruc'], ['cas_ruc', 'cas_seg'],
  // Southern Cross
  ['cru_acr', 'cru_gam'], ['cru_mim', 'cru_del'],
  // Northern Cross (Cygnus)
  ['den', 'cyg_sad'], ['cyg_sad', 'cyg_alb'], ['cyg_faw', 'cyg_sad'], ['cyg_sad', 'cyg_gie'],
  // Scorpius
  ['sco_acr', 'sco_dsh'], ['sco_dsh', 'ant'], ['ant', 'sco_sar'], ['sco_sar', 'sco_sha'],
  // Summer Triangle
  ['veg', 'den'], ['den', 'alt'], ['alt', 'veg'],
];

export function getStarDir(id: string): Vec3 | null {
  const s = BRIGHT_STARS.find((b) => b.id === id);
  return s ? skyToUnitDirEcliptic(s.ra, s.dec) : null;
}
