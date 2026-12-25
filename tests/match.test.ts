import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { GUNS } from '../src/core/guns';
import { cleanName, Match } from '../src/core/match';
import { parseToGuest, parseToHost } from '../src/core/messages';
import { cleanCode, newRoomCode } from '../src/core/room-code';

const { countdownMs, returnMs, lobbyReturnMs, claimMs } = CONFIG.room;
const GUN = GUNS.laser;
const GAP = GUN.cooldownMs;
/** เน็ตกระตุกแล้วนัดมาถึงพร้อมกันได้กี่นัด */
const BURST = Math.floor(CONFIG.room.slackMs / GAP) + 1;
const { body, head } = GUN;
const { maxHp } = CONFIG.damage;

function room(count: number): { match: Match; ids: number[] } {
  const match = new Match();
  const ids = Array.from({ length: count }, (_, i) => {
    const r = match.join(`t${i}`, `คน${i}`, 0);
    if ('refused' in r) throw new Error(r.refused);
    match.setCompass(r.id, true);
    match.setGun(r.id, 'laser');
    return r.id;
  });
  return { match, ids };
}
const allReady = (m: Match, ids: number[], now: number) => {
  ids.forEach((id) => m.ready(id, 'loading', now));
};
/** เลขนัดไม่ซ้ำ */
let shot = 0;
function playing(count: number) {
  const r = room(count);
  expect(r.match.start(0)).toBe(true);
  allReady(r.match, r.ids, 0);
  r.match.tick(countdownMs);
  return { ...r, t: countdownMs };
}
/** ยิงหัวจนออก คืนเวลาหลังนัดสุดท้าย */
function knockOut(m: Match, by: number, target: number, from: number): number {
  let now = from;
  while (hp(m, target)! > 0 && m.snapshot(now).phase === 'playing') {
    for (let i = 0; i < GUN.magazine; i++) m.fire(by, ++shot, target, 'head', (now += GAP));
    m.reload(by, now);
    now += GUN.reloadMs;
  }
  return now;
}
const hp = (m: Match, id: number) => m.snapshot(0).players.find((p) => p.id === id)?.hp;

describe('ห้องรอ', () => {
  it('เข้าได้ไม่เกินสี่คน และชื่อไม่ซ้ำ', () => {
    const { match } = room(3);
    const again = match.join('x', 'คน0', 0);
    expect(match.snapshot(0).players.map((p) => p.name)).toEqual(['คน0', 'คน1', 'คน2', 'คน0 4']);
    expect(again).toEqual({ id: 4 });
    expect(match.join('y', 'ห้า', 0)).toEqual({ refused: 'full' });
  });

  it('ต้องมีสองคนขึ้นไป และมีเซนเซอร์บอกทิศครบทุกเครื่อง', () => {
    expect(room(1).match.startProblem()).toBe('few');
    expect(room(2).match.startProblem()).toBeNull();
    for (const count of [2, 3]) {
      const { match, ids } = room(count);
      match.setCompass(ids[1]!, false);
      expect(match.startProblem()).toBe('compass');
      expect(match.start(0)).toBe(false);
      match.setCompass(ids[1]!, true);
      expect(match.startProblem()).toBeNull();
    }
  });

  it('หลุดในห้องรอนานเกินไปถูกเอาออก', () => {
    const { match, ids } = room(2);
    match.setOffline(ids[1]!, 0);
    expect(match.tick(lobbyReturnMs - 1)).toBe(false);
    expect(match.tick(lobbyReturnMs)).toBe(true);
    expect(match.snapshot(0).players).toHaveLength(1);
  });
});

