import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { cleanName, Match } from '../src/core/match';
import { parseToGuest, parseToHost } from '../src/core/messages';
import { cleanCode, newRoomCode } from '../src/core/room-code';

const { countdownMs, returnMs, lobbyReturnMs } = CONFIG.room;
const GAP = CONFIG.weapon.cooldownMs;

function room(count: number): { match: Match; ids: number[] } {
  const match = new Match();
  const ids = Array.from({ length: count }, (_, i) => {
    const r = match.join(`t${i}`, `คน${i}`, 0);
    if ('refused' in r) throw new Error(r.refused);
    return r.id;
  });
  return { match, ids };
}
const allReady = (m: Match, ids: number[], now: number) => ids.forEach((id) => m.ready(id, now));
function playing(count: number) {
  const r = room(count);
  (['red', 'blue', 'white', 'black'] as const).slice(0, count).forEach((s, i) => r.match.setShirt(r.ids[i]!, s));
  expect(r.match.start(0)).toBe(true);
  allReady(r.match, r.ids, 0);
  r.match.tick(countdownMs);
  return { ...r, t: countdownMs };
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

  it('สองคนเริ่มได้เลย สามคนต้องเลือกสีเสื้อครบก่อน', () => {
    expect(room(1).match.startProblem()).toBe('few');
    expect(room(2).match.startProblem()).toBeNull();
    const { match, ids } = room(3);
    expect(match.startProblem()).toBe('shirts');
    expect(match.start(0)).toBe(false);
    ids.forEach((id) => match.setShirt(id, 'red'));
    expect(match.startProblem()).toBeNull();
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
    match.ready(ids[0]!, 100);
    match.tick(countdownMs + 1000);
    expect(match.snapshot(0)).toMatchObject({ phase: 'loading', startsInMs: 0 });
    match.fire(ids[0]!, ids[1]!, 'head', countdownMs + 1000);
    expect(hp(match, ids[1]!)).toBe(CONFIG.damage.maxHp);
    match.ready(ids[1]!, 9000);
    expect(match.snapshot(9000)).toMatchObject({ phase: 'countdown', startsInMs: countdownMs });
  });
  it('ไม่รอคนที่หลุด และไม่รอเกินเวลา', () => {
    const a = room(2);
    a.match.start(0);
    a.match.ready(a.ids[0]!, 0);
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
    match.join('ใหม่', 'ใหม่', 0);
    match.start(0);
    expect(match.snapshot(0).players.every((p) => !p.ready)).toBe(true);
    match.leave(ids[0]!);
    expect(match.snapshot(0)).toMatchObject({ phase: 'lobby', winner: null });
  });
});

