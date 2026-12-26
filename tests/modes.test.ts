import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { GUNS } from '../src/core/guns';
import { Match } from '../src/core/match';
import { parseToGuest } from '../src/core/messages';
import { leader, newScore, smallerTeam, type Rules, type Team } from '../src/core/rules';
import { game, MINUTE, shotId } from './room';

const { backMs, safeMs, kit, returnMs } = CONFIG.room;
const { maxHp } = CONFIG.damage;
const { sniper } = GUNS;

describe('แบบจับเวลา', () => {
  const timed: Rules = { mode: 'classic', minutes: 3, teams: false };

  it('เลือดหมดแล้วเกิดใหม่เลือดเต็ม กระสุนเต็ม ไม่จบเกม', () => {
    const { match, ids, view, t } = game(2, timed);
    const [a, b] = ids as [number, number];
    match.fire(b, shotId(), null, 'body', t);
    const out = t + sniper.cooldownMs;
    match.fire(a, shotId(), b, 'head', t);
    match.fire(a, shotId(), b, 'head', out);
    expect(view(b, out)).toMatchObject({ hp: 0, backInMs: backMs });
    expect(match.snapshot(out).phase).toBe('playing');
    match.fire(b, shotId(), a, 'head', out + 10);
    expect(view(a, out).hp).toBe(maxHp);
    expect(match.tick(out + backMs - 1)).toBe(false);
    expect(match.tick(out + backMs)).toBe(true);
    expect(view(b, out + backMs)).toMatchObject({ hp: maxHp, backInMs: 0, safeInMs: safeMs });
    match.takeEvents();
    // กระสุนเต็มแม็กแล้ว ยิงได้ครบโดยไม่ต้องรีโหลด
    for (let i = 1; i <= sniper.magazine; i++) match.fire(b, shotId(), null, 'body', out + backMs + i * sniper.cooldownMs);
    expect(match.takeEvents()).toEqual([]);
  });

  it('เพิ่งเกิดยังยิงไม่เข้า จนหมดเวลากันหรือเริ่มยิงเอง', () => {
    const { match, ids, view, knockOut, t } = game(3, timed);
    const [a, b, c] = ids as [number, number, number];
    knockOut(a, b, t);
    const back = t + MINUTE;
    match.tick(back);
    match.fire(a, shotId(), b, 'body', back + safeMs - 1);
    expect(view(b, back).hp).toBe(maxHp);
    match.fire(a, shotId(), b, 'body', back + safeMs + sniper.cooldownMs);
    expect(view(b, back).hp).toBe(maxHp - sniper.body);
    knockOut(a, c, back + 5000);
    const again = back + MINUTE;
    match.tick(again);
    match.fire(c, shotId(), null, 'body', again + 10);
    match.fire(a, shotId(), c, 'body', again + 20);
    expect(view(c, again).hp).toBe(maxHp - sniper.body);
  });

  it('หมดเวลา คนที่เก็บได้มากสุดชนะ เท่ากันดูดาเมจ เท่ากันหมดคือเสมอ', () => {
    const one = game(3, timed);
    const [a, , c] = one.ids as [number, number, number];
    one.knockOut(c, a, one.t);
    const end = one.t + 3 * MINUTE;
    expect(one.match.snapshot(end - 1000).endsInMs).toBe(1000);
    expect(one.match.tick(end)).toBe(true);
    expect(one.match.snapshot(end)).toMatchObject({ phase: 'lobby', winners: [c], endsInMs: 0 });

    const two = game(2, timed);
    two.match.fire(two.ids[1]!, shotId(), two.ids[0]!, 'body', two.t);
    two.match.tick(two.t + 3 * MINUTE);
    expect(two.match.snapshot(0).winners).toEqual([two.ids[1]]);

    const three = game(2, timed);
    three.match.tick(three.t + 3 * MINUTE);
    expect(three.match.snapshot(0).winners).toEqual([]);
  });

  it('คนที่ออกจากห้องไม่เกิดใหม่ ไม่ชนะ และเหลือคนเดียวก็จบ', () => {
    const { match, ids, view, knockOut, t } = game(3, timed);
    const [a, b, c] = ids as [number, number, number];
    const now = knockOut(a, b, t);
    match.leave(a);
    match.tick(now + backMs * 2);
    expect(view(a, now)).toMatchObject({ hp: 0, backInMs: 0 });
    expect(match.snapshot(now).phase).toBe('playing');
    match.setOffline(b, now);
    match.tick(now + returnMs);
    expect(match.snapshot(now)).toMatchObject({ phase: 'lobby', winners: [c] });
  });
});

