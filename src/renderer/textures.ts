import * as THREE from 'three';

/**
 * Seamless 3D value noise & fBM evaluated on unit sphere coordinates so
 * equirectangular planet textures have ZERO polar pinching or longitudinal seams.
 */
function hash3(ix: number, iy: number, iz: number, seed: number): number {
  let n = ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1597334677;
  n = (n ^ (n >> 13)) * 1274126177;
  return ((n ^ (n >> 16)) >>> 0) / 4294967296;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function noise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fy = smooth(y - iy);
  const fz = smooth(z - iz);

  const n000 = hash3(ix, iy, iz, seed);
  const n100 = hash3(ix + 1, iy, iz, seed);
  const n010 = hash3(ix, iy + 1, iz, seed);
  const n110 = hash3(ix + 1, iy + 1, iz, seed);
  const n001 = hash3(ix, iy, iz + 1, seed);
  const n101 = hash3(ix + 1, iy, iz + 1, seed);
  const n011 = hash3(ix, iy + 1, iz + 1, seed);
  const n111 = hash3(ix + 1, iy + 1, iz + 1, seed);

  const nx00 = lerp(n000, n100, fx);
  const nx10 = lerp(n010, n110, fx);
  const nx01 = lerp(n001, n101, fx);
  const nx11 = lerp(n011, n111, fx);

  return lerp(lerp(nx00, nx10, fy), lerp(nx01, nx11, fy), fz);
}

function fbm3(x: number, y: number, z: number, seed: number, octaves = 5): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    val += amp * noise3(x * freq, y * freq, z * freq, seed + i * 31);
    norm += amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return val / norm;
}

function ridged3(x: number, y: number, z: number, seed: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    const n = noise3(x * freq, y * freq, z * freq, seed + i * 47);
    const r = 1 - Math.abs(n * 2 - 1);
    val += amp * r * r;
    norm += amp;
    freq *= 2.1;
    amp *= 0.5;
  }
  return val / norm;
}

export type PlanetTextureKind =
  | 'earth'
  | 'mars'
  | 'venus'
  | 'mercury'
  | 'moon'
  | 'jupiter'
  | 'saturn'
  | 'uranus'
  | 'neptune'
  | 'pluto'
  | 'ceres'
  | 'io'
  | 'europa'
  | 'ganymede'
  | 'callisto'
  | 'titan'
  | 'enceladus'
  | 'rogue'
  | 'brown_dwarf'
  | 'generic_rocky'
  | 'generic_gas'
  | 'exo_ocean'
  | 'exo_lava'
  | 'exo_ice';

export interface PlanetTextureSet {
  map: THREE.Texture;
  bumpMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
  cloudsMap?: THREE.Texture;
  nightMap?: THREE.Texture;
  atmosphereColor: string;
  atmosphereIntensity: number;
}

const textureCache = new Map<string, PlanetTextureSet>();
const ringCache = new Map<string, THREE.Texture>();
const texLoader = typeof THREE !== 'undefined' ? new THREE.TextureLoader() : null;
let glowSpriteCache: THREE.CanvasTexture | null = null;
let flareSpriteCache: THREE.CanvasTexture | null = null;
let dustSpriteCache: THREE.CanvasTexture | null = null;

function createCanvasTexture(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function setPixel(
  data: Uint8ClampedArray,
  idx: number,
  r: number,
  g: number,
  b: number,
  a = 255,
): void {
  data[idx] = clamp(Math.round(r), 0, 255);
  data[idx + 1] = clamp(Math.round(g), 0, 255);
  data[idx + 2] = clamp(Math.round(b), 0, 255);
  data[idx + 3] = clamp(Math.round(a), 0, 255);
}

/** Generate seamless spherical craters for Moon / Mercury / Mars */
function makeCraters(count: number, seed: number): Array<{ x: number; y: number; z: number; r: number }> {
  const arr: Array<{ x: number; y: number; z: number; r: number }> = [];
  let s = seed >>> 0;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const u = rnd() * Math.PI * 2;
    const v = Math.acos(2 * rnd() - 1);
    arr.push({
      x: Math.sin(v) * Math.cos(u),
      y: Math.cos(v),
      z: Math.sin(v) * Math.sin(u),
      r: 0.04 + Math.pow(rnd(), 2.6) * 0.24,
    });
  }
  return arr;
}

function craterProfile(
  nx: number,
  ny: number,
  nz: number,
  craters: Array<{ x: number; y: number; z: number; r: number }>,
): number {
  let h = 0;
  for (let i = 0; i < craters.length; i++) {
    const c = craters[i];
    const dot = nx * c.x + ny * c.y + nz * c.z;
    const dist = Math.sqrt(Math.max(0, 2 - 2 * dot));
    if (dist < c.r * 1.45) {
      const q = dist / c.r;
      if (q < 0.78) {
        h -= (1 - (q / 0.78) * (q / 0.78)) * 0.55;
      } else if (q < 1.15) {
        const rim = 1 - Math.abs(q - 0.92) / 0.23;
        h += Math.max(0, rim) * 0.28;
      }
    }
  }
  return h;
}

