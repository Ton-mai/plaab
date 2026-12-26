import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { GUNS } from '../src/core/guns';
import { parseToGuest, parseToHost } from '../src/core/messages';
import { newScore, tidyRules, wantedOf, type Rules } from '../src/core/rules';
import { SKILLS, type SkillId } from '../src/core/skills';
import { game, MINUTE, shotId } from './room';

const { sniper } = GUNS;
const { maxHp } = CONFIG.damage;
const { fill, start, takenShare, times } = CONFIG.skills;
const { ladder, bountyPoints, backMs, safeMs } = CONFIG.room;
const rules = (mode: Rules['mode'], teams = false): Rules => ({ mode, minutes: 5, teams });

/** สองคน คนแรกเกจเต็มแล้ว คนที่สองเลือดเต็ม */
function charged(skill: SkillId) {
  const it = game(2, rules('classic'), [], skill);
  const [a, b] = it.ids as [number, number];
  const now = it.knockOut(a, b, it.t) + backMs + safeMs;
  it.match.tick(now - safeMs);
  it.match.tick(now);
  expect(it.view(a, now).charge).toBe(1);
  expect(it.view(b, now).hp).toBe(maxHp);
  it.match.takeEvents();
  return { ...it, a, b, now };
}

describe('เกจสกิล', () => {
  it('เริ่มมาบางส่วน ยิงโดนได้เต็มส่วน โดนยิงได้น้อยกว่า และไม่เกินเต็ม', () => {
    const { match, ids, view, t, knockOut } = game(2, rules('classic'));
    const [a, b] = ids as [number, number];
    expect(view(a, t).charge).toBe(start);
    match.fire(a, shotId(), b, 'body', t);
    expect(view(a, t).charge).toBeCloseTo(start + sniper.body / fill, 1);
    expect(view(b, t).charge).toBeCloseTo(start + (sniper.body * takenShare) / fill, 1);
    knockOut(a, b, t + 5000);
    expect(view(a, t).charge).toBe(1);
  });

  it('เกจไม่เต็มกดไม่ได้ กดแล้วเกจหมดและทุกคนรู้', () => {
    const { match, ids, t } = game(2, rules('classic'));
    match.cast(ids[0]!, t);
    expect(match.takeEvents()).toEqual([]);
    const full = charged('radar');
    full.match.cast(full.a, full.now);
    full.match.cast(full.a, full.now + 1);
    expect(full.match.takeEvents()).toEqual([{ type: 'skill', by: full.a, skill: 'radar' }]);
    expect(full.view(full.a, full.now)).toMatchObject({ charge: 0, skillInMs: SKILLS.radar.ms });
    expect(full.view(full.a, full.now + SKILLS.radar.ms).skillInMs).toBe(0);
  });
});

describe('ผลของสกิล', () => {
  it('โล่กันได้จนหมดเวลา คนยิงรู้ว่าโดนโล่', () => {
    const { match, view, a, b, now } = charged('shield');
    match.cast(a, now);
    match.takeEvents();
    const { ms } = SKILLS.shield;
    match.fire(b, shotId(), a, 'head', now + ms - 1);
    expect(match.takeEvents()).toEqual([{ type: 'blocked', by: b, target: a }]);
    expect(view(a, now)).toMatchObject({ hp: maxHp, charge: 0 });
    match.fire(b, shotId(), a, 'body', now + ms + sniper.cooldownMs);
    expect(view(a, now).hp).toBe(maxHp - sniper.body);
  });

  it('แรง x2 คิดตามตอนเหนี่ยวไก แม้รู้ทีหลังว่าโดนใคร', () => {
    const { match, view, a, b, now } = charged('surge');
    match.cast(a, now);
    const last = now + SKILLS.surge.ms - 1;
    const late = shotId();
    match.fire(a, late, null, 'body', last);
    match.claim(a, late, b, 'body', last + 500);
    expect(view(b, now).hp).toBe(maxHp - sniper.body * times);
    match.fire(a, shotId(), b, 'body', last + sniper.cooldownMs);
    expect(view(b, now).hp).toBe(maxHp - sniper.body * times - sniper.body);
  });

  it('ออกระหว่างใช้ สกิลหมด', () => {
    const { match, view, knockOut, a, b, now } = charged('surge');
    match.cast(a, now);
    const out = knockOut(b, a, now);
    expect(view(a, out).skillInMs).toBe(0);
  });
});

