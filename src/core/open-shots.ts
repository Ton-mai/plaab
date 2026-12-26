import { CONFIG } from '../config';
import type { Zone } from './shooting';

/** นัดที่เป้าทับคนที่ยังไม่รู้ว่าเป็นใคร */
export interface OpenShot {
  shot: number;
  trackId: number;
  zone: Zone;
  /** เล็งทับตัวตรง ๆ ไม่ใช่แค่เฉียด */
  clear: boolean;
  firedAt: number;
}

interface Pending extends OpenShot {
  /** ถึงตอนนี้แล้วยังไม่แน่ใจ ก็ให้คนที่น่าจะใช่ที่สุด */
  guessAt: number;
  /** ถึงตอนนี้แล้วเลิกรอ */
  until: number;
  likely: number | null;
}

/** who คือผู้เล่นที่โดน null คือไม่ลดเลือดใคร */
export interface ClosedShot extends OpenShot {
  who: number | null;
}

export interface Naming {
  /** มั่นใจแล้วว่าเป็นใคร */
  sure(trackId: number): number | null;
  /** คนที่น่าจะใช่ที่สุด null คือน่าจะเป็นคนนอก undefined คือยังไม่มีข้อมูล */
  likely(trackId: number): number | null | undefined;
}

/**
 * รอหลักฐานหลังยิงอีกครู่เดียวก่อนตัดสิน
 * เล็งทับตัวตรง ๆ ต้องโดนใครสักคน เว้นแต่น่าจะเป็นคนนอก ถ้าแค่เฉียดแล้วไม่รู้ว่าใคร ไม่ลดเลือดใคร
 */
export class OpenShots {
  private list: Pending[] = [];

  constructor(private readonly cfg: Pick<typeof CONFIG.room, 'claimWaitMs' | 'claimMs' | 'travelMs' | 'guessMs' | 'waitGaps'> = CONFIG.room) {}

  /** gapMs คือตรวจจับห่างกันเท่าไร เครื่องช้าต้องรอนานขึ้นกว่าจะได้หลักฐานเท่ากัน */
  add(open: OpenShot, now: number, gapMs: number): void {
    const { claimWaitMs, claimMs, travelMs, guessMs, waitGaps } = this.cfg;
    const extra = gapMs * waitGaps;
    // ต้องแจ้งให้ถึงก่อนเจ้าของห้องเลิกรอ
    const until = Math.min(now + claimWaitMs + extra, open.firedAt + claimMs - travelMs);
    const guessAt = open.clear ? Math.min(open.firedAt + guessMs + extra, until) : Infinity;
    this.list.push({ ...open, guessAt, until, likely: null });
  }

  /** นัดที่ตัดสินได้แล้วตอนนี้ */
  close(now: number, naming: Naming): ClosedShot[] {
    const closed: ClosedShot[] = [];
    this.list = this.list.filter((p) => {
      // เดินออกนอกจอไปแล้วก็ยังใช้ที่รู้ล่าสุดได้
      const likely = naming.likely(p.trackId);
      if (likely !== undefined) p.likely = likely;
      const who = naming.sure(p.trackId) ?? (now >= p.guessAt ? p.likely : null);
      if (who === null && now < p.until) return true;
      const { shot, trackId, zone, clear, firedAt } = p;
      closed.push({ shot, trackId, zone, clear, firedAt, who });
      return false;
    });
    return closed;
  }
}
