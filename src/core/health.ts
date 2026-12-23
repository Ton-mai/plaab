import { CONFIG } from '../config';

/** เลือดของทุกคน อ้างอิงด้วย id */
export class HealthBook {
  private readonly hp = new Map<number, number>();

  constructor(private readonly maxHp: number = CONFIG.damage.maxHp) {}

  get(id: number): number {
    return this.hp.get(id) ?? this.maxHp;
  }

  isOut(id: number): boolean {
    return this.get(id) <= 0;
  }

  /** คืนเลือดที่เหลือ ไม่ต่ำกว่า 0 */
  damage(id: number, amount: number): number {
    const left = Math.max(0, this.get(id) - amount);
    this.hp.set(id, left);
    return left;
  }

  /** กลับไปเลือดเต็ม */
  reset(id: number): void {
    this.hp.delete(id);
  }
}