describe('ไต่ปืน', () => {
  it('ทุกคนเริ่มกระบอกแรก เก็บได้หนึ่งคนขึ้นหนึ่งกระบอก กระสุนเต็ม ครบทุกกระบอกชนะทันที', () => {
    const { match, ids, view, knockOut, t } = game(2, rules('ladder'));
    const [a, b] = ids as [number, number];
    expect([view(a, t).gun, view(b, t).gun]).toEqual([ladder[0], ladder[0]]);
    let now: number = t;
    ladder.forEach((gun, step) => {
      expect(view(a, now).gun).toBe(gun);
      now = knockOut(a, b, now);
      if (step === ladder.length - 1) return;
      expect(match.snapshot(now).phase).toBe('playing');
      now += backMs;
      match.tick(now);
      // คนที่ออกได้ปืนเดิมกลับมา
      expect(view(b, now)).toMatchObject({ gun: ladder[0], hp: maxHp });
      now += safeMs;
    });
    expect(match.snapshot(now)).toMatchObject({ phase: 'lobby', winners: [a] });
    // กลับห้องรอ ได้ปืนที่เลือกไว้คืน
    expect(view(a, now).gun).toBe('sniper');
  });

  it('เดี่ยวและจับเวลาเสมอ', () => {
    expect(tidyRules({ mode: 'ladder', minutes: 0, teams: true })).toMatchObject({ teams: false, minutes: expect.any(Number) });
    expect(tidyRules({ mode: 'ladder', minutes: 0, teams: true }).minutes).toBeGreaterThan(0);
    expect(tidyRules({ mode: 'bounty', minutes: 0, teams: true })).toMatchObject({ teams: true });
    expect(tidyRules({ mode: 'bounty', minutes: 0, teams: true }).minutes).toBeGreaterThan(0);
    expect(tidyRules({ mode: 'classic', minutes: 0, teams: true })).toEqual({ mode: 'classic', minutes: 0, teams: true });
  });
});

describe('ล่าค่าหัว', () => {
  const at = (id: number, points: number) => ({ id, score: { ...newScore(), points } });
  it('คนนำคนเดียวมีค่าหัว เท่ากันอยู่ที่คนเดิม ไม่มีแต้มไม่มีใครโดน', () => {
    expect(wantedOf([at(1, 0), at(2, 0)], null)).toBeNull();
    expect(wantedOf([at(1, 1), at(2, 0)], null)).toBe(1);
    expect(wantedOf([at(1, 1), at(2, 1)], 1)).toBe(1);
    expect(wantedOf([at(1, 1), at(2, 1)], null)).toBeNull();
    expect(wantedOf([at(1, 1), at(2, 3)], 1)).toBe(2);
  });

  it('เก็บคนมีค่าหัวได้แต้มเพิ่ม และค่าหัวย้ายไปคนที่นำ', () => {
    const { match, ids, view, knockOut, t } = game(3, rules('bounty'));
    const [a, b, c] = ids as [number, number, number];
    let now = knockOut(a, b, t);
    expect(match.snapshot(now).wanted).toBe(a);
    match.takeEvents();
    now = knockOut(c, a, now + 1000);
    expect(match.takeEvents().at(-1)).toMatchObject({ type: 'shot', by: c, target: a, hp: 0, points: bountyPoints });
    expect(match.snapshot(now).wanted).toBe(c);
    expect(view(c, now).score).toMatchObject({ kills: 1, points: bountyPoints });
    match.tick(now + backMs);
    match.leave(c);
    expect(match.snapshot(now).wanted).toBe(a);
    match.tick(t + 5 * MINUTE);
    expect(match.snapshot(0)).toMatchObject({ phase: 'lobby', wanted: null, winners: [a] });
  });
});

describe('ข้อความของสกิลและโหมด', () => {
  const pass = (raw: unknown) => JSON.parse(JSON.stringify(raw)) as unknown;
  it('รับเฉพาะค่าที่รู้จัก', () => {
    expect(parseToHost({ type: 'skill', skill: 'radar', extra: 1 })).toEqual({ type: 'skill', skill: 'radar' });
    expect(parseToHost({ type: 'skill', skill: 'toString' })).toBeNull();
    expect(parseToHost({ type: 'level', level: 12 })).toEqual({ type: 'level', level: 12 });
    expect(parseToHost({ type: 'level', level: -1 })).toBeNull();
    expect(parseToHost({ type: 'cast' })).toEqual({ type: 'cast' });
    for (const event of [{ type: 'skill', by: 1, skill: 'surge' }, { type: 'blocked', by: 1, target: 2 }]) expect(parseToGuest({ type: 'event', event })).toEqual({ type: 'event', event });
    expect(parseToGuest({ type: 'event', event: { type: 'skill', by: 1, skill: 'nuke' } })).toBeNull();
  });
  it('สถานะห้องระหว่างใช้สกิลส่งต่อได้ครบทุกช่อง', () => {
    const { match, a, now } = charged('shield');
    match.setLevel(a, 7);
    match.cast(a, now);
    const state = match.snapshot(now + 1234);
    expect(parseToGuest(pass({ type: 'state', state }))).toEqual({ type: 'state', state });
    const bad = (change: object) => parseToGuest(pass({ type: 'state', state: { ...state, players: [{ ...state.players[0], ...change }] } }));
    for (const change of [{ skill: 'x' }, { charge: 2 }, { skillInMs: 1e6 }, { level: 'max' }]) expect(bad(change)).toBeNull();
    expect(parseToGuest(pass({ type: 'state', state: { ...state, rules: { ...state.rules, mode: 'x' } } }))).toBeNull();
  });
});
