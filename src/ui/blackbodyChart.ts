/**
 * Planck Blackbody Spectral Radiance Curve B_λ(T) across 100–2000 nm
 * overlaid with the visible-light rainbow band (380–750 nm).
 */
export function renderBlackbodyChart(
  canvas: HTMLCanvasElement,
  temperatureK: number,
  label?: string,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(10, 14, 24, 0.72)';
  ctx.fillRect(0, 0, w, h);

  const T = Math.max(250, Math.min(80000, temperatureK));
  const padL = 8, padR = 8, padT = 14, padB = 18;
  const pw = w - padL - padR;
  const ph = h - padT - padB;
  const lamMin = 100;  // nm
  const lamMax = 2000; // nm

  // Draw visible rainbow band (380–750 nm)
  const vx0 = padL + ((380 - lamMin) / (lamMax - lamMin)) * pw;
  const vx1 = padL + ((750 - lamMin) / (lamMax - lamMin)) * pw;
  const grad = ctx.createLinearGradient(vx0, 0, vx1, 0);
  grad.addColorStop(0.0, 'rgba(139, 92, 246, 0.30)');
  grad.addColorStop(0.22, 'rgba(59, 130, 246, 0.30)');
  grad.addColorStop(0.45, 'rgba(34, 197, 94, 0.28)');
  grad.addColorStop(0.68, 'rgba(234, 179, 8, 0.30)');
  grad.addColorStop(1.0, 'rgba(239, 68, 68, 0.30)');
  ctx.fillStyle = grad;
  ctx.fillRect(vx0, padT, vx1 - vx0, ph);

  // Planck's law (normalized): B(λ, T) ∝ λ^-5 / (exp(hc / λ k T) - 1)
  const HC_K_NM = 1.43877688e7; // nm * K
  const samples = 120;
  const vals: number[] = [];
  let maxV = 1e-30;
  for (let i = 0; i <= samples; i++) {
    const lam = lamMin + (i / samples) * (lamMax - lamMin);
    const x = HC_K_NM / (lam * T);
    const denom = x > 60 ? 1e26 : Math.expm1(x);
    const val = 1 / (Math.pow(lam / 500, 5) * Math.max(denom, 1e-12));
    vals.push(val);
    if (val > maxV) maxV = val;
  }

  // Curve stroke
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let i = 0; i <= samples; i++) {
    const x = padL + (i / samples) * pw;
    const y = padT + ph - (vals[i] / maxV) * (ph - 4);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Wien's displacement law peak λ_max = 2.89777e6 / T (nm)
  const peakNm = 2.89777e6 / T;
  ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
  ctx.font = '9px system-ui, sans-serif';
  ctx.fillText(`${label ? label + ' · ' : ''}T = ${Math.round(T).toLocaleString()} K · λmax ≈ ${Math.round(peakNm)} nm`, padL, 10);
  ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
  ctx.fillText('100 nm (UV)', padL, h - 5);
  ctx.fillText('Visible', (vx0 + vx1) * 0.5 - 14, h - 5);
  ctx.fillText('2000 nm (IR)', w - padR - 58, h - 5);
}
