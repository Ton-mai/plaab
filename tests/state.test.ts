import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { afterTurn } from '../src/core/geometry';
import { HealthBook } from '../src/core/health';
import { DetectionPacer } from '../src/core/pacer';
import { Tracker } from '../src/core/tracker';
import { GUN_IDS, GUNS } from '../src/core/guns';
import { Weapon } from '../src/core/weapon';
import { standingPose } from './helpers';

describe('Weapon', () => {
  const gun = GUNS.laser;
  const { magazine, cooldownMs, reloadMs } = gun;

  it('ยิงได้ครบซองแล้วหมด', () => {
    const w = new Weapon(gun);
    let now = 0;
    for (let i = 0; i < magazine; i++, now += cooldownMs) expect(w.trigger(now)).toBe('fired');
    expect(w.ammo).toBe(0);
    expect(w.trigger(now)).toBe('empty');
  });

  it('คูลดาวน์ไม่กินกระสุน', () => {
    const w = new Weapon(gun);
    w.trigger(0);
    expect(w.trigger(cooldownMs - 1)).toBe('cooldown');
    expect(w.ammo).toBe(magazine - 1);
    expect(w.trigger(cooldownMs)).toBe('fired');
  });

  it('รีโหลดแล้วเต็มเมื่อครบเวลา และยิงระหว่างรีโหลดไม่ได้', () => {
    const w = new Weapon(gun);
    expect(w.reload(0)).toBe(false);
    w.trigger(0);
    expect(w.reload(1000)).toBe(true);
    expect(w.reload(1100)).toBe(false);
    expect(w.trigger(1500)).toBe('reloading');
    expect(w.reloadProgress(1000 + reloadMs / 2)).toBeCloseTo(0.5);
    expect(w.update(1000 + reloadMs - 1)).toBe(false);
    expect(w.update(1000 + reloadMs)).toBe(true);
    expect(w.update(1000 + reloadMs + 1)).toBe(false);
    expect(w.ammo).toBe(magazine);
  });
});

describe('ปืนทุกกระบอก', () => {
  it('หัวแรงกว่าตัว ระยะเฉียดไม่เกินเขตที่กันโดนผิดคน และแรงรวมใกล้เคียงกัน', () => {
    const power = GUN_IDS.map((id) => {
      const g = GUNS[id];
      expect(g.head).toBeGreaterThan(g.body);
      expect(g.assist).toBeLessThan(1);
      return (g.magazine * g.body) / (g.magazine * g.cooldownMs + g.reloadMs);
    });
    expect(Math.max(...power) / Math.min(...power)).toBeLessThan(1.35);
  });
});

describe('HealthBook', () => {
  it('โดนหัวแรงกว่าโดนตัว เลือดหมดแล้วออก ไม่ติดลบ', () => {
    const { maxHp } = CONFIG.damage;
    const { head, body } = GUNS.laser;
    const h = new HealthBook();
    expect(h.damage(1, head)).toBe(maxHp - head);
    expect(h.damage(1, body)).toBe(maxHp - head - body);
    const hits = Math.ceil(maxHp / body);
    for (let i = 1; i < hits; i++) h.damage(2, body);
    expect(h.isOut(2)).toBe(false);
    expect(h.damage(2, head)).toBe(0);
    expect(h.isOut(2)).toBe(true);
    h.reset(2);
    expect(h.get(2)).toBe(maxHp);
  });
});

describe('Tracker', () => {
  it('คนเดิมได้ id เดิมแม้ลำดับในผลตรวจจับสลับ', () => {
    const t = new Tracker();
    t.update([standingPose(300), standingPose(900)], 0);
    const [a, b] = t.tracks.map((x) => x.id);
    t.update([standingPose(880), standingPose(320)], 100);
    const byX = [...t.tracks].sort((p, q) => p.box.center.x - q.box.center.x);
    expect(byX.map((x) => x.id)).toEqual([a, b]);
    expect(t.tracks).toHaveLength(2);
  });

  it('ตัวตรวจจับคืนคนเดียวซ้ำ นับเป็นคนเดียว', () => {
    const t = new Tracker();
    t.update([standingPose(500, 300), standingPose(510, 312, 1.1)], 0);
    expect(t.tracks).toHaveLength(1);
    t.update([standingPose(502, 300), standingPose(508, 310, 1.1)], 100);
    expect(t.tracks.map((x) => x.id)).toEqual([1]);
  });

  it('คนยืนใกล้กันหรือซ้อนกันคนละระยะ ยังเป็นสองคน', () => {
    const side = new Tracker();
    side.update([standingPose(500), standingPose(570)], 0);
    expect(side.tracks).toHaveLength(2);
    const behind = new Tracker();
    behind.update([standingPose(500, 300, 2), standingPose(500, 350, 1)], 0);
    expect(behind.tracks).toHaveLength(2);
  });

  it('ร่องรอยเก่าที่ทับกับคนที่เห็นอยู่ ถูกทิ้งทันที ไม่ค้างเป็นหลอดเลือดซ้อน', () => {
    const t = new Tracker();
    t.update([standingPose(500), standingPose(620)], 0);
    t.update([standingPose(560)], 50);
    t.update([standingPose(560)], 100);
    t.update([standingPose(590)], 150);
    expect(t.tracks).toHaveLength(2);
    expect(t.update([standingPose(580)], 200)).toHaveLength(1);
    expect(t.tracks).toHaveLength(1);
  });

  it('คนที่โผล่ไกลเกินไปเป็นคนใหม่', () => {
    const t = new Tracker();
    t.update([standingPose(100)], 0);
    t.update([standingPose(1000)], 100);
    expect(t.tracks.map((x) => x.id)).toEqual([1, 2]);
  });

  it('หายแวบเดียวยังเป็นคนเดิม หายนานถูกลืม', () => {
    const t = new Tracker();
    t.update([standingPose(500)], 0);
    expect(t.update([], 1000)).toEqual([]);
    t.update([standingPose(510)], 1500);
    expect(t.tracks.map((x) => x.id)).toEqual([1]);
    expect(t.update([], 1500 + CONFIG.tracking.forgetMs + 1)).toEqual([1]);
    expect(t.tracks).toHaveLength(0);
  });
});

