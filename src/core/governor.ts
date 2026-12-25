import { CONFIG } from '../config';

/** สิ่งที่ลดแล้วคืนได้ ตามลำดับที่ลอง */
export type Lever = 'graphics' | 'detector';
const LEVERS: readonly Lever[] = ['graphics', 'detector'];

/** สิ่งที่ควรทำเพื่อให้จอลื่น */
export type Relief = `${Lever}-${'down' | 'up'}` | 'camera-down';

/**
 * ดูความลื่นของจอทีละช่วง ลดภาพปืนกับเอฟเฟกต์ก่อน เพราะแทบไม่เห็นความต่าง แล้วให้ตัวตรวจจับคนพักมากขึ้น เพราะแย่งการ์ดจอกับจอ
 * อย่างไหนลดแล้วไม่ลื่นขึ้นจะคืนให้และไม่ลองอีก ไม่ช่วยเลยสักอย่างค่อยลดกล้อง
 */
export class Governor {
  private total = 0;
  private frames = 0;
  /** ช่วงแรกหลังเริ่มหรือกลับมาเล่นยังไม่นับ เครื่องกำลังเตรียมของ */
  private settling = true;
  /** ลดอะไรไว้ และก่อนลดช้าแค่ไหน รอดูผล */
  private trial: { lever: Lever; before: number } | null = null;
  private readonly useless = new Set<Lever>();
  private helped = false;
  /** ลดอะไรก็ยังวิ่ง 30 ภาพต่อวินาทีพอดี น่าจะโดนโหมดประหยัดแบตล็อกไว้ */
  capped = false;

  /** จอหยุดไปหรือเพิ่งเริ่มใหม่ */
  reset(): void {
    this.total = this.frames = 0;
    this.settling = true;
  }

  /** เรียกทุกเฟรม can คืออะไรยังลดได้อีก */
  update(delta: number, can: Readonly<Record<Lever, boolean>>): Relief[] {
    const { watchMs, hiccupMs, smoothMs, worthIt } = CONFIG.graphics;
    // หยุดยาวครั้งเดียวไม่ใช่เครื่องช้า
    if (delta <= 0 || delta > hiccupMs) return [];
    this.total += delta;
    this.frames += 1;
    if (this.total < watchMs) return [];
    let average = this.total / this.frames;
    const { settling, trial } = this;
    this.total = this.frames = 0;
    this.settling = false;
    if (settling) return [];

    const reliefs: Relief[] = [];
    this.trial = null;
    if (trial) {
      if (average <= smoothMs || average <= trial.before * worthIt) this.helped = true;
      else {
        this.useless.add(trial.lever);
        reliefs.push(`${trial.lever}-up`);
        average = trial.before;
      }
    }
    const next = average > smoothMs ? LEVERS.find((lever) => can[lever] && !this.useless.has(lever)) : undefined;
    if (next) {
      this.trial = { lever: next, before: average };
      reliefs.push(`${next}-down`);
    } else {
      this.capped = !this.helped && Math.abs(average - 1000 / 30) < 2;
      if (average > CONFIG.pacing.slowFrameMs) reliefs.push('camera-down');
    }
    this.settling = reliefs.length > 0;
    return reliefs;
  }
}
