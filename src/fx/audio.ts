import { CONFIG } from '../config';
import type { GunId } from '../core/guns';
import type { SkillId } from '../core/skills';
import type { ReloadCue } from '../gun/model';
import { LEAD, needed, partName, shotName, TAKES, urlOf } from './recordings';

type Wave = OscillatorType;

/** หลังยิง: จังหวะชักปืนต่อ และปลอกตกถึงพื้น (วินาที) */
interface Aftermath {
  cycle?: readonly [back: number, forward: number];
  casing?: { kind: 'brass' | 'hull'; at: number; pitch: number };
}

const AFTERMATH: Readonly<Record<GunId, Aftermath>> = {
  pistol: { casing: { kind: 'brass', at: 0.42, pitch: 1.1 } },
  smg: { casing: { kind: 'brass', at: 0.42, pitch: 1.1 } },
  rifle: { casing: { kind: 'brass', at: 0.45, pitch: 0.92 } },
  shotgun: { cycle: [0.29, 0.5], casing: { kind: 'hull', at: 0.86, pitch: 1 } },
  sniper: { cycle: [0.45, 0.86], casing: { kind: 'brass', at: 1.02, pitch: 0.78 } },
  laser: {},
};

/** รอไฟล์เสียงไม่เกินเท่านี้ เน็ตช้าก็เข้าเกมไปก่อน เสียงจะตามมาเอง */
const PATIENCE_MS = 4000;

export interface SoundTap {
  stream: MediaStream;
  alive: () => boolean;
  end: () => void;
}