export function getPlanetTextures(kind: PlanetTextureKind, baseHex = '#8899bb', seed = 11): PlanetTextureSet {
  const key = `${kind}_${baseHex}_${seed}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  // Real bundled 2K NASA / Solar System Scope equirectangular maps (loaded directly via TextureLoader
  // so WebGL2 NEVER locks an immutable 512×256 procedural CanvasTexture and discards the 2K image!)
  const realMapUrls: Partial<Record<PlanetTextureKind, string>> = {
    earth: '/textures/earth.jpg',
    mars: '/textures/mars.jpg',
    venus: '/textures/venus.jpg',
    mercury: '/textures/mercury.jpg',
    moon: '/textures/moon.jpg',
    jupiter: '/textures/jupiter.jpg',
    saturn: '/textures/saturn.jpg',
    uranus: '/textures/uranus.jpg',
    neptune: '/textures/neptune.jpg',
    pluto: '/textures/pluto.jpg',
    ceres: '/textures/ceres.jpg',
    io: '/textures/io.jpg',
    europa: '/textures/europa.jpg',
    ganymede: '/textures/ganymede.jpg',
    callisto: '/textures/callisto.jpg',
    titan: '/textures/titan.jpg',
    enceladus: '/textures/enceladus.jpg',
  };

  const atmoDefaults: Partial<Record<PlanetTextureKind, { color: string; intensity: number }>> = {
    earth: { color: '#58a8ff', intensity: 0.92 },
    mars: { color: '#e59268', intensity: 0.34 },
    venus: { color: '#f3d08a', intensity: 0.72 },
    jupiter: { color: '#e6c59c', intensity: 0.28 },
    saturn: { color: '#ebd4a2', intensity: 0.24 },
    uranus: { color: '#7de2ea', intensity: 0.52 },
    neptune: { color: '#3b82f6', intensity: 0.58 },
    titan: { color: '#e59a3a', intensity: 0.78 },
    pluto: { color: '#b8d4ee', intensity: 0.14 },
  };

  const realUrl = realMapUrls[kind];
  if (realUrl && texLoader && typeof document !== 'undefined') {
    const atmo = atmoDefaults[kind] ?? { color: '#000000', intensity: 0.0 };
    let roughTex: THREE.CanvasTexture | undefined;
    let cloudsTex: THREE.CanvasTexture | undefined;
    let nightTex: THREE.Texture | undefined;

    if (kind === 'earth') {
      // Fixed 512x256 canvas updated in-place (WebGL2 immutable-storage safe!)
      const rCanvas = document.createElement('canvas');
      rCanvas.width = 512;
      rCanvas.height = 256;
      const rCtx = rCanvas.getContext('2d')!;
      rCtx.fillStyle = '#c8c8c8';
      rCtx.fillRect(0, 0, 512, 256);
      roughTex = new THREE.CanvasTexture(rCanvas);
      roughTex.colorSpace = THREE.NoColorSpace;
      roughTex.needsUpdate = true;

      // Fixed 1024x512 RGBA cloud canvas updated in-place from real earth_clouds.jpg!
      const cCanvas = document.createElement('canvas');
      cCanvas.width = 1024;
      cCanvas.height = 512;
      cloudsTex = new THREE.CanvasTexture(cCanvas);
      cloudsTex.colorSpace = THREE.SRGBColorSpace;
      cloudsTex.anisotropy = 8;
      cloudsTex.needsUpdate = true;

      const cImg = new Image();
      cImg.crossOrigin = 'anonymous';
      cImg.onload = () => {
        const ctx = cCanvas.getContext('2d')!;
        ctx.drawImage(cImg, 0, 0, 1024, 512);
        const id = ctx.getImageData(0, 0, 1024, 512);
        const d = id.data;
        for (let i = 0; i < d.length; i += 4) {
          const lum = d[i];
          d[i] = 250;
          d[i + 1] = 252;
          d[i + 2] = 255;
          d[i + 3] = lum;
        }
        ctx.putImageData(id, 0, 0);
        cloudsTex!.needsUpdate = true;
      };
      cImg.src = '/textures/earth_clouds.jpg';

      nightTex = texLoader.load('/textures/earth_night.jpg', (nt) => {
        nt.colorSpace = THREE.SRGBColorSpace;
        nt.anisotropy = 8;
        nt.needsUpdate = true;
      });
      nightTex.colorSpace = THREE.SRGBColorSpace;
    }

    const realTex = texLoader.load(realUrl, (loaded) => {
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.anisotropy = 8;
      loaded.wrapS = THREE.RepeatWrapping;
      loaded.needsUpdate = true;

      // Derive pixel-accurate ocean specular roughness mask directly from loaded earth.jpg!
      if (kind === 'earth' && roughTex && loaded.image) {
        const rCanvas = roughTex.image as HTMLCanvasElement;
        const ctx = rCanvas.getContext('2d')!;
        ctx.drawImage(loaded.image as CanvasImageSource, 0, 0, 512, 256);
        const id = ctx.getImageData(0, 0, 512, 256);
        const d = id.data;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], g = d[i + 1], b = d[i + 2];
          const isWater = b > r * 1.18 && b > g * 0.96 && b > 35;
          const rough = isWater ? 46 : 235;
          d[i] = rough; d[i + 1] = rough; d[i + 2] = rough; d[i + 3] = 255;
        }
        ctx.putImageData(id, 0, 0);
        roughTex.needsUpdate = true;
      }
    });
    realTex.colorSpace = THREE.SRGBColorSpace;
    realTex.anisotropy = 8;
    realTex.wrapS = THREE.RepeatWrapping;

    const realSet: PlanetTextureSet = {
      map: realTex,
      roughnessMap: roughTex,
      cloudsMap: cloudsTex,
      nightMap: nightTex,
      atmosphereColor: atmo.color,
      atmosphereIntensity: atmo.intensity,
    };
    textureCache.set(key, realSet);
    return realSet;
  }

  const isHero =
    kind === 'earth' || kind === 'jupiter' || kind === 'saturn' || kind === 'mars';
  const w = isHero ? 512 : 768;
  const h = isHero ? 256 : 384;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = w;
  albedoCanvas.height = h;
  const aCtx = albedoCanvas.getContext('2d')!;
  const aImg = aCtx.createImageData(w, h);
  const aData = aImg.data;

  const needsBump =
    kind === 'earth' || kind === 'mars' || kind === 'mercury' || kind === 'moon' || kind === 'pluto' || kind === 'generic_rocky' || kind === 'exo_lava';
  const bumpCanvas = needsBump ? document.createElement('canvas') : null;
  let bData: Uint8ClampedArray | null = null;
  if (bumpCanvas) {
    bumpCanvas.width = w;
    bumpCanvas.height = h;
    bData = bumpCanvas.getContext('2d')!.createImageData(w, h).data;
  }

  const roughCanvas = kind === 'earth' || kind === 'exo_ocean' ? document.createElement('canvas') : null;
  let rData: Uint8ClampedArray | null = null;
  if (roughCanvas) {
    roughCanvas.width = w;
    roughCanvas.height = h;
    rData = roughCanvas.getContext('2d')!.createImageData(w, h).data;
  }

  const cloudsCanvas = kind === 'earth' ? document.createElement('canvas') : null;
  let cData: Uint8ClampedArray | null = null;
  if (cloudsCanvas) {
    cloudsCanvas.width = w;
    cloudsCanvas.height = h;
    cData = cloudsCanvas.getContext('2d')!.createImageData(w, h).data;
  }

  const nightCanvas = kind === 'earth' ? document.createElement('canvas') : null;
  let nData: Uint8ClampedArray | null = null;
  if (nightCanvas) {
    nightCanvas.width = w;
    nightCanvas.height = h;
    nData = nightCanvas.getContext('2d')!.createImageData(w, h).data;
  }

  const craters =
    kind === 'moon' || kind === 'mercury'
      ? makeCraters(85, seed + 5)
      : kind === 'mars'
        ? makeCraters(40, seed + 17)
        : [];

  const baseColor = new THREE.Color(baseHex);

  for (let py = 0; py < h; py++) {
    const v = (py + 0.5) / h;
    const theta = v * Math.PI; // 0 (north pole) -> PI (south pole)
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const lat = Math.abs(cosT); // 0 equator -> 1 pole

    for (let px = 0; px < w; px++) {
      const u = (px + 0.5) / w;
      const phi = u * Math.PI * 2;
      const nx = sinT * Math.cos(phi);
      const ny = cosT;
      const nz = sinT * Math.sin(phi);
      const idx = (py * w + px) * 4;

      if (kind === 'earth') {
        const warpX = fbm3(nx * 2.1, ny * 2.1, nz * 2.1, seed + 1, 3) * 0.55;
        const warpY = fbm3(nx * 2.1 + 5.2, ny * 2.1 + 1.3, nz * 2.1, seed + 9, 3) * 0.55;
        const elev = fbm3((nx + warpX) * 2.4, (ny + warpY) * 2.4, nz * 2.4, seed + 3, 5);
        const detail = ridged3(nx * 6.5, ny * 6.5, nz * 6.5, seed + 19, 3);
        const moisture = fbm3(nx * 3.1 + 7, ny * 3.1, nz * 3.1 + 4, seed + 41, 4);
        const seaLevel = 0.515;

        const polarIce = smoothstep(0.76, 0.90, lat + (elev - 0.5) * 0.25);

        let r = 0, g = 0, b = 0;
        let rough = 220;
        let bump = 128;
        let city = 0;

        if (polarIce > 0.6) {
          r = lerp(200, 232, polarIce);
          g = lerp(212, 240, polarIce);
          b = lerp(225, 248, polarIce);
          rough = 190;
          bump = 165;
        } else if (elev < seaLevel) {
          // Bathymetric deep navy -> turquoise continental shelf
          const depth = clamp((seaLevel - elev) / 0.28, 0, 1);
          r = lerp(22, 6, smoothstep(0, 0.8, depth));
          g = lerp(92, 24, smoothstep(0, 0.75, depth));
          b = lerp(138, 62, smoothstep(0, 0.85, depth));
          rough = 48; // specular oceans!
          bump = 112;
        } else {
          // Continents: coastal lowland -> lush forest -> arid savanna/desert -> alpine mountains
          const landH = clamp((elev - seaLevel) / 0.35, 0, 1);
          const aridity = clamp(1 - moisture + (0.28 - Math.abs(lat - 0.32)) * 0.9, 0, 1);
          const forestR = lerp(34, 62, moisture);
          const forestG = lerp(74, 98, moisture);
          const forestB = lerp(38, 44, moisture);

          const desertR = 164;
          const desertG = 136;
          const desertB = 94;

          r = lerp(forestR, desertR, smoothstep(0.45, 0.78, aridity));
          g = lerp(forestG, desertG, smoothstep(0.45, 0.78, aridity));
          b = lerp(forestB, desertB, smoothstep(0.45, 0.78, aridity));

          // Mountain ridges
          const mtn = smoothstep(0.42, 0.82, landH * 0.8 + detail * 0.45);
          r = lerp(r, 128, mtn);
          g = lerp(g, 118, mtn);
          b = lerp(b, 108, mtn);
          // Snow peaks
          const snow = smoothstep(0.75, 0.95, landH * 0.9 + detail * 0.35);
          r = lerp(r, 232, snow);
          g = lerp(g, 236, snow);
          b = lerp(b, 242, snow);

          rough = 215;
          bump = 135 + Math.round((landH * 0.7 + detail * 0.3) * 115);

          // Night-side city lights cluster near low-elevation coasts & mid-latitudes
          if (landH < 0.35 && lat < 0.72) {
            const cNoise = fbm3(nx * 14, ny * 14, nz * 14, seed + 88, 3);
            city = smoothstep(0.61, 0.78, cNoise) * (1 - aridity * 0.55);
          }
        }

        setPixel(aData, idx, r, g, b);
        if (bData) setPixel(bData, idx, bump, bump, bump);
        if (rData) setPixel(rData, idx, rough, rough, rough);

        if (cData) {
          const sw = fbm3(nx * 2.5, ny * 4.5, nz * 2.5, seed + 123, 3) * 0.85;
          const cl = fbm3((nx + sw * 0.4) * 3.8, ny * 5.2, (nz - sw * 0.4) * 3.8, seed + 151, 5);
          const alpha = smoothstep(0.49, 0.78, cl) * 235;
          setPixel(cData, idx, 242, 246, 252, alpha);
        }

        if (nData) {
          setPixel(nData, idx, city * 255, city * 204, city * 120);
        }
      } else if (kind === 'jupiter') {
        // Turbulent zonal belts & zones + Great Red Spot
        const turb = fbm3(nx * 3.5, ny * 9.0, nz * 3.5, seed + 11, 4);
        const fine = fbm3(nx * 8.0 + turb * 1.4, ny * 18.0, nz * 8.0 - turb * 1.4, seed + 29, 4);
        const bandCoord = ny * 15.5 + (turb - 0.5) * 2.4 + Math.sin(phi * 2 + ny * 6) * 0.25;
        const zone = Math.sin(bandCoord * Math.PI * 0.5) * 0.5 + 0.5;
        const subBand = Math.cos(bandCoord * 1.7 + fine * 2.8) * 0.5 + 0.5;

        // Palette: cream zones, ochre/sienna belts, slate-brown polar hoods
        let r = lerp(136, 224, zone);
        let g = lerp(84, 200, zone);
        let b = lerp(56, 168, zone);

        r = lerp(r, 178, subBand * 0.35);
        g = lerp(g, 118, subBand * 0.35);
        b = lerp(b, 80, subBand * 0.35);

        // Polar darkening (cool slate-umber)
        const polar = smoothstep(0.68, 0.96, lat);
        r = lerp(r, 108, polar * 0.65);
        g = lerp(g, 96, polar * 0.6);
        b = lerp(b, 88, polar * 0.5);

        // Great Red Spot at ~22°S (ny ~ -0.37)
        const dLat = (ny + 0.36) / 0.105;
        const dLon = ((u - 0.34 + 1.5) % 1 - 0.5) / 0.068;
        const grsDist = Math.sqrt(dLat * dLat + dLon * dLon);
        if (grsDist < 1.35) {
          const swirl = smoothstep(1.3, 0.15, grsDist + (fine - 0.5) * 0.35);
          r = lerp(r, 198, swirl * 0.9);
          g = lerp(g, 78, swirl * 0.85);
          b = lerp(b, 52, swirl * 0.85);
        }

        setPixel(aData, idx, r, g, b);
      } else if (kind === 'saturn') {
        const turb = fbm3(nx * 2.4, ny * 11.0, nz * 2.4, seed + 51, 3);
        const band = Math.sin(ny * 20 + (turb - 0.5) * 1.4) * 0.5 + 0.5;
        const band2 = Math.cos(ny * 36 + turb * 2.0) * 0.5 + 0.5;
        let r = lerp(176, 224, band * 0.7 + band2 * 0.3);
        let g = lerp(154, 202, band * 0.7 + band2 * 0.3);
        let b = lerp(112, 152, band * 0.7 + band2 * 0.3);
        const polar = smoothstep(0.72, 0.98, lat);
        r = lerp(r, 122, polar * 0.55);
        g = lerp(g, 134, polar * 0.5);
        b = lerp(b, 128, polar * 0.45);
        setPixel(aData, idx, r, g, b);
      } else if (kind === 'mars') {
        const macro = fbm3(nx * 2.6, ny * 2.6, nz * 2.6, seed + 7, 5);
        const ridge = ridged3(nx * 5.2, ny * 5.2, nz * 5.2, seed + 23, 4);
        const cr = craterProfile(nx, ny, nz, craters);

        // Valles Marineris equatorial scar
        const canyonLon = Math.abs((u - 0.48 + 1.5) % 1 - 0.5);
        const canyonMask = smoothstep(0.11, 0.02, canyonLon) * smoothstep(0.1, 0.015, Math.abs(ny + 0.14));

        // Ochre dusty highlands vs dark basaltic maria
        const basalt = smoothstep(0.45, 0.68, macro);
        let r = lerp(196, 108, basalt * 0.68);
        let g = lerp(104, 52, basalt * 0.72);
        let b = lerp(64, 38, basalt * 0.72);

        r = lerp(r, 76, canyonMask * 0.7);
        g = lerp(g, 38, canyonMask * 0.7);
        b = lerp(b, 28, canyonMask * 0.7);

        // Subtle brightness modulation from ridged terrain & craters
        const mod = 1 + (ridge - 0.5) * 0.22 + cr * 0.32;
        r *= mod;
        g *= mod;
        b *= mod;

        // Polar CO2/water ice caps
        const cap = smoothstep(0.87, 0.94, lat + (macro - 0.5) * 0.12);
        r = lerp(r, 232, cap);
        g = lerp(g, 226, cap);
        b = lerp(b, 222, cap);

        const bump = 128 + (macro - 0.5) * 90 + (ridge - 0.5) * 55 + cr * 100 - canyonMask * 75;
        setPixel(aData, idx, r, g, b);
        if (bData) setPixel(bData, idx, bump, bump, bump);
      } else if (kind === 'venus') {
        const w1 = fbm3(nx * 2.2, ny * 5.0, nz * 2.2, seed + 13, 4);
        const chev = fbm3(nx * 4.5 + ny * ny * 3.0 + w1, ny * 7.5, nz * 4.5 - w1, seed + 27, 5);
        const r = lerp(188, 232, chev);
        const g = lerp(142, 198, chev);
        const b = lerp(82, 128, chev);
        setPixel(aData, idx, r, g, b);
      } else if (kind === 'uranus' || kind === 'neptune') {
        const isNep = kind === 'neptune';
        const turb = fbm3(nx * 2.5, ny * 10, nz * 2.5, seed + 33, 4);
        const band = Math.sin(ny * (isNep ? 14 : 9) + turb * 1.6) * 0.5 + 0.5;
        let r = isNep ? lerp(32, 68, band) : lerp(128, 172, band);
        let g = isNep ? lerp(68, 134, band) : lerp(198, 224, band);
        let b = isNep ? lerp(164, 232, band) : lerp(212, 232, band);
        if (isNep) {
          const streak = smoothstep(0.66, 0.85, fbm3(nx * 6, ny * 18, nz * 6, seed + 91, 3));
          r = lerp(r, 210, streak * 0.65);
          g = lerp(g, 230, streak * 0.65);
          b = lerp(b, 250, streak * 0.65);
        }
        setPixel(aData, idx, r, g, b);
      } else if (kind === 'moon' || kind === 'mercury') {
        const baseN = fbm3(nx * 3.2, ny * 3.2, nz * 3.2, seed + 15, 5);
        const maria = smoothstep(0.46, 0.66, fbm3(nx * 1.7 + 3, ny * 1.7, nz * 1.7, seed + 22, 4));
        const cr = craterProfile(nx, ny, nz, craters);
        const shade = (kind === 'mercury' ? 128 : 158) * (0.76 + baseN * 0.42 + cr * 0.35);
        const mFactor = kind === 'moon' ? 0.56 : 0.72;
        const lum = lerp(shade, shade * mFactor, maria * 0.75);
        const tint = kind === 'mercury' ? 1.05 : 1.0;
        setPixel(aData, idx, lum * tint, lum * 0.99, lum * (kind === 'mercury' ? 0.94 : 0.99));
        if (bData) {
          const bv = 128 + (baseN - 0.5) * 65 + cr * 130;
          setPixel(bData, idx, bv, bv, bv);
        }
      } else if (kind === 'pluto') {
        const n = fbm3(nx * 3.0, ny * 3.0, nz * 3.0, seed + 44, 4);
        const heart = smoothstep(0.28, 0.08, Math.hypot((u - 0.38) * 1.5, ny + 0.05));
        let r = lerp(128, 210, n);
        let g = lerp(96, 185, n);
        let b = lerp(82, 168, n);
        r = lerp(r, 232, heart);
        g = lerp(g, 224, heart);
        b = lerp(b, 212, heart);
        setPixel(aData, idx, r, g, b);
        if (bData) setPixel(bData, idx, n * 220, n * 220, n * 220);
      } else if (kind === 'io') {
        // Volcanic sulfur-yellow & dark basaltic lava calderas
        const n = fbm3(nx * 3.8, ny * 3.8, nz * 3.8, seed + 12, 4);
        const vent = smoothstep(0.72, 0.9, ridged3(nx * 6.5, ny * 6.5, nz * 6.5, seed + 28, 3));
        const r = lerp(lerp(182, 238, n), 245, vent);
        const g = lerp(lerp(154, 212, n), 92, vent);
        const b = lerp(lerp(56, 86, n), 24, vent);
        setPixel(aData, idx, r, g, b);
      } else if (kind === 'europa' || kind === 'enceladus') {
        // Cracked icy shell with reddish/cyan lineae fractures
        const base = fbm3(nx * 3.0, ny * 3.0, nz * 3.0, seed + 33, 4);
        const crack = smoothstep(0.76, 0.96, ridged3(nx * 8.5, ny * 8.5, nz * 8.5, seed + 59, 4));
        const r = lerp(kind === 'europa' ? 204 : 220, kind === 'europa' ? 148 : 132, crack * 0.72) * (0.9 + base * 0.14);
        const g = lerp(kind === 'europa' ? 206 : 232, kind === 'europa' ? 96 : 196, crack * 0.68) * (0.9 + base * 0.14);
        const b = lerp(kind === 'europa' ? 212 : 246, kind === 'europa' ? 74 : 238, crack * 0.62) * (0.9 + base * 0.14);
        setPixel(aData, idx, r, g, b);
      } else if (kind === 'ganymede' || kind === 'callisto') {
        const n = fbm3(nx * 3.4, ny * 3.4, nz * 3.4, seed + 41, 5);
        const groove = ridged3(nx * 6.0, ny * 6.0, nz * 6.0, seed + 67, 3);
        const mult = kind === 'callisto' ? 0.56 : 0.85;
        setPixel(aData, idx, (118 + n * 70 + groove * 28) * mult, (110 + n * 62 + groove * 24) * mult, (98 + n * 52 + groove * 22) * mult);
      } else if (kind === 'titan') {
        const haze = fbm3(nx * 2.4, ny * 6.0, nz * 2.4, seed + 73, 4);
        setPixel(aData, idx, lerp(178, 224, haze), lerp(118, 168, haze), lerp(44, 82, haze));
      } else if (kind === 'rogue') {
        const n = ridged3(nx * 4.2, ny * 4.2, nz * 4.2, seed + 81, 4);
        const glow = smoothstep(0.7, 0.95, n);
        setPixel(aData, idx, lerp(18, 185, glow), lerp(14, 48, glow), lerp(22, 34, glow));
      } else if (kind === 'brown_dwarf') {
        const turb = fbm3(nx * 3.5, ny * 12.0, nz * 3.5, seed + 87, 4);
        const band = Math.sin(ny * 17 + turb * 2.5) * 0.5 + 0.5;
        setPixel(aData, idx, lerp(58, 152, band), lerp(24, 62, band), lerp(36, 58, band));
      } else if (kind === 'exo_lava') {
        const n = ridged3(nx * 4.5, ny * 4.5, nz * 4.5, seed + 77, 4);
        const lava = smoothstep(0.68, 0.92, n);
        const r = lerp(42, 255, lava);
        const g = lerp(32, 130, lava);
        const b = lerp(30, 32, lava);
        setPixel(aData, idx, r, g, b);
        if (bData) setPixel(bData, idx, n * 220, n * 220, n * 220);
      } else if (kind === 'exo_ocean') {
        const n = fbm3(nx * 2.8, ny * 2.8, nz * 2.8, seed + 61, 5);
        const ice = smoothstep(0.75, 0.92, lat);
        let r = lerp(10, 44, n);
        let g = lerp(38, 128, n);
        let b = lerp(88, 182, n);
        if (n > 0.64) {
          r = lerp(r, 56, 0.6);
          g = lerp(g, 110, 0.6);
          b = lerp(b, 64, 0.6);
        }
        r = lerp(r, 226, ice);
        g = lerp(g, 236, ice);
        b = lerp(b, 245, ice);
        setPixel(aData, idx, r, g, b);
        if (rData) setPixel(rData, idx, n > 0.64 ? 210 : 52, n > 0.64 ? 210 : 52, n > 0.64 ? 210 : 52);
      } else if (kind === 'exo_ice') {
        const n = fbm3(nx * 3.5, ny * 3.5, nz * 3.5, seed + 37, 4);
        const ridge = ridged3(nx * 7.0, ny * 7.0, nz * 7.0, seed + 99, 3);
        setPixel(aData, idx, lerp(150, 226, n * 0.6 + ridge * 0.4), lerp(180, 240, n * 0.6 + ridge * 0.4), lerp(206, 252, n * 0.6 + ridge * 0.4));
      } else if (kind === 'generic_gas') {
        const turb = fbm3(nx * 3.0, ny * 11.0, nz * 3.0, seed + 12, 4);
        const band = Math.sin(ny * 18 + turb * 2.1) * 0.5 + 0.5;
        setPixel(
          aData,
          idx,
          baseColor.r * 255 * (0.68 + 0.52 * band),
          baseColor.g * 255 * (0.68 + 0.52 * band),
          baseColor.b * 255 * (0.68 + 0.52 * band),
        );
      } else {
        const n = fbm3(nx * 3.4, ny * 3.4, nz * 3.4, seed + 17, 5);
        const r = ridged3(nx * 6.0, ny * 6.0, nz * 6.0, seed + 25, 3);
        const shade = 0.58 + n * 0.5 + r * 0.22;
        setPixel(aData, idx, baseColor.r * 255 * shade, baseColor.g * 255 * shade, baseColor.b * 255 * shade);
        if (bData) setPixel(bData, idx, n * 240, n * 240, n * 240);
      }
    }
  }

  aCtx.putImageData(aImg, 0, 0);
  const result: PlanetTextureSet = {
    map: createCanvasTexture(albedoCanvas, true),
    atmosphereColor:
      kind === 'earth' ? '#4fa8ff'
      : kind === 'mars' ? '#d97745'
      : kind === 'venus' ? '#e7c17a'
      : kind === 'jupiter' ? '#d8b083'
      : kind === 'saturn' ? '#e2cfa0'
      : kind === 'uranus' ? '#7ce8f5'
      : kind === 'neptune' ? '#3f7cff'
      : kind === 'titan' ? '#e59a3a'
      : kind === 'rogue' ? '#7c2d12'
      : kind === 'brown_dwarf' ? '#9f3b4a'
      : kind === 'exo_ocean' ? '#38bdf8'
      : kind === 'exo_lava' ? '#ff6a2b'
      : '#8aa4d6',
    atmosphereIntensity:
      kind === 'earth' ? 0.95
      : kind === 'titan' ? 0.88
      : kind === 'venus' ? 0.72
      : kind === 'neptune' || kind === 'uranus' ? 0.55
      : kind === 'mars' ? 0.36
      : kind === 'jupiter' || kind === 'saturn' ? 0.32
      : kind === 'io' ? 0.16
      : kind === 'moon' || kind === 'mercury' || kind === 'pluto' || kind === 'europa' || kind === 'ganymede' || kind === 'callisto' || kind === 'enceladus' ? 0.0
      : 0.25,
  };

  if (bumpCanvas && bData) {
    const bCtx = bumpCanvas.getContext('2d')!;
    const bi = bCtx.createImageData(w, h);
    bi.data.set(bData);
    bCtx.putImageData(bi, 0, 0);
    result.bumpMap = createCanvasTexture(bumpCanvas, false);
  }
  if (roughCanvas && rData) {
    const rCtx = roughCanvas.getContext('2d')!;
    const ri = rCtx.createImageData(w, h);
    ri.data.set(rData);
    rCtx.putImageData(ri, 0, 0);
    result.roughnessMap = createCanvasTexture(roughCanvas, false);
  }
  if (cloudsCanvas && cData) {
    const cCtx = cloudsCanvas.getContext('2d')!;
    const ci = cCtx.createImageData(w, h);
    ci.data.set(cData);
    cCtx.putImageData(ci, 0, 0);
    result.cloudsMap = createCanvasTexture(cloudsCanvas, true);
  }
  if (nightCanvas && nData) {
    const nCtx = nightCanvas.getContext('2d')!;
    const ni = nCtx.createImageData(w, h);
    ni.data.set(nData);
    nCtx.putImageData(ni, 0, 0);
    result.nightMap = createCanvasTexture(nightCanvas, true);
  }

  textureCache.set(key, result);
  return result;
}

/** Realistic radial planetary ring texture (Saturn Cassini + Encke gaps, delicate ice ringlets) */
export function getPlanetaryRingTexture(variant: 'saturn' | 'uranus' | 'violet'): THREE.Texture {
  const cached = ringCache.get(variant);
  if (cached) return cached;

  // Load real high-res Cassini Saturn ring PNG directly (avoids WebGL2 immutable CanvasTexture resize failure!)
  if (variant === 'saturn' && texLoader && typeof document !== 'undefined') {
    const realRing = texLoader.load('/textures/saturn_ring.png', (rt) => {
      rt.colorSpace = THREE.SRGBColorSpace;
      rt.anisotropy = 8;
      rt.needsUpdate = true;
    });
    realRing.colorSpace = THREE.SRGBColorSpace;
    ringCache.set(variant, realRing);
    return realRing;
  }

  const w = 1024;
  const h = 1;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const d = img.data;

  for (let i = 0; i < w; i++) {
    const t = i / (w - 1); // 0 inner edge -> 1 outer edge
    let r = 210, g = 192, b = 158, a = 0;

    if (variant === 'saturn') {
      // C ring (faint dusky inner), B ring (bright dense mid), Cassini division (~0.62-0.69), A ring (with Encke gap ~0.91)
      const ripple = 0.85 + 0.15 * Math.sin(t * 210) * Math.cos(t * 87);
      const micro = 0.9 + 0.1 * Math.sin(t * 620);
      if (t < 0.04) {
        a = 0;
      } else if (t < 0.22) {
        // C ring
        a = smoothstep(0.04, 0.1, t) * 0.28 * ripple;
        r = 156; g = 142; b = 122;
      } else if (t < 0.61) {
        // B ring (bright creamy gold)
        const density = 0.72 + 0.24 * Math.sin((t - 0.22) * 18);
        a = density * ripple * micro * 0.94;
        r = lerp(196, 232, micro);
        g = lerp(176, 214, micro);
        b = lerp(138, 174, micro);
      } else if (t < 0.675) {
        // Cassini Division (sharp dark gap!)
        a = 0.04 * (0.5 + 0.5 * Math.sin(t * 400));
        r = 110; g = 100; b = 88;
      } else if (t < 0.97) {
        // A ring with Encke gap
        const encke = t > 0.89 && t < 0.905 ? 0.05 : 1.0;
        const fadeOut = 1 - smoothstep(0.92, 0.97, t);
        a = 0.68 * ripple * micro * encke * fadeOut;
        r = 204; g = 188; b = 160;
      }
    } else if (variant === 'uranus') {
      // Authentic Voyager 2 / JWST razor-thin dark dusty charcoal-blue ring threads!
      const thinBand = Math.pow(Math.sin(t * 72) * 0.5 + 0.5, 10);
      a = thinBand * 0.22 * smoothstep(0.05, 0.14, t) * (1 - smoothstep(0.88, 1, t));
      r = 96; g = 108; b = 122;
    } else {
      const band = 0.5 + 0.5 * Math.sin(t * 95);
      a = (0.35 + 0.45 * band) * smoothstep(0, 0.08, t) * (1 - smoothstep(0.85, 1, t));
      r = 196; g = 178; b = 236;
    }

    setPixel(d, i * 4, r, g, b, a * 255);
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  ringCache.set(variant, tex);
  return tex;
}

/** Soft HDR Airy disk + smooth inverse-square halo for star sprites */
export function getStarGlowTexture(): THREE.CanvasTexture {
  if (glowSpriteCache) return glowSpriteCache;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.08, 'rgba(255, 248, 232, 0.92)');
  grad.addColorStop(0.22, 'rgba(255, 224, 178, 0.38)');
  grad.addColorStop(0.48, 'rgba(255, 195, 130, 0.09)');
  grad.addColorStop(0.75, 'rgba(255, 180, 110, 0.02)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  glowSpriteCache = new THREE.CanvasTexture(canvas);
  glowSpriteCache.colorSpace = THREE.SRGBColorSpace;
  return glowSpriteCache;
}

/** Subtle optical anamorphic / 6-point diffraction flare for blinding stars */
export function getStarFlareTexture(): THREE.CanvasTexture {
  if (flareSpriteCache) return flareSpriteCache;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  // Soft horizontal anamorphic streak
  ctx.save();
  ctx.translate(c, c);
  const drawSpike = (angleRad: number, length: number, width: number, alpha: number) => {
    ctx.save();
    ctx.rotate(angleRad);
    ctx.scale(1, width / length);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, length);
    g.addColorStop(0, `rgba(255,255,255,${alpha})`);
    g.addColorStop(0.18, `rgba(255,244,225,${alpha * 0.55})`);
    g.addColorStop(1, 'rgba(255,220,180,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, length, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  drawSpike(0, 240, 10, 0.72);
  drawSpike(Math.PI / 2, 160, 7, 0.42);
  drawSpike(Math.PI / 6, 130, 4, 0.25);
  drawSpike(-Math.PI / 6, 130, 4, 0.25);
  ctx.restore();

  flareSpriteCache = new THREE.CanvasTexture(canvas);
  flareSpriteCache.colorSpace = THREE.SRGBColorSpace;
  return flareSpriteCache;
}

/** Rich multi-octave wispy fBM gas cloud texture for Hubble/JWST volumetric nebulae & galaxy dust lanes */
export function getNebulaPuffTexture(): THREE.CanvasTexture {
  if (dustSpriteCache) return dustSpriteCache;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const half = size * 0.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.hypot(dx, dy);
      if (r >= 1.0) continue;

      // Domain-warped wispy filaments using our existing 3D noise helpers
      const wx = fbm3(dx * 2.2 + 1.3, dy * 2.2 - 0.7, 0.4, 71, 4);
      const wy = fbm3(dx * 2.2 - 0.9, dy * 2.2 + 1.8, 1.2, 83, 4);
      const wisp = fbm3(dx * 3.1 + wx * 1.35, dy * 3.1 + wy * 1.35, 0.8, 97, 5);
      const ridge = ridged3(dx * 2.6 + wx * 0.8, dy * 2.6 + wy * 0.8, 1.5, 113, 3);

      const radial = Math.pow(Math.max(0, 1 - r), 2.15);
      const alpha = clamp((0.28 + 0.58 * wisp + 0.34 * ridge) * radial * 0.86, 0, 1);
      const lum = clamp(205 + Math.round(50 * ridge), 180, 255);
      const idx = (y * size + x) * 4;
      d[idx] = lum;
      d[idx + 1] = lum;
      d[idx + 2] = lum;
      d[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  dustSpriteCache = new THREE.CanvasTexture(canvas);
  dustSpriteCache.colorSpace = THREE.SRGBColorSpace;
  dustSpriteCache.needsUpdate = true;
  return dustSpriteCache;
}
