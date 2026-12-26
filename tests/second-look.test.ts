import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import type { ShotResult } from '../src/core/shooting';
import { SecondLook, type PeopleWatcher } from '../src/people-watcher';

const { secondLookMs, secondLookSlowMs, confirmMs } = CONFIG.hit;
const hit: ShotResult = { hit: true, targetId: 2, zone: 'body', damage: 19, clear: true };
const faint: ShotResult = { ...hit, targetId: 3, clear: false };
const miss: ShotResult = { hit: false, reason: 'no-people' };

/** ตัวตรวจจับที่ผลออกช้า ตอบตามเวลาที่เหนี่ยวไก */
function late(answer: (firedAt: number, now: number) => ShotResult, checked: (firedAt: number, now: number) => boolean = () => false) {
  let now = 0;
  const look = new SecondLook({ judge: (at: number) => answer(at, now), checked: (at: number) => checked(at, now) } as unknown as PeopleWatcher);
  const settled: { firedAt: number; result: ShotResult; at: number }[] = [];
  return {
    settled,
    fire: (firedAt: number) => look.add(firedAt, (result) => settled.push({ firedAt, result, at: now })),
    run: (to: number) => {
      for (; now <= to; now += 50) look.update(now);
    },
  };
}

describe('SecondLook', () => {
  it('ภาพตรวจเสร็จหลังเหนี่ยวไก เห็นคนตรงเป้า นัดนั้นนับ', () => {
    const { fire, run, settled } = late((_, now) => (now >= 200 ? hit : miss));
    fire(0);
    run(1000);
    expect(settled).toEqual([{ firedAt: 0, result: hit, at: 200 }]);
  });

  it('ไม่มีใครจริง ๆ บอกว่าพลาดครั้งเดียวเมื่อหมดเวลา', () => {
    const { fire, run, settled } = late(() => miss, () => true);
    fire(0);
    run(secondLookMs - 50);
    expect(settled).toEqual([]);
    run(2000);
    expect(settled).toEqual([{ firedAt: 0, result: miss, at: secondLookMs }]);
  });

  it('เครื่องช้า: ภาพตอนยิงยังตรวจไม่เสร็จ รอต่อ แต่ไม่รอตลอดไป', () => {
    const slow = late((_, now) => (now >= 800 ? hit : miss), (_, now) => now >= 800);
    slow.fire(0);
    slow.run(1000);
    expect(slow.settled).toEqual([{ firedAt: 0, result: hit, at: 800 }]);
    const never = late(() => miss);
    never.fire(0);
    never.run(2000);
    expect(never.settled).toEqual([{ firedAt: 0, result: miss, at: secondLookSlowMs }]);
  });

  it('ยิงรัวหลายนัด ตัดสินแยกกันตามทิศที่เล็งตอนยิงแต่ละนัด', () => {
    const { fire, run, settled } = late((firedAt, now) => (firedAt === 100 && now >= 300 ? hit : miss));
    fire(0);
    fire(100);
    run(1000);
    expect(settled.map((s) => [s.firedAt, s.result.hit])).toEqual([[100, true], [0, false]]);
  });

  it('เฉียดคนหนึ่ง: รอภาพที่ถ่ายตอนยิง ถ้าที่จริงทับอีกคนตรง ๆ ลงคนนั้น', () => {
    const { fire, run, settled } = late((_, now) => (now >= 100 ? hit : faint), (_, now) => now >= 100);
    fire(0);
    run(1000);
    expect(settled).toEqual([{ firedAt: 0, result: hit, at: 100 }]);
  });

  it('เฉียดจริง ๆ ก็นับ ไม่รอนาน แม้ภาพตอนยิงยังไม่มา', () => {
    const seen = late(() => faint, (_, now) => now >= 50);
    seen.fire(0);
    seen.run(1000);
    expect(seen.settled).toEqual([{ firedAt: 0, result: faint, at: 50 }]);
    const never = late(() => faint);
    never.fire(0);
    never.run(1000);
    expect(never.settled[0]!.at).toBeLessThan(confirmMs + 50);
  });
});
