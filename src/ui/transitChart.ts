import type { StarSystemRegion } from '../universe/CosmosEngine.ts';

const fluxHistory = new Map<string, number[]>();
const MAX_SAMPLES = 90;

/**
 * Computes normalized circle-circle disk overlap fraction when a planet passes in front
 * of its host star relative to an edge-on observer along the +Z axis (transit plane).
 * Uses exact radius ratio k = R_p / R_* (clamped slightly for visual readability of tiny worlds).
 */
function circleOverlapArea(rStar: number, rPlanet: number, d: number): number {
  if (d >= rStar + rPlanet) return 0;
  if (d <= Math.abs(rStar - rPlanet)) {
    const rMin = Math.min(rStar, rPlanet);
    return Math.PI * rMin * rMin;
  }
  const r2 = rStar * rStar;
  const p2 = rPlanet * rPlanet;
  const d2 = d * d;
  const alpha = Math.acos(Math.max(-1, Math.min(1, (d2 + r2 - p2) / (2 * d * rStar))));
  const beta = Math.acos(Math.max(-1, Math.min(1, (d2 + p2 - r2) / (2 * d * rPlanet))));
  const root = Math.max(0, (-d + rStar + rPlanet) * (d + rStar - rPlanet) * (d - rStar + rPlanet) * (d + rStar + rPlanet));
  return r2 * alpha + p2 * beta - 0.5 * Math.sqrt(root);
}

export function renderTransitChart(canvas: HTMLCanvasElement, region: StarSystemRegion): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const W = canvas.width;
  const H = canvas.height;
  ctx.fillStyle = '#070b14';
  ctx.fillRect(0, 0, W, H);

  const star = region.world.bodies.find((b) => b.alive && (b.kind === 'star' || b.kind === 'red_giant' || b.kind === 'white_dwarf'));
  if (!star) {
    ctx.fillStyle = '#64748b';
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillText('No host star in region', 10, H / 2);
    return;
  }

  const rStar = Math.max(star.visualRadius, 0.25);
  let totalBlocked = 0;
  let transitingName = '';

  for (const b of region.world.bodies) {
    if (!b.alive || b.id === star.id || b.isTestParticle) continue;
    if (b.kind !== 'planet' && b.kind !== 'gas_giant') continue;
    // Observer looking along -Z sees transit when planet is in front of star (b.z > star.z)
    if (b.z <= star.z) continue;
    const dx = b.x - star.x;
    const dy = b.y - star.y;
    const d = Math.hypot(dx, dy);
    const rPlanet = Math.max(b.visualRadius * 0.45, rStar * 0.06);
    const area = circleOverlapArea(rStar, rPlanet, d);
    if (area > 0) {
      totalBlocked += area / (Math.PI * rStar * rStar);
      if (!transitingName) transitingName = b.name.split(' ')[0];
    }
  }

  const flux = Math.max(0.82, 1.0 - Math.min(0.18, totalBlocked));
  let hist = fluxHistory.get(region.id);
  if (!hist) {
    hist = new Array(MAX_SAMPLES).fill(1.0);
    fluxHistory.set(region.id, hist);
  }
  hist.push(flux);
  if (hist.length > MAX_SAMPLES) hist.shift();

  // Baseline grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(8, 16);
  ctx.lineTo(W - 8, 16);
  ctx.moveTo(8, H - 14);
  ctx.lineTo(W - 8, H - 14);
  ctx.stroke();

  // Light curve plot (auto-scaled nicely between 0.90 and 1.005 or min(hist))
  const minFlux = Math.min(0.95, ...hist) - 0.008;
  const maxFlux = 1.008;
  ctx.strokeStyle = transitingName ? '#38bdf8' : '#94a3b8';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let i = 0; i < hist.length; i++) {
    const x = 8 + (i / (MAX_SAMPLES - 1)) * (W - 16);
    const t = (hist[i] - minFlux) / Math.max(1e-4, maxFlux - minFlux);
    const y = (H - 14) - Math.max(0, Math.min(1, t)) * (H - 30);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Header text
  ctx.fillStyle = transitingName ? '#7dd3fc' : '#cbd5e1';
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillText(
    transitingName ? `TRANSIT: ${transitingName}  F=${flux.toFixed(4)}` : `${region.name}  F=${flux.toFixed(4)}`,
    8,
    11,
  );
  ctx.fillStyle = '#64748b';
  ctx.font = '9px ui-monospace, monospace';
  ctx.fillText('Normalized flux (edge-on +Z)', 8, H - 3);
}
