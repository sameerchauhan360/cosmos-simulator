import * as THREE from 'three';

/**
 * Fixed-size 512x256 NOAA SWPC OVATION Live Aurora Oval texture (WebGL2 immutable-storage safe!).
 * Draws a physically realistic geomagnetic oval (~67°N/S) immediately as an offline fallback,
 * then smoothly updates in-place with live NOAA probability data from:
 *   https://services.swpc.noaa.gov/json/ovation_aurora_latest.json
 */
export function createLiveAuroraTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  const drawFallbackOval = (): void => {
    ctx.clearRect(0, 0, W, H);
    const img = ctx.createImageData(W, H);
    const d = img.data;
    for (let y = 0; y < H; y++) {
      const lat = 90 - (y / (H - 1)) * 180; // +90 at top, -90 at bottom
      const absLat = Math.abs(lat);
      const band = Math.exp(-Math.pow((absLat - 67.5) / 5.2, 2));
      if (band < 0.02) continue;
      for (let x = 0; x < W; x++) {
        const lon = (x / W) * Math.PI * 2;
        const curtain = 0.55 + 0.45 * Math.sin(lon * 5.0 + lat * 0.4) * Math.cos(lon * 3.0);
        const p = Math.min(1, band * curtain * 0.72);
        const idx = (y * W + x) * 4;
        // Classic 557.7 nm oxygen green core with faint violet upper-edge tint
        d[idx] = Math.round(60 + (absLat > 69 ? 95 : 0) * p);
        d[idx + 1] = Math.round(255 * Math.min(1, p * 1.15));
        d[idx + 2] = Math.round(130 + (absLat > 69 ? 115 : 0) * p);
        d[idx + 3] = Math.round(p * 175);
      }
    }
    ctx.putImageData(img, 0, 0);
  };

  drawFallbackOval();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;

  // Non-blocking browser-side fetch of live NOAA OVATION aurora forecast (CORS-enabled)
  if (typeof fetch === 'function' && typeof window !== 'undefined') {
    fetch('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json', { mode: 'cors' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { coordinates?: Array<[number, number, number]> } | null) => {
        const coords = data?.coordinates;
        if (!Array.isArray(coords) || coords.length < 100) return;
        const img = ctx.createImageData(W, H);
        const d = img.data;
        for (let i = 0; i < coords.length; i++) {
          const [lonDeg, latDeg, prob] = coords[i];
          if (prob < 8) continue;
          const x = Math.min(W - 1, Math.max(0, Math.round(((lonDeg % 360) / 360) * (W - 1))));
          const y = Math.min(H - 1, Math.max(0, Math.round(((90 - latDeg) / 180) * (H - 1))));
          const p = Math.min(1, prob / 65);
          const idx = (y * W + x) * 4;
          const highAlt = prob > 38 ? 1 : 0;
          d[idx] = Math.min(255, Math.round(45 + highAlt * 120 * p));
          d[idx + 1] = Math.min(255, Math.round(255 * p));
          d[idx + 2] = Math.min(255, Math.round(135 + highAlt * 105 * p));
          d[idx + 3] = Math.min(220, Math.round(p * 200));
        }
        // Softly fill gaps between 1° grid cells via blurred redraw onto fixed 512x256 canvas
        const tmp = document.createElement('canvas');
        tmp.width = W;
        tmp.height = H;
        tmp.getContext('2d')!.putImageData(img, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.filter = 'blur(2.5px)';
        ctx.drawImage(tmp, 0, 0);
        ctx.filter = 'none';
        tex.needsUpdate = true;
      })
      .catch(() => {
        // Keep clean offline geomagnetic oval fallback
      });
  }

  return tex;
}
