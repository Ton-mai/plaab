import { CONFIG } from '../config';

type Wave = OscillatorType;

/** เสียงทั้งหมดสังเคราะห์สด ไม่มีไฟล์เสียง */
export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private muted = false;

  /** ต้องเรียกในจังหวะที่ผู้ใช้แตะปุ่ม ไม่อย่างนั้นมือถือจะไม่ให้มีเสียง */
  unlock(): void {
    if (!this.ctx) {
      // Safari 16.4+: ให้มีเสียงแม้เปิดสวิตช์เงียบ
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'playback';

      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      const limiter = this.ctx.createDynamicsCompressor();
      this.out = this.ctx.createGain();
      this.out.gain.value = this.muted ? 0 : CONFIG.fx.volume;
      this.out.connect(limiter).connect(this.ctx.destination);

      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate * 0.3, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    void this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.out) this.out.gain.value = muted ? 0 : CONFIG.fx.volume;
  }

  /** เสียงยิง: กวาดลงเร็วทับด้วยเสียงซ่า */
  fire(): void {
    this.tone('sawtooth', 1500, 170, 0, 0.16, 0.32);
    this.tone('square', 2600, 420, 0, 0.07, 0.12);
    this.hiss(3800, 0, 0.08, 0.3);
  }

  bodyHit(): void {
    this.tone('triangle', 640, 640, 0.03, 0.09, 0.5);
    this.tone('triangle', 860, 860, 0.1, 0.12, 0.5);
  }

  headHit(): void {
    this.tone('triangle', 880, 880, 0.03, 0.08, 0.5);
    this.tone('triangle', 1180, 1180, 0.09, 0.08, 0.5);
    this.tone('triangle', 1760, 1760, 0.15, 0.2, 0.5);
  }

  knockOut(): void {
    [1046, 784, 523, 262].forEach((f, i) => this.tone('square', f, f * 0.97, 0.05 + i * 0.09, 0.12, 0.2));
  }

  /** ระเบิดนุ่ม ๆ แล้วเสียงใบพัดตกฮวบ */
  droneDown(): void {
    this.hiss(420, 0.02, 0.28, 0.9);
    this.tone('sine', 150, 42, 0.02, 0.32, 0.7);
    this.tone('sawtooth', 620, 70, 0.08, 0.5, 0.12);
    this.tone('triangle', 1318, 1318, 0.12, 0.09, 0.4);
    this.tone('triangle', 1760, 1760, 0.2, 0.2, 0.4);
  }

  /** เราโดนยิง */
  hurt(): void {
    this.hiss(700, 0, 0.16, 0.8);
    this.tone('sawtooth', 240, 90, 0, 0.24, 0.45);
  }

  /** นับถอยหลังทีละวินาที และตอนเริ่ม */
  count(last: boolean): void {
    this.tone('square', last ? 1174 : 587, last ? 1174 : 587, 0, last ? 0.35 : 0.1, 0.2);
  }

  victory(): void {
    [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, i * 0.12, i === 3 ? 0.5 : 0.14, 0.5));
  }

  empty(): void {
    this.tone('square', 170, 120, 0, 0.05, 0.25);
  }

  reloadStart(): void {
    this.hiss(1200, 0, 0.06, 0.4);
    this.tone('sine', 180, 620, 0.12, (CONFIG.weapon.reloadMs - 200) / 1000, 0.14);
  }

  reloadDone(): void {
    this.hiss(2600, 0, 0.04, 0.4);
    this.tone('triangle', 988, 988, 0.02, 0.1, 0.35);
  }

  private tone(wave: Wave, from: number, to: number, delay: number, length: number, gain: number): void {
    if (!this.ctx || !this.out) return;
    const start = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + length);
    osc.connect(this.envelope(start, length, gain));
    osc.start(start);
    osc.stop(start + length);
  }

  private hiss(frequency: number, delay: number, length: number, gain: number): void {
    if (!this.ctx || !this.noise) return;
    const start = this.ctx.currentTime + delay;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    source.connect(filter).connect(this.envelope(start, length, gain));
    source.start(start);
    source.stop(start + length);
  }

  private envelope(start: number, length: number, peak: number): GainNode {
    const gain = this.ctx!.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    gain.connect(this.out!);
    return gain;
  }
}
