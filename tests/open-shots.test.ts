import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { OpenShots, type Naming, type OpenShot } from '../src/core/open-shots';

const { guessMs, claimWaitMs, claimMs, travelMs, waitGaps } = CONFIG.room;
const direct: OpenShot = { shot: 1, trackId: 5, zone: 'body', clear: true, firedAt: 0 };
const naming = (over: Partial<Naming> = {}): Naming => ({ sure: () => null, likely: () => 2, ...over });

/** เดินเวลาทีละ 50 ms ตอบว่าตัดสินเมื่อไร ให้ใคร */
function run(open: OpenShot, name: (now: number) => Naming, { now = 0, gap = 0 } = {}): { at: number; who: number | null } {
  const shots = new OpenShots();
  shots.add(open, now, gap);
  for (let at = now; at <= 5000; at += 50) {
    const [closed] = shots.close(at, name(at));
    if (closed) return { at, who: closed.who };
  }
  throw new Error('ไม่ตัดสินสักที');
}

describe('OpenShots', () => {
  it('รู้ตัวเมื่อไรก็นับเมื่อนั้น', () => {
    expect(run(direct, (now) => naming({ sure: () => (now >= 200 ? 3 : null) }))).toEqual({ at: 200, who: 3 });
  });
  it('เล็งทับตัวตรง ๆ แต่ยังไม่แน่ใจ ให้คนที่น่าจะใช่ที่สุด', () => {
    expect(run(direct, () => naming())).toEqual({ at: guessMs, who: 2 });
  });
  it('แค่เฉียด ไม่เดา', () => {
    expect(run({ ...direct, clear: false }, () => naming())).toEqual({ at: claimWaitMs, who: null });
  });
  it('น่าจะเป็นคนนอก ไม่ลดเลือดใคร แต่ถ้าดูต่อแล้วน่าจะเป็นผู้เล่นก็นับ', () => {
    expect(run(direct, () => naming({ likely: () => null }))).toEqual({ at: claimWaitMs, who: null });
    expect(run(direct, (now) => naming({ likely: () => (now >= 800 ? 4 : null) }))).toEqual({ at: 800, who: 4 });
  });
  it('เขาเดินออกนอกจอไปก่อน ใช้ที่รู้ล่าสุด', () => {
    expect(run(direct, (now) => naming({ likely: () => (now < 200 ? 2 : undefined) }))).toEqual({ at: guessMs, who: 2 });
  });
  it('เครื่องช้ารอนานขึ้น แต่แจ้งทันก่อนเจ้าของห้องเลิกรอเสมอ', () => {
    expect(run(direct, () => naming(), { gap: 200 }).at).toBe(guessMs + 200 * waitGaps);
    for (const clear of [true, false]) expect(run({ ...direct, clear }, () => naming(), { now: 1000, gap: 2000 }).at).toBeLessThanOrEqual(claimMs - travelMs);
  });
});
