/** Fully procedural Web Audio: no external audio assets. */
export class SoundSynth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private noise: AudioBuffer | null = null;

  async init(): Promise<void> {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      return;
    }

    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.32;
    this.master.connect(ctx.destination);

    // Reusable one-second white-noise buffer for percussive effects.
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;

    // Engine: detuned saw pair through a low-pass filter.
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 90;
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineFilter.Q.value = 1.2;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.06;
    this.engineOsc.connect(this.engineFilter).connect(this.engineGain).connect(this.master);
    this.engineOsc.start();

    if (ctx.state === 'suspended') await ctx.resume();
  }

  update(speed: number, throttle: number, boosting: boolean): void {
    if (!this.ctx || !this.engineOsc || !this.engineFilter || !this.engineGain) return;
    const t = this.ctx.currentTime;
    this.engineOsc.frequency.setTargetAtTime(62 + speed * 0.52 + throttle * 34, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(280 + speed * 3.4 + (boosting ? 900 : 0), t, 0.08);
    this.engineGain.gain.setTargetAtTime(0.045 + throttle * 0.05 + (boosting ? 0.05 : 0), t, 0.1);
  }

  private noiseBurst(duration: number, frequency: number, type: BiquadFilterType, gain: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise || !this.master) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    const env = ctx.createGain();
    const now = ctx.currentTime;
    env.gain.setValueAtTime(gain, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    src.connect(filter).connect(env).connect(this.master);
    src.start(now);
    src.stop(now + duration);
  }

  private tone(freq: number, duration: number, gain: number, endFreq?: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    const env = ctx.createGain();
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
    env.gain.setValueAtTime(gain, now);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(env).connect(this.master);
    osc.start(now);
    osc.stop(now + duration);
  }

  shoot(): void {
    this.noiseBurst(0.09, 1600, 'bandpass', 0.22);
    this.tone(150, 0.09, 0.18, 60);
  }

  hit(): void {
    this.tone(1450, 0.055, 0.16, 900);
  }

  explosion(): void {
    this.noiseBurst(0.65, 700, 'lowpass', 0.5);
    this.tone(85, 0.55, 0.42, 32);
  }

  dispose(): void {
    void this.ctx?.close();
    this.ctx = null;
    this.master = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.noise = null;
  }
}