describe('รอทุกเครื่องพร้อม', () => {
  const { readyMs } = CONFIG.room;
  it('ยังไม่นับถอยหลังจนกว่ากล้องของทุกคนจะเปิด', () => {
    const { match, ids } = room(2);
    match.start(0);
    match.ready(ids[0]!, 'loading', 100);
    match.tick(countdownMs + 1000);
    expect(match.snapshot(0)).toMatchObject({ phase: 'loading', startsInMs: 0 });
    match.fire(ids[0]!, ++shot, ids[1]!, 'head', countdownMs + 1000);
    expect(hp(match, ids[1]!)).toBe(CONFIG.damage.maxHp);
    match.ready(ids[1]!, 'loading', 9000);
    expect(match.snapshot(9000)).toMatchObject({ phase: 'countdown', startsInMs: countdownMs });
  });
  it('ไม่รอคนที่หลุด และไม่รอเกินเวลา', () => {
    const a = room(2);
    a.match.start(0);
    a.match.ready(a.ids[0]!, 'loading', 0);
    a.match.setOffline(a.ids[1]!, 10);
    expect(a.match.tick(20)).toBe(true);
    expect(a.match.snapshot(20).phase).toBe('countdown');
    const b = room(2);
    b.match.start(0);
    expect(b.match.tick(readyMs - 1)).toBe(false);
    expect(b.match.tick(readyMs)).toBe(true);
  });
  it('รอบใหม่ต้องรอพร้อมใหม่ และคนอื่นออกหมดก็กลับห้องรอ', () => {
    const { match, ids } = playing(2);
    match.leave(ids[1]!);
    const fresh = match.join('ใหม่', 'ใหม่', 0) as { id: number };
    match.setCompass(fresh.id, true);
    match.start(0);
    expect(match.snapshot(0).players.every((p) => !p.ready)).toBe(true);
    match.leave(ids[0]!);
    expect(match.snapshot(0)).toMatchObject({ phase: 'lobby', winners: null });
  });
});

describe('ยิงแล้วเพิ่งรู้ว่าโดนใคร', () => {
  it('แจ้งทีหลังได้ครั้งเดียว และเสียกระสุนนัดเดียว', () => {
    const { match, ids, t } = playing(3);
    const [a, b] = ids as [number, number];
    match.fire(a, 500, null, 'body', t);
    match.claim(a, 500, b, 'head', t + 600);
    match.claim(a, 500, b, 'head', t + 610);
    expect(hp(match, b)).toBe(maxHp - head);
    expect(match.takeEvents()).toHaveLength(1);
  });
  it('ช้าเกินไป หรือไม่เคยยิงนัดนั้น ไม่นับ', () => {
    const { match, ids, t } = playing(3);
    const [a, b] = ids as [number, number];
    match.fire(a, 501, null, 'body', t);
    match.claim(a, 501, b, 'head', t + claimMs + 1);
    match.claim(a, 999, b, 'head', t);
    match.fire(a, 502, b, 'body', t + GAP);
    match.claim(a, 502, b, 'body', t + GAP + 1);
    expect(hp(match, b)).toBe(maxHp - body);
  });
  it('นัดที่คูลดาวน์ไม่ผ่าน แจ้งทีหลังก็ไม่นับ', () => {
    const { match, ids, t } = playing(3);
    const [a, b] = ids as [number, number];
    for (let i = 0; i < BURST; i++) match.fire(a, ++shot, null, 'body', t);
    match.fire(a, 504, null, 'body', t + 1);
    match.claim(a, 504, b, 'body', t + 2);
    expect(hp(match, b)).toBe(maxHp);
  });
});

