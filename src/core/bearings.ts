import { CONFIG } from '../config';
import { turnBetween } from './geometry';

const RAD = Math.PI / 180;
const TURN = 2 * Math.PI;

/**
 * ไจโรแต่ละเครื่องเริ่มนับจากคนละทิศ คลาสนี้เรียนรู้เองว่าทิศของเพื่อนคนหนึ่งต้องบวกเท่าไรจึงตรงกับของเรา
 * เก็บความน่าจะเป็นของทุกมุมรอบตัว เริ่มจากเข็มทิศถ้ามี แล้วแคบลงทุกครั้งที่กล้องเห็นหลักฐาน
 */
export class ShiftBelief {
  /** มุมของแต่ละช่อง เรเดียน */
  readonly shifts: readonly number[];
  private chance: number[];
  private compassUsed = false;

  constructor(private readonly cfg: typeof CONFIG.recognition = CONFIG.recognition) {
    const n = cfg.shiftBins;
    this.shifts = Array.from({ length: n }, (_, k) => (k * TURN) / n);
    this.chance = this.shifts.map(() => 1 / n);
  }

  /** เข็มทิศของสองเครื่องบอกคร่าว ๆ ว่าต้องบวกเท่าไร ใช้ครั้งเดียว เพราะค่าเพี้ยนซ้ำแบบเดิม */
  hint(shift: number): void {
    if (this.compassUsed) return;
    this.compassUsed = true;
    const { compassError, compassMistake } = this.cfg;
    this.multiply(this.shifts.map((s) => compassMistake + (1 - compassMistake) * bell(turnBetween(s, shift), compassError * RAD) * TURN));
  }

  /** @param ratios หลักฐานรอบนี้เข้ากับแต่ละมุมแค่ไหนเทียบกับบังเอิญ */
  learn(ratios: readonly number[], stepMs: number): void {
    this.multiply(ratios);
    // เข็มไหลช้า ๆ และเผื่อที่เคยเชื่อผิดไว้
    const n = this.chance.length;
    const spill = Math.min(0.2, (stepMs / 1000) * this.cfg.shiftDrift);
    const doubt = Math.min(0.2, (stepMs / 1000) * this.cfg.shiftDoubt);
    this.chance = this.chance.map((c, k, all) => (1 - doubt) * (c + spill * (all[(k + 1) % n]! + all[(k + n - 1) % n]! - 2 * c)) + doubt / n);
  }

  /** ค่าเฉลี่ยของหลักฐานตามโอกาสของแต่ละมุม */
  expect(ratios: readonly number[]): number {
    return this.chance.reduce((sum, c, k) => sum + c * ratios[k]!, 0);
  }

  /** มุมที่น่าจะใช่ และโอกาสที่ของจริงอยู่ใกล้มุมนั้น */
  get best(): { shift: number; sure: number } {
    const top = this.shifts[this.chance.indexOf(Math.max(...this.chance))]!;
    let [mean, sure] = [0, 0];
    this.shifts.forEach((s, k) => {
      const off = turnBetween(s, top);
      if (Math.abs(off) > this.cfg.shiftWithin * RAD) return;
      mean += off * this.chance[k]!;
      sure += this.chance[k]!;
    });
    return { shift: top + mean / sure, sure };
  }

  private multiply(ratios: readonly number[]): void {
    const next = this.chance.map((c, k) => c * ratios[k]!);
    const total = next.reduce((a, b) => a + b, 0);
    this.chance = next.map((c) => c / total);
  }
}

/** ความหนาแน่นของค่าคลาดเคลื่อนแบบระฆังคว่ำ */
export const bell = (x: number, sigma: number) => Math.exp(-(x * x) / (2 * sigma * sigma)) / (sigma * Math.sqrt(TURN));
