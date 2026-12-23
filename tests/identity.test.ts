import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { buildHitbox } from '../src/core/hitbox';
import { Identifier, isCovered } from '../src/core/identity';
import { shirtLooks, type Shirt } from '../src/core/shirts';
import { evaluateShot } from '../src/core/shooting';
import { Tracker } from '../src/core/tracker';
import { standingPose, target } from './helpers';

const people = (...shirts: Shirt[]) => shirts.map((s, i) => ({ id: i + 1, looks: shirtLooks(s) }));
const look = (s: Shirt) => shirtLooks(s)[0]!;
/** เห็นชุดเดิมหลายเฟรม คืนเวลาของเฟรมล่าสุด */
function watch(ident: Identifier, seen: Record<number, Shirt>, from = 0, frames = 8): number {
  let now = from;
  for (let i = 0; i < frames; i++) {
    now = from + i * 100;
    ident.observe(Object.entries(seen).map(([id, s]) => ({ trackId: Number(id), look: look(s) })), now);
  }
  return now;
}

describe('Identifier', () => {
  it('ยังไม่ตัดสินจนกว่าจะเห็นหลายเฟรม', () => {
    const ident = new Identifier(people('red', 'blue'));
    const early = watch(ident, { 7: 'red' }, 0, CONFIG.identity.minFrames - 1);
    expect(ident.who(7, early)).toBeNull();
    expect(ident.who(7, watch(ident, { 7: 'red' }, early + 100, 2))).toBe(1);
  });

  it('แยกสามคนพร้อมกัน', () => {
    const ident = new Identifier(people('red', 'black', 'white'));
    const now = watch(ident, { 1: 'white', 2: 'red', 3: 'black' });
    expect([1, 2, 3].map((t) => ident.who(t, now))).toEqual([3, 1, 2]);
  });

  it('คนที่ไม่ได้อยู่ในห้องไม่ถูกจับคู่กับใคร', () => {
    const ident = new Identifier(people('red', 'black'));
    expect(ident.who(1, watch(ident, { 1: 'green' }))).toBeNull();
  });

  it('สองผู้เล่นใส่สีเดียวกัน ไม่เดา', () => {
    const ident = new Identifier(people('red', 'red', 'blue'));
    const now = watch(ident, { 1: 'red', 2: 'blue' });
    expect(ident.who(1, now)).toBeNull();
    expect(ident.who(2, now)).toBe(3);
  });

  it('สองคนในภาพเหมือนผู้เล่นคนเดียวกัน ไม่ให้ใครเลย', () => {
    const ident = new Identifier(people('red', 'blue'));
    const now = watch(ident, { 1: 'red', 2: 'red' });
    expect([ident.who(1, now), ident.who(2, now)]).toEqual([null, null]);
  });

  it('ติดตามสลับตัว เลิกมั่นใจตั้งแต่เฟรมแรก แล้วค่อยเปลี่ยนเป็นคนใหม่', () => {
    const ident = new Identifier(people('red', 'blue'));
    const now = watch(ident, { 1: 'red' });
    expect(ident.who(1, now)).toBe(1);
    const seen: (number | null)[] = [];
    for (let i = 1; i <= 15; i++) {
      watch(ident, { 1: 'blue' }, now + i * 100, 1);
      seen.push(ident.who(1, now + i * 100));
    }
    expect(seen[0]).toBeNull();
    expect(seen).not.toContain(1);
    expect(seen.at(-1)).toBe(2);
  });

  it('ไม่เห็นสีนาน หรือถูกลืม กลับเป็นไม่แน่ใจ', () => {
    const ident = new Identifier(people('red', 'blue'));
    const now = watch(ident, { 1: 'red' });
    expect(ident.who(1, now + CONFIG.identity.staleMs + 1)).toBeNull();
    ident.forget([1]);
    expect(ident.who(1, now)).toBeNull();
  });
});

describe('ไม่แน่ใจว่าเป็นใคร', () => {
  it('ไม่ลดเลือดใคร แม้มีคนที่รู้จักยืนอยู่ข้างหลัง', () => {
    const shot = evaluateShot({
      aim: { x: 100, y: 100 },
      targets: [target({ id: 1, size: 100 }), target({ id: -5, size: 200, unsure: true })],
      detectorReady: true,
    });
    expect(shot).toMatchObject({ hit: false, reason: 'unsure', targetId: -5 });
  });
});

describe('isCovered', () => {
  const box = (cx: number, y: number, scale: number) => buildHitbox(standingPose(cx, y, scale))!;
  it('คนหน้าบังคนหลัง แต่คนหลังไม่บังคนหน้า', () => {
    const [front, back] = [box(500, 250, 2), box(520, 300, 1)];
    expect(isCovered(back, [front, back])).toBe(true);
    expect(isCovered(front, [front, back])).toBe(false);
    expect(isCovered(back, [box(900, 250, 2), back])).toBe(false);
  });
});

describe('Tracker กับสีเสื้อ', () => {
  it('เดินสวนกันจนตำแหน่งสลับ สีเสื้อยังพาไปถูกคน', () => {
    const t = new Tracker();
    t.update([standingPose(480), standingPose(560)], 0, [look('red'), look('blue')]);
    const [red, blue] = t.tracks.map((x) => x.id);
    t.update([standingPose(485), standingPose(555)], 100, [look('blue'), look('red')]);
    expect(t.tracks.find((x) => x.id === red)!.box.center.x).toBeGreaterThan(520);
    expect(t.tracks.find((x) => x.id === blue)!.box.center.x).toBeLessThan(520);
  });

  it('คนละสีมาแทนที่จุดเดิม นับเป็นคนใหม่', () => {
    const t = new Tracker();
    t.update([standingPose(500)], 0, [look('red')]);
    t.update([standingPose(505)], 100, [look('green')]);
    expect(t.tracks.map((x) => x.id)).toEqual([2]);
  });
});