describe('DetectionPacer', () => {
  it('เครื่องเร็ววิ่งถี่สุดตามที่ตั้ง เครื่องช้าเว้นนานขึ้นแต่มีเพดาน', () => {
    const fast = new DetectionPacer(0.8);
    fast.onInference(15);
    expect(fast.intervalMs).toBe(CONFIG.pacing.minIntervalMs);
    const slow = new DetectionPacer(0.5);
    slow.onInference(100);
    expect(slow.intervalMs).toBe(200);
    const verySlow = new DetectionPacer(0.5);
    verySlow.onInference(900);
    expect(verySlow.intervalMs).toBe(CONFIG.pacing.maxIntervalMs);
  });

  it('จอกระตุกแล้วผ่อน หายแล้วคืน และไม่สนช่วงสลับแอป', () => {
    const p = new DetectionPacer(0.8);
    p.onInference(20);
    p.onFrame(5000);
    for (let i = 0; i < 60; i++) p.onFrame(16);
    expect(p.intervalMs).toBe(CONFIG.pacing.minIntervalMs);
    for (let i = 0; i < 60; i++) p.onFrame(80);
    expect(p.intervalMs).toBeGreaterThan(80);
    for (let i = 0; i < 1000; i++) p.onFrame(16);
    expect(p.intervalMs).toBe(CONFIG.pacing.minIntervalMs);
  });

  it('ตัวคุมความลื่นสั่งให้พัก เว้นนานขึ้นตามที่สั่ง', () => {
    let rest = 1;
    const p = new DetectionPacer(0.8, () => rest);
    p.onInference(40);
    expect(p.intervalMs).toBe(50);
    rest = 1.7;
    expect(p.intervalMs).toBeCloseTo(85);
  });

  it('โหมดประหยัดแบตของ iPhone (30 FPS) ไม่นับว่ากระตุก', () => {
    const p = new DetectionPacer(0.8);
    for (let i = 0; i < 300; i++) p.onFrame(33.4);
    expect(p.intervalMs).toBe(CONFIG.pacing.minIntervalMs);
  });
});

describe('ติดตามคนตอนหันกล้อง', () => {
  const lens = { focalPx: 985, centre: { x: 640, y: 360 } };
  const looking = (deg: number) => ({ gaze: { yaw: (deg * Math.PI) / 180, tilt: 0 }, lens });

  it('หันซ้าย ของในภาพเลื่อนไปทางขวา เงยขึ้น ของเลื่อนลง', () => {
    const from = { yaw: 0, tilt: 0 };
    const p = afterTurn({ x: 640, y: 360 }, from, { yaw: 0.1, tilt: 0.05 }, lens);
    expect(p.x).toBeCloseTo(640 + 985 * Math.tan(0.1));
    expect(p.y).toBeCloseTo(360 + 985 * Math.tan(0.05));
    expect(afterTurn(p, { yaw: 0.1, tilt: 0.05 }, from, lens).x).toBeCloseTo(640);
  });
  it('หันเร็วจนคนใหม่มาอยู่กลางจอแทน ต้องไม่ใช่คนเดิม', () => {
    const tracker = new Tracker();
    tracker.update([standingPose(640)], 0, [], looking(0));
    const first = tracker.tracks[0]!.id;
    // หันขวา 25 องศา คนเดิมเลื่อนไปซ้าย 459 px คนใหม่อยู่กลางจอ
    tracker.update([standingPose(640), standingPose(181)], 300, [], looking(-25));
    const at = (x: number) => tracker.tracks.find((t) => Math.abs(t.box.center.x - x) < 30)?.id;
    expect(at(181)).toBe(first);
    expect(at(640)).not.toBe(first);
  });
  it('เห็นชัดต่อเนื่องแทบไม่สงสัยว่าสลับตัว แต่คนที่โผล่ตรงที่อีกคนหายไปต้องสงสัย', () => {
    const tracker = new Tracker();
    tracker.update([standingPose(500), standingPose(900)], 0);
    const [a, b] = tracker.tracks.map((t) => t.id) as [number, number];
    const weight = (track: number, from: number) => tracker.tracks.find((t) => t.id === track)!.origins.find((o) => o.trackId === from)?.weight ?? 0;
    tracker.update([standingPose(510), standingPose(890)], 100);
    expect(weight(a, a)).toBeGreaterThan(0.95);
    expect(weight(a, b)).toBeLessThan(0.01);
    // เดินเข้าหากันจนเหลือให้เห็นคนเดียวตรงกลาง
    for (let i = 1; i <= 6; i++) tracker.update([standingPose(510 + i * 26), standingPose(890 - i * 26)], 100 + i * 100);
    tracker.update([standingPose(700)], 1000);
    const [seen] = tracker.tracks.filter((t) => t.seenAt === 1000);
    expect(Math.min(weight(seen!.id, a), weight(seen!.id, b))).toBeGreaterThan(0.2);
  });
  it('ไม่มีเซนเซอร์ก็ยังติดตามจากตำแหน่งเดิม', () => {
    const tracker = new Tracker();
    tracker.update([standingPose(640)], 0);
    const id = tracker.tracks[0]!.id;
    tracker.update([standingPose(660)], 100);
    expect(tracker.tracks.map((t) => t.id)).toEqual([id]);
  });
});
