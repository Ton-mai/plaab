import { CONFIG } from '../config';

export type TriggerResult = 'fired' | 'cooldown' | 'empty' | 'reloading';

/** สถานะปืน รับเวลาจากภายนอกทั้งหมด ในห้องหลายเครื่อง เจ้าของห้องใช้คลาสนี้ตัดสินด้วย */
export class Weapon {
  private rounds: number;
  private readyAt = -Infinity;
  private reloadStart = 0;
  private reloadEnd: number | null = null;

  constructor(private readonly cfg: { magazine: number; cooldownMs: number; reloadMs: number } = CONFIG.weapon) {
    this.rounds = cfg.magazine;
  }

  get ammo(): number {
    return this.rounds;
  }

  get reloading(): boolean {
    return this.reloadEnd !== null;
  }

  trigger(now: number): TriggerResult {
    this.update(now);
    if (this.reloading) return 'reloading';
    if (now < this.readyAt) return 'cooldown';
    if (this.rounds === 0) return 'empty';
    this.rounds -= 1;
    this.readyAt = now + this.cfg.cooldownMs;
    return 'fired';
  }

  /** คืน false ถ้ากำลังรีโหลดอยู่หรือกระสุนเต็มแล้ว */
  reload(now: number): boolean {
    this.update(now);
    if (this.reloading || this.rounds === this.cfg.magazine) return false;
    this.reloadStart = now;
    this.reloadEnd = now + this.cfg.reloadMs;
    return true;
  }

  /** เรียกทุกเฟรม คืน true เฉพาะครั้งที่รีโหลดเสร็จพอดี */
  update(now: number): boolean {
    if (this.reloadEnd === null || now < this.reloadEnd) return false;
    this.reloadEnd = null;
    this.rounds = this.cfg.magazine;
    return true;
  }

  /** เจ้าของห้องนับได้ไม่ตรงกัน ให้ยึดตามนั้น */
  sync(ammo: number): void {
    this.rounds = ammo;
  }

  /** ความคืบหน้าการรีโหลด 0-1 */
  reloadProgress(now: number): number {
    if (this.reloadEnd === null) return 1;
    return Math.min(1, Math.max(0, (now - this.reloadStart) / this.cfg.reloadMs));
  }
}