describe('ระหว่างเล่น', () => {
  it('ยิงก่อนนับถอยหลังจบไม่นับ', () => {
    const { match, ids } = room(2);
    match.start(0);
    allReady(match, ids, 0);
    match.fire(ids[0]!, ids[1]!, 'body', countdownMs - 1);
    expect(match.takeEvents()).toEqual([{ type: 'rejected', by: ids[0], ammo: CONFIG.weapon.magazine }]);
    expect(hp(match, ids[1]!)).toBe(100);
  });

  it('โดนตัวลด 20 โดนหัวลด 34 พลาดไม่ลดแต่เสียกระสุน', () => {
    const { match, ids, t } = playing(2);
    const [a, b] = ids as [number, number];
    match.fire(a, b, 'body', t);
    match.fire(a, b, 'head', t + GAP);
    match.fire(a, null, 'body', t + GAP * 2);
    expect(hp(match, b)).toBe(46);
    expect(match.takeEvents()).toHaveLength(2);
    match.fire(a, b, 'body', t + GAP * 2 + 1);
    expect(match.takeEvents()).toEqual([{ type: 'rejected', by: a, ammo: CONFIG.weapon.magazine - 3 }]);
  });

  it('คูลดาวน์และกระสุนตัดสินที่เจ้าของห้อง ยอมให้เน็ตแกว่งเล็กน้อย', () => {
    const { match, ids, t } = playing(2);
    const [a, b] = ids as [number, number];
    match.fire(a, null, 'body', t);
    match.fire(a, b, 'body', t + GAP - CONFIG.room.slackMs);
    expect(hp(match, b)).toBe(80);
    match.fire(a, b, 'body', t + GAP);
    expect(hp(match, b)).toBe(80);
    let now = t + GAP;
    for (let i = 0; i < CONFIG.weapon.magazine; i++) match.fire(a, null, 'body', (now += GAP));
    match.takeEvents();
    match.fire(a, b, 'body', (now += GAP));
    expect(match.takeEvents()).toEqual([{ type: 'rejected', by: a, ammo: 0 }]);
    match.reload(a, now);
    match.fire(a, b, 'body', now + CONFIG.weapon.reloadMs);
    expect(hp(match, b)).toBe(60);
  });

  it('ยิงตัวเอง คนที่ออกแล้ว หรือ id มั่ว ไม่มีผล', () => {
    const { match, ids, t } = playing(3);
    const [a, b] = ids as [number, number, number];
    let now = t;
    for (let i = 0; i < 5; i++) match.fire(a, b, 'body', (now += GAP));
    match.takeEvents();
    for (const id of [a, b, 99]) match.fire(a, id, 'head', (now += GAP));
    expect(match.takeEvents()).toEqual([]);
    match.fire(b, a, 'head', now);
    expect(hp(match, a)).toBe(100);
  });

  it('คนสุดท้ายที่รอดชนะ กลับห้องรอ แล้วเริ่มใหม่เลือดเต็ม', () => {
    const { match, ids, t } = playing(3);
    const [a, b, c] = ids as [number, number, number];
    let now = t;
    for (let i = 0; i < 3; i++) match.fire(c, a, 'head', (now += GAP));
    expect(match.snapshot(now).phase).toBe('playing');
    for (let i = 0; i < 3; i++) match.fire(c, b, 'head', (now += GAP));
    expect(match.snapshot(now)).toMatchObject({ phase: 'lobby', winner: c, round: 1 });
    expect(match.start(now)).toBe(true);
    expect(match.snapshot(now)).toMatchObject({ phase: 'loading', winner: null, round: 2 });
    expect(match.snapshot(now).players.every((p) => p.hp === 100)).toBe(true);
  });

  it('คนใหม่เข้ากลางเกมไม่ได้ คนเดิมกลับมาได้พร้อมเลือดเดิม', () => {
    const { match, ids, t } = playing(2);
    const [a, b] = ids as [number, number];
    match.fire(a, b, 'body', t);
    match.setOffline(b, t);
    expect(match.join('new', 'ใหม่', t)).toEqual({ refused: 'playing' });
    match.tick(t + returnMs - 1);
    expect(match.join('t1', 'อะไรก็ได้', t + returnMs - 1)).toEqual({ id: b });
    expect(hp(match, b)).toBe(80);
    expect(match.tick(t + returnMs * 2)).toBe(false);
  });

  it('หลุดเกินเวลา หรือกดออก นับว่าแพ้', () => {
    const lost = playing(2);
    lost.match.setOffline(lost.ids[1]!, lost.t);
    lost.match.tick(lost.t + returnMs);
    expect(lost.match.snapshot(0)).toMatchObject({ phase: 'lobby', winner: lost.ids[0] });
    const quit = playing(3);
    quit.match.leave(quit.ids[0]!);
    expect(quit.match.snapshot(0).phase).toBe('playing');
    quit.match.leave(quit.ids[1]!);
    expect(quit.match.snapshot(0)).toMatchObject({ phase: 'lobby', winner: quit.ids[2] });
    expect(quit.match.snapshot(0).players).toHaveLength(1);
  });
});

describe('ข้อความระหว่างเครื่อง', () => {
  it('ข้อความจริงผ่านครบ', () => {
    const { match, ids, t } = playing(2);
    match.fire(ids[0]!, ids[1]!, 'head', t);
    const wire = (v: unknown) => JSON.parse(JSON.stringify(v));
    const state = match.snapshot(t);
    expect(parseToGuest(wire({ type: 'state', state }))).toEqual({ type: 'state', state });
    for (const event of match.takeEvents()) expect(parseToGuest(wire({ type: 'event', event }))).toEqual({ type: 'event', event });
    expect(parseToHost(wire({ type: 'fire', target: null, zone: 'body' }))).not.toBeNull();
  });

  it('ข้อความผิดรูปแบบถูกทิ้ง', () => {
    for (const bad of [
      null, 'x', [], {}, { type: 'nope' },
      { type: 'fire', target: '1', zone: 'body' }, { type: 'fire', target: 1, zone: 'leg' }, { type: 'fire', target: -1, zone: 'head' },
      { type: 'shirt', shirt: 'constructor' }, { type: 'hello', version: 1, token: '', name: 'a' }, { type: 'hello', version: 1, token: 't', name: 'ก'.repeat(500) },
    ]) expect(parseToHost(bad)).toBeNull();
    const state = room(2).match.snapshot(0);
    for (const bad of [
      { ...state, phase: 'x' }, { ...state, players: [{}] }, { ...state, players: Array(9).fill(state.players[0]) }, { ...state, startsInMs: 1e9 }, { ...state, winner: 'me' },
    ]) expect(parseToGuest({ type: 'state', state: bad })).toBeNull();
    expect(parseToGuest({ type: 'event', event: { type: 'rejected', by: 1, ammo: 999 } })).toBeNull();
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