/** เสียงปืนและชิ้นส่วนอัดจากของจริง (recordings.ts) เสียงแจ้งเตือนสร้างจากโค้ด */
export class Sound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  /** เสียงปืนแยกสายจากเสียงแจ้งเตือน ไม่โดนบีบจนแบน */
  private guns: GainNode | null = null;
  /** จุดสุดท้ายก่อนออกลำโพง */
  private end: AudioNode | null = null;
  private noise: AudioBuffer | null = null;
  private muted = false;
  private readonly clips = new Map<string, AudioBuffer>();
  private readonly loading = new Map<string, Promise<void>>();
  private lastTake = -1;
  /** นัดก่อนหน้าที่หางเสียงยังดังอยู่ */
  private ringing: GainNode | null = null;

  /** ต้องเรียกในจังหวะที่ผู้ใช้แตะปุ่ม ไม่อย่างนั้นมือถือจะไม่ให้มีเสียง */
  unlock(): void {
    if (!this.ctx) {
      // Safari 16.4+: ให้มีเสียงแม้เปิดสวิตช์เงียบ
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'playback';

      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      // ด่านสุดท้าย กันเสียงแตกตอนหลายเสียงชนกัน
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -4;
      limiter.knee.value = 3;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.09;
      limiter.connect(this.ctx.destination);
      this.end = limiter;
      this.out = this.ctx.createGain();
      this.out.connect(this.ctx.createDynamicsCompressor()).connect(limiter);
      this.guns = this.ctx.createGain();
      this.guns.connect(limiter);
      this.setMuted(this.muted);

      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    this.ctx.resume().catch(() => {});
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.out) this.out.gain.value = muted ? 0 : CONFIG.fx.volume;
    if (this.guns) this.guns.gain.value = muted ? 0 : CONFIG.fx.gunVolume;
  }

  /**
   * แยกเสียงเกมอีกสายไปใส่คลิป
   * alive: เสียงไหลจริงหรือยัง ดูนาฬิกาเสียงด้วย เพราะ iPhone อาจบอกว่าทำงานอยู่ทั้งที่ค้าง ถ้าหลับอยู่จะปลุกให้
   */
  tap(): SoundTap | null {
    const { ctx, end } = this;
    if (!ctx || !end) return null;
    const out = ctx.createMediaStreamDestination();
    end.connect(out);
    const from = ctx.currentTime;
    return { stream: out.stream, alive: () => this.awake() && ctx.currentTime > from, end: () => end.disconnect(out) };
  }

  /** โหลดเสียงของปืนกระบอกนี้ให้ครบก่อนเริ่มเล่น */
  async prepare(gun: GunId): Promise<void> {
    if (!this.ctx) return;
    await Promise.race([Promise.all(needed(gun).map((name) => this.load(name))), new Promise((done) => setTimeout(done, PATIENCE_MS))]);
  }

  fire(gun: GunId): void {
    if (!this.ctx) return;
    // ไม่ใช้เสียงเดิมติดกัน
    this.lastTake = (this.lastTake + 1 + Math.floor(Math.random() * (TAKES - 1))) % TAKES;
    // นัดใหม่กลบหางเสียงนัดเก่า ยิงรัวแล้วแต่ละนัดยังชัด
    this.ringing?.gain.setTargetAtTime(0.3, this.ctx.currentTime, 0.015);
    this.ringing = this.play(shotName(gun, this.lastTake), 0, 1, 0.97 + Math.random() * 0.06);

    const { cycle, casing } = AFTERMATH[gun];
    if (cycle) {
      this.cue('rack', cycle[0] * 1000, gun);
      this.cue('charge', cycle[1] * 1000, gun);
    }
    if (casing) this.sfx(casing.kind, casing.at + Math.random() * 0.12, 0.6 + Math.random() * 0.4, casing.pitch * (0.94 + Math.random() * 0.12));
  }

  /** เสียงชิ้นส่วนปืนระหว่างรีโหลด */
  cue(kind: ReloadCue, delayMs: number, gun: GunId): void {
    this.sfx(partName(gun, kind), delayMs / 1000, 0.9 + Math.random() * 0.1, (gun === 'laser' ? 1.15 : 1) * (0.98 + Math.random() * 0.04));
  }

  bodyHit(): void {
    this.sfx('hit', 0.045, 1, 0.94 + Math.random() * 0.12);
    this.tone('triangle', 880, 740, 0.045, 0.06, 0.16);
  }

  headHit(): void {
    this.sfx('helmet', 0.045, 1, 0.96 + Math.random() * 0.08);
    this.tone('triangle', 1244, 1175, 0.045, 0.08, 0.2);
  }

  /** กระสุนเข้าเป้า แล้วล้มลงกระแทกพื้น */
  knockOut(): void {
    this.sfx('helmet', 0.045, 0.9, 0.9);
    this.sfx('hurt', 0.3, 0.7, 0.72);
    this.tone('triangle', 784, 784, 0.09, 0.09, 0.22);
    this.tone('triangle', 1175, 1175, 0.17, 0.16, 0.22);
  }

  /** ระเบิด เศษกราว แล้วเสียงใบพัดตกฮวบ */
  droneDown(): void {
    this.sfx('explode', 0.03, 1, 0.95 + Math.random() * 0.1);
    this.tone('sawtooth', 620, 70, 0.08, 0.5, 0.1);
  }

  /** โดรนเริ่มชาร์จ เสียงไต่ขึ้นเบา ๆ */
  droneCharge(): void {
    this.tone('sine', 420, 1500, 0, 0.62, 0.2);
    this.tone('triangle', 210, 750, 0, 0.62, 0.12);
  }

  droneFire(): void {
    this.tone('sawtooth', 1500, 190, 0, 0.2, 0.2);
    this.hiss(3200, 0, 0.16, 0.3, 'bandpass', 700);
  }

  /** บอสมา */
  alarm(): void {
    for (let i = 0; i < 3; i++) {
      this.tone('sawtooth', 233, 220, i * 0.46, 0.2, 0.22);
      this.tone('sawtooth', 311, 293, i * 0.46 + 0.22, 0.2, 0.22);
    }
  }

  /** เราโดนยิง */
  hurt(): void {
    this.sfx('hurt', 0, 1, 0.95 + Math.random() * 0.1);
  }

  /** นับถอยหลังทีละวินาที และตอนเริ่ม */
  count(last: boolean): void {
    this.tone('triangle', last ? 880 : 440, last ? 880 : 440, 0, last ? 0.35 : 0.12, 0.6);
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

  /** ใช้สกิล ของคนอื่นเบากว่า */
  skill(id: SkillId, mine: boolean): void {
    const level = mine ? 0.5 : 0.24;
    if (id === 'shield') {
      this.hiss(500, 0, 0.5, level * 0.5, 'bandpass', 3200);
      this.tone('sine', 196, 392, 0, 0.5, level);
      this.tone('triangle', 587, 784, 0.12, 0.45, level * 0.5);
    } else if (id === 'radar') {
      for (const at of [0, 0.34]) {
        this.tone('sine', 1320, 1290, at, 0.3, level * 0.8);
        this.tone('sine', 660, 650, at, 0.22, level * 0.4);
      }
    } else {
      this.tone('sawtooth', 90, 440, 0, 0.42, level * 0.4);
      this.tone('triangle', 330, 1320, 0.08, 0.36, level * 0.7);
      this.hiss(900, 0.05, 0.4, level * 0.5, 'bandpass', 5200);
    }
  }

  /** เกจสกิลเต็ม */
  charged(): void {
    [660, 990].forEach((f, i) => this.tone('triangle', f, f, i * 0.08, 0.16, 0.35));
  }

  /** กระสุนชนโล่ */
  blocked(): void {
    this.tone('triangle', 2100, 1500, 0.03, 0.22, 0.3);
    this.tone('sine', 320, 180, 0.03, 0.16, 0.35);
    this.hiss(4200, 0.03, 0.12, 0.25);
  }

  victory(): void {
    [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, i * 0.12, i === 3 ? 0.5 : 0.14, 0.5));
  }

  empty(): void {
    this.sfx('dry', 0, 1, 1);
  }

  /** พร้อมยิงอีกครั้ง */
  reloadDone(): void {
    this.sfx('dry', 0, 0.55, 1.4);
  }

  /** โหลดพลาดก็ไม่มีเสียงนั้น เกมเล่นต่อได้ และลองใหม่ตอนเข้าเกมครั้งหน้า */
  private load(name: string): Promise<void> {
    const url = urlOf(name);
    if (!url || this.clips.has(name)) return Promise.resolve();
    let job = this.loading.get(name);
    if (!job) {
      job = fetch(url)
        .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(`${response.status}`))))
        .then((data) => this.ctx!.decodeAudioData(data))
        .then((clip) => void this.clips.set(name, clip))
        .catch((error: unknown) => console.warn(`โหลดเสียง ${name} ไม่ได้`, error))
        .finally(() => this.loading.delete(name));
      this.loading.set(name, job);
    }
    return job;
  }

  /** at คือวินาทีที่ชิ้นส่วนกระทบกัน */
  private sfx(name: string, at: number, level: number, pitch: number): void {
    this.play(name, at - LEAD / pitch, level, pitch);
  }

  private play(name: string, at: number, level: number, pitch: number): GainNode | null {
    const { ctx, guns } = this;
    const clip = this.clips.get(name);
    if (!ctx || !guns || !clip || !this.awake()) return null;
    const gain = ctx.createGain();
    gain.gain.value = level;
    const source = ctx.createBufferSource();
    source.buffer = clip;
    source.playbackRate.value = pitch;
    source.connect(gain).connect(guns);
    // มาช้ากว่าจังหวะแล้ว ข้ามช่วงก่อนกระทบไปเลย เสียงจะได้ตรงกับภาพ
    source.start(ctx.currentTime + Math.max(0, at), Math.max(0, -at) * pitch);
    return gain;
  }

  /** มีสายเข้าหรือสลับแอป ระบบเสียงของมือถืออาจหลับไป ปลุกแล้วค่อยเล่นเสียงถัดไป เสียงเก่าจะได้ไม่ดังพร้อมกันทีหลัง */
  private awake(): boolean {
    if (this.ctx!.state === 'running') return true;
    this.ctx!.resume().catch(() => {});
    return false;
  }

  private tone(wave: Wave, from: number, to: number, delay: number, length: number, gain: number): void {
    if (!this.ctx || !this.out || !this.awake()) return;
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
    if (!this.ctx || !this.noise || !this.awake()) return;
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
