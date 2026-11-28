/** Fully procedural Web Audio effects, with one bundled CC0 engine loop. */
export class SoundSynth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engineSource: AudioBufferSourceNode | null = null;
  private engineGain: GainNode | null = null;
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

    // Engine uses the bundled CC0 sample instead of a synthetic oscillator.
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}sounds/engine.mp3`);
      if (response.ok) {
        const decoded = await ctx.decodeAudioData(await response.arrayBuffer());
        this.engineSource = ctx.createBufferSource();
        this.engineSource.buffer = decoded;
        this.engineSource.loop = true;
        this.engineGain = ctx.createGain();
        this.engineGain.gain.value = 0;
        this.engineSource.connect(this.engineGain).connect(this.master);
        this.engineSource.playbackRate.value = 1;
        this.engineSource.start();
      }
    } catch {
      // Unavailable sample simply leaves the engine silent.
    }

    if (ctx.state === 'suspended') await ctx.resume();
  }

  update(active: boolean, speed: number, throttle: number, boosting: boolean): void {
    if (!this.ctx || !this.engineSource || !this.engineGain) return;
    const t = this.ctx.currentTime;
    this.engineSource.playbackRate.setTargetAtTime(
      0.92 + speed * 0.0009 + throttle * 0.05 + (boosting ? 0.05 : 0), t, 0.12,
    );
    this.engineGain.gain.setTargetAtTime(
      active ? 0.09 + throttle * 0.035 + (boosting ? 0.035 : 0) : 0, t, 0.12,
    );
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

  explosion(volume = 1): void {
    const v = Math.max(0, Math.min(1, volume));
    if (v <= 0) return;
    this.noiseBurst(0.65, 700, 'lowpass', 0.5 * v);
    this.tone(85, 0.55, 0.42 * v, 32);
  }

  dispose(): void {
    try {
      this.engineSource?.stop();
    } catch {
      // Source may already have stopped.
    }
    void this.ctx?.close();
    this.ctx = null;
    this.master = null;
    this.engineSource = null;
    this.engineGain = null;
    this.noise = null;
  }
}
