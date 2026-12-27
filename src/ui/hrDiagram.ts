import type { CosmosEngine } from '../universe/CosmosEngine.ts';

/**
 * Live Hertzsprung–Russell (H–R) Diagram canvas renderer:
 *   X-axis: log10(T_eff / K) reversed (hot O-type left -> cool M-type right)
 *   Y-axis: log10(L / L_sun)
 */
export function renderHRDiagram(
  canvas: HTMLCanvasElement,
  cosmos: CosmosEngine,
  selectedBodyId?: string,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle dark panel backdrop
  ctx.fillStyle = 'rgba(10, 14, 24, 0.72)';
  ctx.fillRect(0, 0, w, h);

  const padL = 26, padR = 8, padT = 8, padB = 18;
  const pw = w - padL - padR;
  const ph = h - padT - padB;

  const logTMin = Math.log10(2200);
  const logTMax = Math.log10(45000);
  const logLMin = -5;
  const logLMax = 6;

  const mapX = (tK: number) => {
    const lt = Math.log10(Math.max(2200, Math.min(45000, tK)));
    return padL + ((logTMax - lt) / (logTMax - logTMin)) * pw;
  };
  const mapY = (lSun: number) => {
    const ll = Math.log10(Math.max(1e-5, Math.min(1e6, lSun)));
    return padT + ((logLMax - ll) / (logLMax - logLMin)) * ph;
  };

  // Faint grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  for (const lVal of [-4, -2, 0, 2, 4]) {
    const y = mapY(Math.pow(10, lVal));
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
  }

  // Approximate Main Sequence diagonal guide band
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.18)';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(mapX(32000), mapY(1e5));
  ctx.lineTo(mapX(5800), mapY(1.0));
  ctx.lineTo(mapX(2600), mapY(5e-4));
  ctx.stroke();

  // Plot every star in the unified universe
  for (const region of cosmos.regions) {
    for (const b of region.world.bodies) {
      if (!b.alive) continue;
      if (b.kind !== 'star' && b.kind !== 'red_giant' && b.kind !== 'white_dwarf') continue;
      const tK = b.temperatureK ?? 5772;
      const lSun = b.luminosityLsun ?? 1;
      const x = mapX(tK);
      const y = mapY(lSun);
      const isSel = b.id === selectedBodyId;

      ctx.beginPath();
      ctx.arc(x, y, isSel ? 4.4 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = b.color || '#fde68a';
      ctx.fill();
      if (isSel) {
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }

  // Crisp axes labels
  ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
  ctx.font = '9px system-ui, sans-serif';
  ctx.fillText('O  B   A   F   G   K   M', padL + 4, h - 5);
  ctx.fillText('10⁵', 3, mapY(1e5) + 3);
  ctx.fillText('1', 12, mapY(1) + 3);
  ctx.fillText('10⁻⁴', 2, mapY(1e-4) + 3);
}
