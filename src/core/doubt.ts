import { CONFIG } from '../config';

/**
 * GPU ของมือถือบางรุ่นตอบว่าไม่มีใครทั้งที่มีคน โดยไม่แจ้งข้อผิดพลาด
 * ถ้าไม่เห็นใครนาน ให้ CPU ดูภาพเดียวกันแล้วเทียบคำตอบ
 * GPU ที่เห็นคนต่อเนื่องได้แปลว่าไม่เพี้ยน เลิกถามไปเลย เพราะเปิดตัวตรวจจับอีกตัวแต่ละครั้งหนักมาก
 */
export class Doubt {
  private emptySince: number | null = null;
  private askedAt = -Infinity;
  private tries = 0;
  private hits = 0;
  private streak = 0;

  constructor(private readonly cfg: typeof CONFIG.detector = CONFIG.detector) {}

  /** พิสูจน์แล้วว่า GPU ใช้ได้ */
  get over(): boolean {
    return this.streak >= this.cfg.doubtOver;
  }

  /** GPU เห็นคน */
  clear(): void {
    this.emptySince = null;
    this.tries = 0;
    this.hits = 0;
    this.streak += 1;
  }

  /** GPU ไม่เห็นใครในภาพนี้ */
  miss(): void {
    this.streak = 0;
  }

  /** เรียกเมื่อ GPU ไม่เห็นใคร ควรถาม CPU ไหม */
  shouldAsk(now: number): boolean {
    this.emptySince ??= now;
    if (now - this.emptySince < this.cfg.doubtMs) return false;
    // CPU เพิ่งเห็นคน ถามซ้ำทันที จะได้รู้ผลเร็ว
    const wait = this.hits > 0 ? 0 : this.tries < this.cfg.doubtTries ? this.cfg.doubtEveryMs : this.cfg.doubtRestMs;
    if (now - this.askedAt < wait) return false;
    this.askedAt = now;
    this.tries += 1;
    return true;
  }

  /** คืน true ถ้าควรเลิกใช้ GPU คำตอบที่มาหลัง GPU เห็นคนแล้วไม่นับ */
  answer(cpuSawSomeone: boolean): boolean {
    this.hits = cpuSawSomeone && this.emptySince !== null ? this.hits + 1 : 0;
    return this.hits >= this.cfg.doubtHits;
  }
}
