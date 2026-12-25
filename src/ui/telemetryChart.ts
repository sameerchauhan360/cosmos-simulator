import { computeGalacticRotationCurve } from '../engine/telemetry.ts';
import type { SimulationWorld } from '../engine/SimulationWorld.ts';

/**
 * Render either the Galactic Rotation Curve v(r) (observed vs Keplerian) in kpc mode,
 * or the Numerical Energy Conservation log10(|ΔE / E0|) history in orbital modes.
 */
export function renderTelemetryChart(
  canvas: HTMLCanvasElement,
  titleEl: HTMLElement,
  world: SimulationWorld,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle background grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const y = (h / 4) * i;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  if (world.config.units === 'kpc_myr_msun') {
    titleEl.textContent = 'Rotation Curve v(r) vs Keplerian';
    const { radii, measuredKms, keplerKms } = computeGalacticRotationCurve(world.bodies, world.config);
    if (radii.length === 0) return;

    const maxV = Math.max(320, ...measuredKms, ...keplerKms.slice(1));
    const padL = 6;
    const padB = 14;
    const plotW = w - padL * 2;
    const plotH = h - padB - 8;

    // Keplerian theoretical dropoff dashed line
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.75)';
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    radii.forEach((_, idx) => {
      const x = padL + (idx / Math.max(1, radii.length - 1)) * plotW;
      const v = Math.min(maxV, keplerKms[idx]);
      const y = 6 + plotH * (1 - v / maxV);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Measured galactic rotation curve
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    radii.forEach((_, idx) => {
      if (measuredKms[idx] <= 0) return;
      const x = padL + (idx / Math.max(1, radii.length - 1)) * plotW;
      const y = 6 + plotH * (1 - Math.min(maxV, measuredKms[idx]) / maxV);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px monospace';
    ctx.fillText('— Flat (DM)', 6, h - 3);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('-- Keplerian', 90, h - 3);
    return;
  }

  titleEl.textContent = 'Energy Drift log₁₀(|ΔE/E₀|)';
  const hist = world.telemetry.energyHistory;
  if (hist.length < 2) return;

  // Map log10(drift) from [-12, 0]
  const minLog = -12;
  const maxLog = 0;
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 1.8;
  ctx.beginPath();

  for (let i = 0; i < hist.length; i++) {
    const x = (i / Math.max(1, hist.length - 1)) * (w - 8) + 4;
    const logVal = Math.max(minLog, Math.min(maxLog, Math.log10(Math.max(hist[i], 1e-13))));
    const norm = (logVal - minLog) / (maxLog - minLog);
    const y = h - 14 - norm * (h - 22);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const cur = hist[hist.length - 1];
  ctx.fillStyle = '#94a3b8';
  ctx.font = '10px monospace';
  ctx.fillText(`Current: ${cur.toExponential(2)}`, 6, h - 3);
}