describe('ระหว่างเล่น', () => {
  it('ยิงก่อนนับถอยหลังจบไม่นับ', () => {
    const { match, ids } = room(2);
    match.start(0);
    allReady(match, ids, 0);
    match.fire(ids[0]!, ++shot, ids[1]!, 'body', countdownMs - 1);
    expect(match.takeEvents()).toEqual([{ type: 'rejected', by: ids[0], ammo: GUN.magazine }]);
    expect(hp(match, ids[1]!)).toBe(maxHp);
  });

  it('โดนหัวลดมากกว่าโดนตัว พลาดไม่ลดแต่เสียกระสุน', () => {
    const { match, ids, t } = playing(2);
    const [a, b] = ids as [number, number];
    match.fire(a, ++shot, b, 'body', t);
    match.fire(a, ++shot, b, 'head', t + GAP);
    match.fire(a, ++shot, null, 'body', t + GAP * 2);
    expect(hp(match, b)).toBe(maxHp - body - head);
    expect(match.takeEvents()).toHaveLength(2);
    for (let i = 1; i < BURST; i++) match.fire(a, ++shot, null, 'body', t + GAP * 2);
    match.fire(a, ++shot, b, 'body', t + GAP * 2 + 1);
    expect(match.takeEvents()).toEqual([{ type: 'rejected', by: a, ammo: GUN.magazine - 2 - BURST }]);
    expect(hp(match, b)).toBe(maxHp - body - head);
  });

  it('คูลดาวน์และกระสุนตัดสินที่เจ้าของห้อง ยอมให้เน็ตแกว่งเล็กน้อย', () => {
    const { match, ids, t } = playing(2);
    const [a, b] = ids as [number, number];
    for (let i = 0; i < BURST; i++) match.fire(a, ++shot, null, 'body', t);
    match.fire(a, ++shot, b, 'body', t + GAP * BURST - CONFIG.room.slackMs);
    expect(hp(match, b)).toBe(maxHp - body);
    match.fire(a, ++shot, b, 'body', t + GAP * BURST - CONFIG.room.slackMs + 1);
    expect(hp(match, b)).toBe(maxHp - body);
    let now = t + GAP * BURST;
    for (let i = 0; i < GUN.magazine; i++) match.fire(a, ++shot, null, 'body', (now += GAP));
    match.takeEvents();
    match.fire(a, ++shot, b, 'body', (now += GAP));
    expect(match.takeEvents()).toEqual([{ type: 'rejected', by: a, ammo: 0 }]);
    match.reload(a, now);
    match.fire(a, ++shot, b, 'body', now + GUN.reloadMs);
    expect(hp(match, b)).toBe(maxHp - body * 2);
  });

  it('เน็ตแกว่งแล้วนัดมาถึงเป็นกระจุกยังนับ แต่ยิงต่อเนื่องถี่กว่าปืนจริงไม่ได้', () => {
    const { match, ids, t } = playing(2);
    const a = ids[0]!;
    // นัดที่สองมาช้า นัดที่สามจึงตามมาติด ๆ
    for (const at of [0, GAP + 120, GAP * 2]) match.fire(a, ++shot, null, 'body', t + at);
    expect(match.takeEvents()).toEqual([]);
    for (let at = GAP * 2; at < GAP * 2 + 2000; at += 40) match.fire(a, ++shot, null, 'body', t + at);
    const refused = match.takeEvents().length;
    expect(refused).toBeGreaterThan(0);
    expect(50 - refused).toBeLessThanOrEqual(Math.ceil((2000 + CONFIG.room.slackMs) / GAP));
  });

  it('ปืนแต่ละกระบอกใช้กระสุนและดาเมจของตัวเอง เปลี่ยนได้เฉพาะในห้องรอ', () => {
    const { match, ids } = room(2);
    const [a, b] = ids as [number, number];
    match.setGun(a, 'sniper');
    match.start(0);
    allReady(match, ids, 0);
    match.tick(countdownMs);
    match.setGun(a, 'smg');
    expect(match.snapshot(0).players.map((p) => p.gun)).toEqual(['sniper', 'laser']);
    match.fire(a, ++shot, b, 'head', countdownMs);
    match.fire(b, ++shot, a, 'body', countdownMs);
    expect([hp(match, b), hp(match, a)]).toEqual([maxHp - GUNS.sniper.head, maxHp - body]);
    match.takeEvents();
    match.fire(a, ++shot, b, 'head', countdownMs + GAP);
    expect(match.takeEvents()).toEqual([{ type: 'rejected', by: a, ammo: GUNS.sniper.magazine - 1 }]);
  });

  it('ยิงตัวเอง คนที่ออกแล้ว หรือ id มั่ว ไม่มีผล', () => {
    const { match, ids, t } = playing(3);
    const [a, b] = ids as [number, number, number];
    let now = knockOut(match, a, b, t);
    expect(hp(match, b)).toBe(0);
    match.takeEvents();
    for (const id of [a, b, 99]) match.fire(a, ++shot, id, 'head', (now += GAP));
    expect(match.takeEvents()).toEqual([]);
    match.fire(b, ++shot, a, 'head', now);
    expect(hp(match, a)).toBe(maxHp);
  });

  it('คนสุดท้ายที่รอดชนะ กลับห้องรอ แล้วเริ่มใหม่เลือดเต็ม', () => {
    const { match, ids, t } = playing(3);
    const [a, b, c] = ids as [number, number, number];
    let now = knockOut(match, c, a, t);
    expect(match.snapshot(now).phase).toBe('playing');
    now = knockOut(match, c, b, now);
    expect(match.snapshot(now)).toMatchObject({ phase: 'lobby', winners: [c], round: 1 });
    expect(match.start(now)).toBe(true);
    expect(match.snapshot(now)).toMatchObject({ phase: 'loading', winners: null, round: 2 });
    expect(match.snapshot(now).players.every((p) => p.hp === maxHp)).toBe(true);
  });

  it('คนใหม่เข้ากลางเกมไม่ได้ คนเดิมกลับมาได้พร้อมเลือดเดิม', () => {
    const { match, ids, t } = playing(2);
    const [a, b] = ids as [number, number];
    match.fire(a, ++shot, b, 'body', t);
    match.setOffline(b, t);
    expect(match.join('new', 'ใหม่', t)).toEqual({ refused: 'playing' });
    match.tick(t + returnMs - 1);
    expect(match.join('t1', 'อะไรก็ได้', t + returnMs - 1)).toEqual({ id: b });
    expect(hp(match, b)).toBe(maxHp - body);
    expect(match.tick(t + returnMs * 2)).toBe(false);
  });

  it('หลุดเกินเวลา หรือกดออก นับว่าแพ้', () => {
    const lost = playing(2);
    lost.match.setOffline(lost.ids[1]!, lost.t);
    lost.match.tick(lost.t + returnMs);
    expect(lost.match.snapshot(0)).toMatchObject({ phase: 'lobby', winners: [lost.ids[0]] });
    const quit = playing(3);
    quit.match.leave(quit.ids[0]!);
    expect(quit.match.snapshot(0).phase).toBe('playing');
    quit.match.leave(quit.ids[1]!);
    expect(quit.match.snapshot(0)).toMatchObject({ phase: 'lobby', winners: [quit.ids[2]] });
    expect(quit.match.snapshot(0).players).toHaveLength(1);
  });
});

