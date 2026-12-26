import { CONFIG } from '../config';
import type { Zone } from './shooting';

/** นัดที่เป้าทับคนที่ยังไม่รู้ว่าเป็นใคร */
export interface OpenShot {
  shot: number;
  trackId: number;
  zone: Zone;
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
export interface ClosedShot extends Pick<OpenShot, 'shot' | 'zone'> {
  who: number | null;
}

export interface Naming {
  /** มั่นใจแล้วว่าเป็นใคร */
  sure(trackId: number): number | null;
  /** คนที่น่าจะใช่ที่สุด null คือเป็นคนนอก undefined คือยังไม่มีข้อมูล */
  likely(trackId: number): number | null | undefined;
}

/**
 * รอหลักฐานหลังยิงอีกครู่เดียวก่อนตัดสิน
 * เป้าอยู่บนตัวหรือเฉียดตัวใครแล้วต้องโดนซักคน ผิดคนบ้างดีกว่ายิงแล้วเงียบ เว้นแต่เกมแทบแน่ใจว่าเขาไม่ใช่ผู้เล่น
 */
export class OpenShots {
  private list: Pending[] = [];

  constructor(private readonly cfg: Record<'claimWaitMs' | 'claimMs' | 'travelMs' | 'guessMs' | 'waitGaps', number> = CONFIG.room) {}

  /** gapMs คือตรวจจับห่างกันเท่าไร เครื่องช้าต้องรอนานขึ้นกว่าจะได้หลักฐานเท่ากัน */
  add(open: OpenShot, now: number, gapMs: number): void {
    const { claimWaitMs, claimMs, travelMs, guessMs, waitGaps } = this.cfg;
    const extra = gapMs * waitGaps;
    // ต้องแจ้งให้ถึงก่อนเจ้าของห้องเลิกรอ
    const until = Math.min(now + claimWaitMs + extra, open.firedAt + claimMs - travelMs);
    const guessAt = guessMs < claimMs ? Math.min(open.firedAt + guessMs + extra, until) : Infinity;
    this.list.push({ ...open, guessAt, until, likely: null });
  }

  /** นัดที่ตัดสินได้แล้วตอนนี้ */
  close(now: number, naming: Naming): ClosedShot[] {
    const closed: ClosedShot[] = [];
    this.list = this.list.filter((p) => {
      // เดินออกนอกจอไปแล้วก็ยังใช้ที่รู้ล่าสุดได้
      const likely = naming.likely(p.trackId);
      if (likely !== undefined) p.likely = likely;
      const guess = now >= p.guessAt ? p.likely : null;
      const who = naming.sure(p.trackId) ?? guess;
      if (who === null && now < p.until) return true;
      closed.push({ shot: p.shot, zone: p.zone, who });
      return false;
    });
    return closed;
  }
}
