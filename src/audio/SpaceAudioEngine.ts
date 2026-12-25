/**
 * Procedural Web Audio API Cosmic Soundscape — zero external audio files!
 *
 *  - Deep ambient harmonic drone shifting smoothly across void / nebulae / stars
 *  - Low gravitational sub-hum near black holes & quasars
 *  - Authentic rhythmic radio-telescope pulsar ticks near Vela / Crab pulsars
 *  - Dynamic warp whoosh tied smoothly to FlightController speed
 *  - Cinematic sub-bass impact triggered on supernovae & horizon captures
 */
export class SpaceAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private bhGain: GainNode | null = null;
  private warpGain: GainNode | null = null;
  private warpFilter: BiquadFilterNode | null = null;
  private pulsarGain: GainNode | null = null;
  private enabled = false;
  private lastPulseTime = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public toggle(): boolean {
    if (!this.ctx) {
      this.init();
    }
    this.enabled = !this.enabled;
    if (this.ctx && this.masterGain) {
      if (this.enabled && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      this.masterGain.gain.setTargetAtTime(this.enabled ? 0.35 : 0.0, this.ctx.currentTime, 0.25);
    }
    return this.enabled;
  }

  private init(): void {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0;
    this.masterGain.connect(this.ctx.destination);

    // 1. Deep void ambient drone (two detuned warm low oscillators + lowpass)
    const droneFilter = this.ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 180;
    this.droneGain = this.ctx.createGain();
    this.droneGain.gain.value = 0.24;
    droneFilter.connect(this.droneGain);
    this.droneGain.connect(this.masterGain);

    const osc1 = this.ctx.createOscillator();
    osc1.type = 'sine';
    osc1.frequency.value = 55; // A1
    const osc2 = this.ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 82.41; // E2
    osc1.connect(droneFilter);
    osc2.connect(droneFilter);
    osc1.start();
    osc2.start();

    // 2. Black hole eerie sub-harmonic rumble
    this.bhGain = this.ctx.createGain();
    this.bhGain.gain.value = 0;
    const bhOsc = this.ctx.createOscillator();
    bhOsc.type = 'sawtooth';
    bhOsc.frequency.value = 34;
    const bhFilter = this.ctx.createBiquadFilter();
    bhFilter.type = 'lowpass';
    bhFilter.frequency.value = 95;
    bhOsc.connect(bhFilter);
    bhFilter.connect(this.bhGain);
    this.bhGain.connect(this.masterGain);
    bhOsc.start();

    // 3. Filtered pink-ish noise buffer for dynamic warp whoosh
    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.02) * 0.5;
    }
    const noiseSrc = this.ctx.createBufferSource();
    noiseSrc.buffer = buffer;
    noiseSrc.loop = true;

    this.warpFilter = this.ctx.createBiquadFilter();
    this.warpFilter.type = 'bandpass';
    this.warpFilter.frequency.value = 260;
    this.warpFilter.Q.value = 0.85;
    this.warpGain = this.ctx.createGain();
    this.warpGain.gain.value = 0;
    noiseSrc.connect(this.warpFilter);
    this.warpFilter.connect(this.warpGain);
    this.warpGain.connect(this.masterGain);
    noiseSrc.start();

    // 4. Pulsar tick envelope bus
    this.pulsarGain = this.ctx.createGain();
    this.pulsarGain.gain.value = 0.2;
    this.pulsarGain.connect(this.masterGain);
  }

  public update(params: {
    warpSpeed: number;
    nearBlackHoleFactor: number; // 0..1
    nearPulsarFactor: number;    // 0..1
  }): void {
    if (!this.enabled || !this.ctx || !this.bhGain || !this.warpGain || !this.warpFilter) return;
    const now = this.ctx.currentTime;

    // Smooth black hole gravitational hum
    this.bhGain.gain.setTargetAtTime(params.nearBlackHoleFactor * 0.36, now, 0.25);

    // Smooth warp whoosh scaled logarithmically to speed
    const wNorm = Math.min(1, Math.log10(params.warpSpeed + 1) / 3.8);
    this.warpGain.gain.setTargetAtTime(wNorm * 0.42, now, 0.12);
    this.warpFilter.frequency.setTargetAtTime(160 + wNorm * 920, now, 0.12);

    // Rhythmic pulsar radio tick when close to Vela or Crab Pulsar
    if (params.nearPulsarFactor > 0.15 && this.pulsarGain && now - this.lastPulseTime > 0.14) {
      this.lastPulseTime = now;
      const tick = this.ctx.createOscillator();
      const env = this.ctx.createGain();
      tick.type = 'triangle';
      tick.frequency.setValueAtTime(520, now);
      tick.frequency.exponentialRampToValueAtTime(140, now + 0.045);
      env.gain.setValueAtTime(params.nearPulsarFactor * 0.18, now);
      env.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      tick.connect(env);
      env.connect(this.pulsarGain);
      tick.start(now);
      tick.stop(now + 0.06);
    }
  }

  public triggerImpact(): void {
    if (!this.enabled || !this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 1.1);
    env.gain.setValueAtTime(0.65, now);
    env.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 1.3);
  }
}