describe('เล่นเป็นทีม', () => {
  it('คนเข้าใหม่ไปทีมที่คนน้อยกว่า และต้องมีคนทั้งสองทีม', () => {
    expect(smallerTeam([])).toBe(0);
    expect(smallerTeam([{ team: 0 }])).toBe(1);
    expect(smallerTeam([{ team: 1 }])).toBe(0);
    const match = new Match();
    const ids = [0, 1, 2, 3].map((i) => (match.join(`t${i}`, 'x', 0) as { id: number }).id);
    expect(match.snapshot(0).players.map((p) => p.team)).toEqual([0, 1, 0, 1]);
    for (const id of ids) {
      match.setCompass(id, true);
      match.setTeam(id, 0);
    }
    expect(match.startProblem()).toBeNull();
    match.setRules({ mode: 'classic', minutes: 3, teams: true });
    expect(match.startProblem()).toBe('teams');
    match.setTeam(ids[3]!, 1);
    expect(match.start(0)).toBe(true);
    match.setRules({ mode: 'classic', minutes: 0, teams: false });
    match.setTeam(ids[3]!, 0);
    expect(match.snapshot(0)).toMatchObject({ rules: { mode: 'classic', minutes: 3, teams: true }, players: [{}, {}, {}, { team: 1 }] });
  });

  it('ยิงเพื่อนร่วมทีมไม่เข้า ชีวิตเดียวจบเมื่อทีมหนึ่งออกหมด คนที่ออกแล้วก็ชนะด้วย', () => {
    const { match, ids, view, knockOut, t } = game(4, { mode: 'classic', minutes: 0, teams: true }, [0, 0, 1, 1]);
    const [a, b, c, d] = ids as [number, number, number, number];
    match.fire(a, shotId(), b, 'head', t);
    expect(view(b, t).hp).toBe(maxHp);
    let now = knockOut(c, a, t + 1000);
    now = knockOut(b, c, now);
    expect(match.snapshot(now).phase).toBe('playing');
    match.tick(now + backMs * 2);
    expect(view(a, now).hp).toBe(0);
    now = knockOut(b, d, now);
    expect(match.snapshot(now)).toMatchObject({ phase: 'lobby', winners: [a, b], teamKills: [2, 1] });
  });

  it('จับเวลา รวมแต้มทั้งทีม แต้มของคนที่ออกไปยังอยู่', () => {
    const { match, ids, knockOut, t } = game(4, { mode: 'classic', minutes: 3, teams: true }, [0, 0, 1, 1]);
    const [a, b, c] = ids as [number, number, number, number];
    knockOut(a, c, t);
    match.leave(a);
    match.tick(t + 3 * MINUTE);
    expect(match.snapshot(0)).toMatchObject({ winners: [b], teamKills: [1, 0] });
  });

  it('ทีมหนึ่งออกจากห้องหมด อีกทีมชนะ', () => {
    const { match, ids } = game(3, { mode: 'classic', minutes: 3, teams: true }, [0, 1, 1]);
    match.leave(ids[0]!);
    expect(match.snapshot(0)).toMatchObject({ phase: 'lobby', winners: [ids[1], ids[2]] });
  });

  it('leader นับแต้มก่อนดาเมจ', () => {
    const one = (id: number, team: Team, kills: number, damage: number) => ({ id, team, score: { ...newScore(), points: kills, damage } });
    const players = [one(1, 0, 2, 100), one(2, 1, 1, 900), one(3, 1, 1, 0)];
    expect(leader(players, { mode: 'classic', minutes: 3, teams: false })).toBe(1);
    expect(leader(players, { mode: 'classic', minutes: 3, teams: true })).toBe(-2);
    expect(leader([], { mode: 'classic', minutes: 3, teams: false })).toBeNull();
  });
});

