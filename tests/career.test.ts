import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { addRound, addWaves, levelOf, NEW_CAREER, newLooks, parseCareer, rankOf, share } from '../src/core/career';
import { EFFECTS, isEffect, isSkin, lookLevel, REWARDS, SKINS } from '../src/core/looks';
import type { Score } from '../src/core/rules';

const { career: C } = CONFIG;
const score = (part: Partial<Score> = {}): Score => ({ kills: 3, outs: 1, points: 3, damage: 1500, shots: 100, hits: 60, heads: 5, took: [], ...part });

describe('เลเวล', () => {
  it('เริ่มที่ 1 และขึ้นเมื่อครบพอดี', () => {
    expect(levelOf(0)).toEqual({ level: 1, rank: 'ฝึกหัด', into: 0, need: C.base });
    expect(levelOf(C.base - 1).level).toBe(1);
    expect(levelOf(C.base)).toMatchObject({ level: 2, into: 0, need: C.base + C.grow });
  });

  it('แต้มมากขึ้น เลเวลไม่ลดลง และหยุดที่เลเวลสูงสุด', () => {
    let last = 1;
    for (let xp = 0; xp < 100_000; xp += 137) {
      const { level, into, need } = levelOf(xp);
      expect(level).toBeGreaterThanOrEqual(last);
      expect(into).toBeLessThanOrEqual(need);
      last = level;
    }
    expect(levelOf(1e9)).toMatchObject({ level: C.maxLevel, rank: 'ตำนาน' });
    expect(levelOf(1e9).into).toBe(levelOf(1e9).need);
  });

  it('ยศเปลี่ยนตรงเลเวลที่กำหนด', () => {
    for (const [from, name] of C.ranks) {
      expect(rankOf(from)).toBe(name);
      if (from > 1) expect(rankOf(from - 1)).not.toBe(name);
    }
  });

  it('สกินและเอฟเฟกต์เริ่มต้นใช้ได้เลย ที่เหลือปลดตามเลเวล', () => {
    for (const id of ['white', 'black', 'sand', 'orange'] as const) expect(lookLevel({ kind: 'skin', id })).toBe(1);
    expect(lookLevel({ kind: 'effect', id: 'spark' })).toBe(1);
    // ชื่อใน config ต้องมีจริง ไม่อย่างนั้นของชิ้นนั้นจะปลดล็อกตั้งแต่เริ่ม
    for (const id of Object.keys(C.skins)) expect(isSkin(id)).toBe(true);
    for (const id of Object.keys(C.effects)) expect(isEffect(id)).toBe(true);
    expect(REWARDS).toHaveLength(Object.keys(SKINS).length + Object.keys(EFFECTS).length - 5);
    for (const look of REWARDS) expect(lookLevel(look)).toBeLessThanOrEqual(C.maxLevel);
  });

  it('ขึ้นเลเวลแล้วได้ของที่อยู่ระหว่างทางครบ ไม่ได้ซ้ำ', () => {
    let owned = 0;
    for (let level = 1; level < C.maxLevel; level++) owned += newLooks(level, level + 1).length;
    expect(owned).toBe(REWARDS.length);
    expect(newLooks(1, C.maxLevel)).toEqual(REWARDS);
    expect(newLooks(3, 3)).toEqual([]);
  });
});

describe('สถิติ', () => {
  it('จบห้อง: ชนะได้มากกว่าแพ้ และสถิติบวกต่อกัน', () => {
    const lost = addRound(NEW_CAREER, score(), false);
    const won = addRound(NEW_CAREER, score(), true);
    expect(won.xp - lost.xp).toBe(C.xp.win);
    expect(lost).toMatchObject({ rounds: 1, wins: 0, kills: 3, outs: 1, shots: 100, hits: 60, heads: 5, damage: 1500 });
    expect(addRound(won, score(), true)).toMatchObject({ rounds: 2, wins: 2, kills: 6, xp: won.xp * 2 });
  });

  it('ไม่ยิงเลย ไม่ได้ค่าประสบการณ์', () => {
    expect(addRound(NEW_CAREER, score({ kills: 0, damage: 0, shots: 0, hits: 0, heads: 0 }), true)).toMatchObject({ xp: 0, rounds: 1, wins: 1 });
  });

  it('โดรนบุก: เก็บสถิติสูงสุดแยกกัน และไม่ลดลง', () => {
    const run = { waves: 4, score: 5400, downed: 27, shots: 90, hits: 50, heads: 9, damage: 2000 };
    const first = addWaves(NEW_CAREER, run);
    expect(first).toMatchObject({ xp: Math.round(5400 / C.xp.waveScore), runs: 1, bestScore: 5400, bestWave: 4, drones: 27, shots: 90, rounds: 0 });
    expect(addWaves(first, { ...run, waves: 5, score: 1200 })).toMatchObject({ runs: 2, bestScore: 5400, bestWave: 5 });
  });

  it('อ่านที่บันทึกไว้ได้ และทนข้อมูลเสีย', () => {
    const saved = addRound(NEW_CAREER, score(), true);
    expect(parseCareer(JSON.stringify(saved))).toEqual(saved);
    for (const raw of [null, '', '{oops', 'null', '[]', '7']) expect(parseCareer(raw)).toEqual(NEW_CAREER);
    expect(parseCareer('{"xp":-5,"wins":"3","kills":2.5,"shots":1e99,"hits":12,"extra":1}')).toEqual({ ...NEW_CAREER, hits: 12 });
  });

  it('เปอร์เซ็นต์', () => {
    expect(share(1, 3)).toBe('33%');
    expect(share(0, 0)).toBe('-');
  });
});
