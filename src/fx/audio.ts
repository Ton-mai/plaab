import { CONFIG } from '../config';
import type { GunId } from '../core/guns';
import type { ReloadCue } from '../gun/model';

type Wave = OscillatorType;

/** เสียงปืน: เสียงแตก (crack) ตัวเสียง (body) แรงกระแทกต่ำ (boom) เป็น Hz และหางเสียงสะท้อนเป็นวินาที */
interface Report {
  crack: number;
  body: number;
  boom: number;
  length: number;
  tail: number;
  gain: number;
  /** ชักปืนต่อหลังยิง (วินาที) */
  cycle?: readonly [back: number, forward: number];
}

const REPORTS: Readonly<Record<Exclude<GunId, 'laser'>, Report>> = {
  pistol: { crack: 4200, body: 1900, boom: 190, length: 0.11, tail: 0.24, gain: 0.8 },
  smg: { crack: 4800, body: 2300, boom: 210, length: 0.075, tail: 0.14, gain: 0.6 },
  rifle: { crack: 5200, body: 1700, boom: 150, length: 0.12, tail: 0.26, gain: 0.8 },
  shotgun: { crack: 2600, body: 1000, boom: 95, length: 0.2, tail: 0.55, gain: 1.15, cycle: [0.29, 0.5] },
  sniper: { crack: 6000, body: 1300, boom: 80, length: 0.18, tail: 0.95, gain: 1.15, cycle: [0.45, 0.86] },
};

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

      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    void this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.out) this.out.gain.value = muted ? 0 : CONFIG.fx.volume;
  }

  fire(gun: GunId): void {
    if (gun !== 'laser') return this.report(REPORTS[gun]);
    // กวาดลงเร็วทับด้วยเสียงซ่า
    this.tone('sawtooth', 1500, 170, 0, 0.16, 0.32);
    this.tone('square', 2600, 420, 0, 0.07, 0.12);
    this.hiss(3800, 0, 0.08, 0.3);
  }

  private report({ crack, body, boom, length, tail, gain, cycle }: Report): void {
    // แต่ละนัดต่างกันนิดเดียว ยิงรัวแล้วไม่ฟังเป็นเสียงเดิมซ้ำ ๆ
    const vary = 0.94 + Math.random() * 0.12;
    this.hiss(crack * vary, 0, 0.03, gain, 'highpass');
    this.hiss(body * vary, 0, length, gain * 1.3, 'lowpass', body * 0.25);
    this.tone('sine', boom * vary, boom * 0.35, 0, length * 1.3, gain);
    this.hiss(body * 0.5, 0.03, tail, gain * 0.28, 'lowpass', body * 0.12);
    if (cycle) {
      this.cue('rack', cycle[0] * 1000);
      this.cue('charge', cycle[1] * 1000);
    }
  }

  /** เสียงชิ้นส่วนปืนระหว่างรีโหลด */
  cue(kind: ReloadCue, delayMs: number): void {
    const at = delayMs / 1000;
    const click = (pitch: number, delay: number, gain: number) => {
      this.hiss(pitch, at + delay, 0.018, gain, 'highpass');
      this.tone('square', pitch * 0.42, pitch * 0.3, at + delay, 0.022, gain * 0.3);
    };
    switch (kind) {
      case 'out':
        click(3200, 0, 0.4);
        this.hiss(1500, at + 0.03, 0.12, 0.22, 'bandpass', 800);
        break;
      case 'in':
        this.hiss(900, at - 0.07, 0.07, 0.2, 'bandpass', 1600);
        click(2200, 0, 0.65);
        this.tone('sine', 210, 110, at, 0.06, 0.5);
        break;
      case 'shell':
        this.hiss(1100, at - 0.05, 0.06, 0.25, 'bandpass', 2000);
        click(2600, 0, 0.4);
        break;
      case 'rack':
        click(2800, 0, 0.45);
        this.hiss(1800, at + 0.01, 0.1, 0.32, 'bandpass', 3000);
        break;
      case 'charge':
        this.hiss(3000, at - 0.05, 0.05, 0.25, 'bandpass', 1700);
        click(2000, 0, 0.7);
        this.tone('sine', 260, 130, at, 0.05, 0.5);
        break;
    }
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

  /** เก็บกล่องยาได้ */
  heal(): void {
    this.hiss(2400, 0, 0.12, 0.2, 'bandpass', 5200);
    [523, 784, 1046].forEach((f, i) => this.tone('sine', f, f * 1.01, 0.04 + i * 0.08, 0.22, 0.45));
  }

  /** เกิดใหม่ */
  back(): void {
    this.tone('sawtooth', 130, 520, 0, 0.32, 0.14);
    [392, 587, 784].forEach((f, i) => this.tone('triangle', f, f, 0.1 + i * 0.09, 0.18, 0.45));
  }

  victory(): void {
    [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, i * 0.12, i === 3 ? 0.5 : 0.14, 0.5));
  }

  empty(): void {
    this.tone('square', 170, 120, 0, 0.05, 0.25);
  }

  /** พร้อมยิงอีกครั้ง */
  reloadDone(): void {
    this.tone('triangle', 988, 988, 0.02, 0.08, 0.22);
  }

  private tone(wave: Wave, from: number, to: number, delay: number, length: number, gain: number): void {
    if (!this.ctx || !this.out) return;
    const start = this.ctx.currentTime + Math.max(0, delay);
    const osc = this.ctx.createOscillator();
    osc.type = wave;
    osc.frequency.setValueAtTime(from, start);
    osc.frequency.exponentialRampToValueAtTime(to, start + length);
    osc.connect(this.envelope(start, length, gain));
    osc.start(start);
    osc.stop(start + length);
  }

  /** เสียงซ่าผ่านตัวกรอง to คือความถี่ตอนจบถ้าให้กวาด */
  private hiss(frequency: number, delay: number, length: number, gain: number, type: BiquadFilterType = 'bandpass', to = frequency): void {
    if (!this.ctx || !this.noise) return;
    const start = this.ctx.currentTime + Math.max(0, delay);
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(frequency, start);
    if (to !== frequency) filter.frequency.exponentialRampToValueAtTime(to, start + length);
    source.connect(filter).connect(this.envelope(start, length, gain));
    source.start(start, Math.random() * 0.5);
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