describe('กล่องยา', () => {
  it('มาเมื่อเลือดน้อย เก็บได้ครั้งเดียว แล้วต้องรอใบใหม่', () => {
    const { match, ids, view, t } = game(2, { mode: 'classic', minutes: 3, teams: false });
    const [a, b] = ids as [number, number];
    match.heal(b, t);
    match.fire(a, shotId(), b, 'body', t);
    match.tick(t + 10);
    expect(view(b, t).kit).toBe(false);
    let now = t + sniper.cooldownMs;
    match.fire(a, shotId(), b, 'body', now);
    expect(match.tick(now + 1)).toBe(true);
    const low = maxHp - sniper.body * 2;
    expect(view(b, now)).toMatchObject({ hp: low, kit: true });
    match.takeEvents();
    match.fire(b, shotId(), null, 'body', now + 5);
    match.heal(b, now + 5);
    match.heal(b, now + 6);
    expect(match.takeEvents()).toEqual([{ type: 'healed', by: b, amount: kit.heal }]);
    expect(view(b, now)).toMatchObject({ hp: low + kit.heal, kit: false, score: { shots: 0 } });
    now += sniper.cooldownMs;
    match.fire(a, shotId(), b, 'body', now);
    expect(view(b, now).hp).toBeLessThanOrEqual(kit.below);
    match.tick(now + 1);
    expect(view(b, now).kit).toBe(false);
    match.tick(now + kit.everyMs);
    expect(view(b, now).kit).toBe(true);
  });

  it('ออกแล้วกล่องหาย', () => {
    const { match, ids, view, knockOut, t } = game(2, { mode: 'classic', minutes: 3, teams: false });
    const [a, b] = ids as [number, number];
    const now = knockOut(a, b, t);
    expect(view(b, now)).toMatchObject({ hp: 0, kit: false });
    match.heal(b, now);
    expect(view(b, now).hp).toBe(0);
  });
});

describe('สถิติ', () => {
  it('นับนัด โดน หัว ดาเมจจริง และเก็บใครไปบ้าง', () => {
    const { match, ids, view, t } = game(3, { mode: 'classic', minutes: 3, teams: false });
    const [a, b] = ids as [number, number];
    const gap = sniper.cooldownMs;
    match.fire(a, shotId(), null, 'body', t);
    match.fire(a, shotId(), b, 'body', t + gap);
    match.fire(a, shotId(), b, 'head', t + gap * 2);
    match.fire(a, shotId(), b, 'body', t + gap * 3);
    // เลือดเหลือน้อยกว่าดาเมจ นับเท่าที่ลดจริง
    expect(view(b, t).hp).toBe(0);
    expect(view(a, t).score).toEqual({ kills: 1, outs: 0, points: 1, shots: 4, hits: 3, heads: 1, damage: maxHp, took: [[b, 1]] });
    expect(view(b, t).score).toMatchObject({ kills: 0, outs: 1 });
    const state = match.snapshot(t + gap * 3 + 7);
    expect(parseToGuest(JSON.parse(JSON.stringify({ type: 'state', state })))).toEqual({ type: 'state', state });
    // รอบใหม่เริ่มนับใหม่
    match.tick(t + 3 * MINUTE);
    expect(view(a, 0).score.kills).toBe(1);
    match.start(t + 4 * MINUTE);
    expect(view(a, 0).score).toEqual(newScore());
  });

  it('รู้ทีหลังว่าโดนใคร บอกด้วยว่าเหนี่ยวไกไปนานเท่าไร', () => {
    const { match, ids, t } = game(2, { mode: 'classic', minutes: 3, teams: false });
    const [a, b] = ids as [number, number];
    match.fire(a, 900, null, 'body', t);
    match.claim(a, 900, b, 'body', t + 640);
    expect(match.takeEvents()).toMatchObject([{ type: 'shot', agoMs: 640 }]);
  });
});
