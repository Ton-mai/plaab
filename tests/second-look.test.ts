import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import type { ShotResult } from '../src/core/shooting';
import { SecondLook, type PeopleWatcher } from '../src/people-watcher';

const { secondLookMs } = CONFIG.hit;
const hit: ShotResult = { hit: true, targetId: 2, zone: 'body', damage: 19 };
const miss: ShotResult = { hit: false, reason: 'no-people' };

/** ตัวตรวจจับที่ผลออกช้า ตอบตามเวลาที่เหนี่ยวไก */
function late(answer: (firedAt: number, now: number) => ShotResult) {
  let now = 0;
  const look = new SecondLook({ judge: (at: number) => answer(at, now) } as unknown as PeopleWatcher);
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
    const { fire, run, settled } = late(() => miss);
    fire(0);
    run(secondLookMs - 50);
    expect(settled).toEqual([]);
    run(2000);
    expect(settled).toEqual([{ firedAt: 0, result: miss, at: secondLookMs }]);
  });

  it('ยิงรัวหลายนัด ตัดสินแยกกันตามทิศที่เล็งตอนยิงแต่ละนัด', () => {
    const { fire, run, settled } = late((firedAt, now) => (firedAt === 100 && now >= 300 ? hit : miss));
    fire(0);
    fire(100);
    run(1000);
    expect(settled.map((s) => [s.firedAt, s.result.hit])).toEqual([[100, true], [0, false]]);
  });
});