describe('ข้อความระหว่างเครื่อง', () => {
  it('ข้อความจริงผ่านครบ', () => {
    const { match, ids, t } = playing(2);
    match.fire(ids[0]!, ++shot, ids[1]!, 'head', t);
    const wire = (v: unknown) => JSON.parse(JSON.stringify(v));
    const state = match.snapshot(t);
    expect(parseToGuest(wire({ type: 'state', state }))).toEqual({ type: 'state', state });
    for (const event of match.takeEvents()) expect(parseToGuest(wire({ type: 'event', event }))).toEqual({ type: 'event', event });
    expect(parseToHost(wire({ type: 'fire', shot: 1, target: null, zone: 'body' }))).not.toBeNull();
    expect(parseToHost(wire({ type: 'gun', gun: 'smg' }))).toEqual({ type: 'gun', gun: 'smg' });
    expect(parseToHost(wire({ type: 'team', team: 1 }))).toEqual({ type: 'team', team: 1 });
    expect(parseToHost(wire({ type: 'heal' }))).toEqual({ type: 'heal' });
    expect(parseToGuest(wire({ type: 'event', event: { type: 'healed', by: 1, amount: 150 } }))).toEqual({ type: 'event', event: { type: 'healed', by: 1, amount: 150 } });
  });

  it('ข้อความผิดรูปแบบถูกทิ้ง', () => {
    for (const bad of [
      null, 'x', [], {}, { type: 'nope' },
      { type: 'fire', shot: 1, target: '1', zone: 'body' }, { type: 'fire', shot: 1, target: 1, zone: 'leg' }, { type: 'fire', shot: 1, target: -1, zone: 'head' }, { type: 'fire', target: 1, zone: 'head' },
      { type: 'ready', phase: 'x' }, { type: 'gun', gun: 'bazooka' }, { type: 'team', team: 2 }, { type: 'team', team: '0' }, { type: 'gun', gun: 'toString' }, { type: 'compass', works: 1 }, { type: 'claim', shot: 1, target: null, zone: 'head' }, { type: 'hello', version: 1, token: '', name: 'a' }, { type: 'hello', version: 1, token: 't', name: 'ก'.repeat(500) },
    ]) expect(parseToHost(bad)).toBeNull();
    const state = room(2).match.snapshot(0);
    for (const bad of [
      { ...state, phase: 'x' }, { ...state, players: [{}] }, { ...state, players: Array(9).fill(state.players[0]) }, { ...state, startsInMs: 1e9 }, { ...state, winners: 'me' }, { ...state, winners: ['1'] }, { ...state, rules: { minutes: 4, teams: false } }, { ...state, endsInMs: 1e9 }, { ...state, teamKills: [1] }, { ...state, players: [{ ...state.players[0], team: 2 }] }, { ...state, players: [{ ...state.players[0], backInMs: 1e6 }] }, { ...state, players: [{ ...state.players[0], score: { kills: 1 } }] }, { ...state, players: [{ ...state.players[0], gun: 'x' }] },
    ]) expect(parseToGuest({ type: 'state', state: bad })).toBeNull();
    expect(parseToGuest({ type: 'event', event: { type: 'rejected', by: 1, ammo: 999 } })).toBeNull();
  });

  it('เซนเซอร์: ตัวเลขจริงผ่าน ค่าเพี้ยนถูกทิ้ง', () => {
    const sense = { yaw: -1.2, north: 0.5, zero: 77, halfFov: 0.57, walking: 0.4, sees: [{ bearing: 2.1, range: 3.4 }, { bearing: -1, range: 1.2, id: 3 }] };
    expect(parseToHost({ type: 'sense', sense: { ...sense, extra: 'x' } })).toEqual({ type: 'sense', sense });
    expect(parseToGuest({ type: 'sense', id: 2, sense: { ...sense, yaw: null, north: null, walking: null } })).toEqual({ type: 'sense', id: 2, sense: { ...sense, yaw: null, north: null, walking: null } });
    for (const bad of [
      { ...sense, yaw: NaN }, { ...sense, yaw: '1' }, { ...sense, north: 99 }, { ...sense, zero: undefined }, { ...sense, walking: 2 }, { ...sense, halfFov: -1 }, { ...sense, sees: [{ bearing: 1, range: 0 }] }, { ...sense, sees: [{ bearing: 1, range: 2, id: 'x' }] }, { ...sense, sees: Array(9).fill(sense.sees[0]) },
    ]) expect(parseToHost({ type: 'sense', sense: bad })).toBeNull();
  });

  it('ชื่อถูกตัดความยาวและอักขระแปลก แต่สระไทยอยู่ครบ', () => {
    expect(cleanName('  ป๊อป\n\u202e\u0000  ใจดี ')).toBe('ป๊อป ใจดี');
    expect([...cleanName('ก'.repeat(40))]).toHaveLength(CONFIG.room.maxNameLength);
  });
});

describe('รหัสห้อง', () => {
  it('สี่ตัว ไม่มีตัวที่อ่านสับสน และแก้ที่พิมพ์มาให้', () => {
    for (let i = 0; i < 50; i++) expect(newRoomCode()).toMatch(/^[A-HJKMNP-Z]{4}$/);
    expect(cleanCode(' ab-c1dxy')).toBe('ABCD');
  });
});
