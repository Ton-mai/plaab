import { CONFIG } from '../config';
import { distance, turnBetween, type Gaze } from './geometry';
import { LM, type Pose } from './pose';

const RAD = Math.PI / 180;

/** ตั้งทิศไม่ได้เพราะ: เซนเซอร์เงียบ ก้มเครื่องอยู่ หรือถือไม่นิ่ง */
export type AlignProblem = 'silent' | 'tilted' | 'moving';

/** จำทิศที่กล้องหันย้อนหลังสั้น ๆ เพราะผลตรวจจับมาช้ากว่าตอนถ่าย */
export class HeadingLog {
  private samples: { at: number; yaw: number; tilt: number }[] = [];
  private zero: number | null = null;

  constructor(private readonly cfg: Pick<typeof CONFIG.recognition, 'maxTilt' | 'headingStaleMs' | 'alignStillMs' | 'alignStillTurn'> = CONFIG.recognition) {}

  /** @param yaw เรเดียน บวกคือซ้าย @param tilt เงยเป็นบวก ก้มเป็นลบ */
  add(yaw: number, tilt: number, at: number): void {
    this.samples.push({ at, yaw, tilt });
    while (this.samples.length > 2 && this.samples[1]!.at < at - 1500) this.samples.shift();
  }

  get aligned(): boolean {
    return this.zero !== null;
  }

  /**
   * ให้ทิศที่ถือค้างอยู่ก่อนกดนับเป็นทิศ `to` คืน null ถ้าสำเร็จ
   * ใช้ค่าเฉลี่ยก่อนนิ้วแตะ เพราะแรงกดทำให้เครื่องขยับ
   */
  align(now: number, to = 0): AlignProblem | null {
    const { alignStillMs, alignStillTurn, maxTilt } = this.cfg;
    const held = this.samples.filter((s) => now - s.at <= alignStillMs);
    const first = held[0];
    if (!first) return 'silent';
    if (held.some((s) => Math.abs(s.tilt) > maxTilt * RAD)) return 'tilted';
    const turns = held.map((s) => turnBetween(s.yaw, first.yaw));
    if (Math.max(...turns) - Math.min(...turns) > alignStillTurn * RAD) return 'moving';
    this.zero = first.yaw + turns.reduce((a, b) => a + b, 0) / turns.length - to;
    return null;
  }

  /** เซนเซอร์อาจเริ่มนับใหม่ เช่น สลับแอป ทิศกลางเดิมจึงใช้ไม่ได้แล้ว */
  reset(): void {
    this.samples = [];
    this.zero = null;
  }

  /** ทิศเทียบกับทิศกลาง null ถ้ายังไม่ตั้งทิศ ก้มเครื่องอยู่ หรือเซนเซอร์เงียบ */
  at(time: number): number | null {
    const gaze = this.gaze(time);
    return gaze === null || this.zero === null ? null : turnBetween(gaze.yaw, this.zero);
  }

  /** ทิศดิบ ใช้ได้ตั้งแต่ยังไม่ตั้งทิศ บอกได้แค่ว่าหันไปจากเดิมเท่าไร */
  gaze(time: number): Gaze | null {
    const { samples } = this;
    const next = samples.findIndex((s) => s.at >= time);
    const b = next === -1 ? samples.at(-1) : samples[next];
    const a = next > 0 ? samples[next - 1]! : b;
    if (!a || !b || time - b.at > this.cfg.headingStaleMs || Math.abs(b.tilt) > this.cfg.maxTilt * RAD) return null;
    const part = b.at > a.at ? Math.min(1, (time - a.at) / (b.at - a.at)) : 1;
    return { yaw: a.yaw + turnBetween(b.yaw, a.yaw) * part, tilt: a.tilt + (b.tilt - a.tilt) * part };
  }
}

/** เครื่องสั่นตามการก้าวเดินไหม จากมาตรวัดความเร่ง */
export class StepMeter {
  private samples: { at: number; force: number }[] = [];

  constructor(private readonly cfg: Pick<typeof CONFIG.recognition, 'stepWindowMs' | 'stepShake'> = CONFIG.recognition) {}

  /** @param force ความเร่งที่ไม่รวมแรงโน้มถ่วง m/s² */
  add(force: number, at: number): void {
    this.samples.push({ at, force });
  }

  /** 0 นิ่ง 1 เดิน null ไม่มีเซนเซอร์ */
  read(now: number): number | null {
    this.samples = this.samples.filter((s) => now - s.at < this.cfg.stepWindowMs);
    if (this.samples.length < 5) return null;
    return ramp(Math.sqrt(this.samples.reduce((sum, s) => sum + s.force ** 2, 0) / this.samples.length), this.cfg.stepShake);
  }
}

/** ขาของคนในภาพกำลังก้าวไหม */
export class GaitMeter {
  private samples: { at: number; x: number; y: number }[] = [];

  constructor(private readonly cfg: Pick<typeof CONFIG.recognition, 'stepWindowMs' | 'stepStride'> = CONFIG.recognition) {}

  add(pose: Pose, size: number, at: number): void {
    const [l, r] = [pose[LM.leftAnkle], pose[LM.rightAnkle]];
    if (!l || !r || Math.min(l.visibility, r.visibility) < CONFIG.hitbox.minVisibility) return;
    this.samples.push({ at, x: (l.x - r.x) / size, y: (l.y - r.y) / size });
  }

  read(now: number): number | null {
    this.samples = this.samples.filter((s) => now - s.at < this.cfg.stepWindowMs);
    if (this.samples.length < 4) return null;
    return ramp(Math.hypot(spread(this.samples.map((s) => s.x)), spread(this.samples.map((s) => s.y))), this.cfg.stepStride);
  }
}

/** ระยะเป็นเมตรจากความยาวลำตัวในภาพ คนตัวเล็กจะดูไกลกว่าจริง แต่ผิดเท่ากันทุกครั้ง */
export function rangeOf(pose: Pose, size: number, focalPx: number): number {
  const [ls, rs, lh, rh] = [pose[LM.leftShoulder], pose[LM.rightShoulder], pose[LM.leftHip], pose[LM.rightHip]];
  const middle = (a: typeof ls, b: typeof ls) => ({ x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2 });
  const torso = ls && rs && lh && rh && Math.min(lh.visibility, rh.visibility) > CONFIG.hitbox.minVisibility ? distance(middle(ls, rs), middle(lh, rh)) : size;
  return (focalPx * CONFIG.recognition.torsoMetres) / Math.max(1, torso);
}

function spread(values: number[]): number {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length);
}

function ramp(value: number, [from, to]: readonly [number, number]): number {
  const x = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return x * x * (3 - 2 * x);
}
