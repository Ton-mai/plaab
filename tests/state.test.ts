import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { HealthBook } from '../src/core/health';
import { DetectionPacer } from '../src/core/pacer';
import { decodeBoxes, Tracker, type Track } from '../src/core/tracker';
import { GUN_IDS, GUNS } from '../src/core/guns';
import { Weapon } from '../src/core/weapon';
import { find, looking, personBox, rect, standingPose } from './helpers';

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
  const centre = (t: Tracker, track: Track, at: number) => {
    const { box } = t.place(track, at, looking(null));
    return box.x + box.width / 2;
  };

  it('คนเดิมได้ id เดิมแม้ลำดับในผลตรวจจับสลับ', () => {
    const t = new Tracker();
    find(t, [personBox(300), personBox(900)], 0);
    const [a, b] = t.tracks.map((x) => x.id);
    find(t, [personBox(880), personBox(320)], 100);
    const byX = [...t.tracks].sort((p, q) => centre(t, p, 100) - centre(t, q, 100));
    expect(byX.map((x) => x.id)).toEqual([a, b]);
    expect(t.tracks).toHaveLength(2);
  });

  it('ตัวหาคนคืนคนเดียวมาหลายกรอบ: ซ้ำกัน เฉพาะครึ่งบน หรือเฉพาะหัว นับเป็นคนเดียว', () => {
    const body = personBox(500);
    for (const extra of [personBox(510, 312, 1.1), rect(body.x + 5, body.y, 100, 150), rect(480, 225, 40, 50)]) {
      const t = new Tracker();
      find(t, [body, extra], 0);
      expect(t.tracks).toHaveLength(1);
      expect(t.place(t.tracks[0]!, 0, looking(null)).box.height).toBeGreaterThan(300);
    }
  });

  it('คนยืนใกล้กัน หรือโผล่หัวจากหลังไหล่คนหน้า ยังเป็นสองคน', () => {
    const side = new Tracker();
    find(side, [personBox(500), personBox(570)], 0);
    expect(side.tracks).toHaveLength(2);
    const behind = new Tracker();
    find(behind, [rect(300, 150, 400, 570), rect(620, 160, 70, 90)], 0);
    expect(behind.tracks).toHaveLength(2);
  });

  it('คนที่ถูกคนอื่นมาบัง ไม่เป็นเป้าซ้อน แต่ยังจำไว้ โผล่มาใหม่เป็นคนเดิม', () => {
    const t = new Tracker();
    find(t, [personBox(500), personBox(620)], 0);
    const [a, b] = [...t.tracks];
    for (const at of [200, 300, 400, 900]) find(t, [personBox(565), personBox(625)], at);
    find(t, [personBox(605)], 1000);
    expect([a, b].map((x) => t.live(x!))).toEqual([false, true]);
    find(t, [personBox(540), personBox(625)], 1100);
    expect(t.tracks).toHaveLength(2);
    expect([a, b].map((x) => t.live(x!))).toEqual([true, true]);
  });

  it('คนที่โผล่ไกลเกินไปเป็นคนใหม่', () => {
    const t = new Tracker();
    find(t, [personBox(100)], 0);
    find(t, [personBox(1000)], 100);
    expect(t.tracks.map((x) => x.id)).toEqual([1, 2]);
  });

  it('หายแวบเดียวยังเป็นคนเดิม หายนานถูกลืม', () => {
    const t = new Tracker();
    find(t, [personBox(500)], 0);
    expect(find(t, [], 1000)).toEqual([]);
    find(t, [personBox(510)], 1500);
    expect(t.tracks.map((x) => x.id)).toEqual([1]);
    expect(find(t, [], 1500 + CONFIG.tracking.forgetMs + 1)).toEqual([1]);
    expect(t.tracks).toHaveLength(0);
  });

  it('หาไม่เจอหลายรอบเลิกเป็นเป้า แต่รอบที่ไม่ได้ดูตรงที่เขายืน ไม่นับว่าหาย', () => {
    const t = new Tracker();
    find(t, [personBox(200)], 0);
    find(t, [personBox(200)], 50);
    for (let i = 2; i < 12; i++) find(t, [], i * 50, looking(null), rect(460, 180, 360, 360));
    expect(t.live(t.tracks[0]!)).toBe(true);
    for (let i = 12; i < 12 + CONFIG.tracking.missesAllowed; i++) find(t, [], i * 50);
    expect(t.live(t.tracks[0]!)).toBe(false);
  });

  it('กรอบที่ไม่ค่อยมั่นใจยืนยันคนที่รู้จักได้ แต่ไม่สร้างคนใหม่', () => {
    const t = new Tracker();
    const faint = (x: number) => ({ box: personBox(x), score: 0.25 });
    find(t, [faint(500)], 0);
    expect(t.tracks).toHaveLength(0);
    find(t, [personBox(500)], 100);
    find(t, [faint(505)], 200);
    expect(t.tracks[0]).toMatchObject({ id: 1, seenAt: 200, hits: 2 });
  });

  it('ถามย้อนหลังได้ว่าตอนเหนี่ยวไกเขาอยู่ตรงไหน และเดาต่อจากความเร็วที่เดิน', () => {
    const t = new Tracker();
    for (let i = 0; i <= 6; i++) find(t, [personBox(400 + i * 30)], i * 100);
    const [track] = t.tracks;
    expect(centre(t, track!, 350)).toBeGreaterThan(centre(t, track!, 250) + 15);
    expect(Math.abs(centre(t, track!, 350) - 500)).toBeLessThan(18);
    expect(centre(t, track!, 700)).toBeGreaterThan(centre(t, track!, 600) + 10);
    // ไม่เดาไกลไปเรื่อย ๆ
    expect(centre(t, track!, 5000)).toBe(centre(t, track!, 600 + CONFIG.tracking.leadMs));
  });

  it('เดินเข้ามาชิดจนกรอบเต็มจอและล้นขอบ ยังเป็นคนเดิม', () => {
    const t = new Tracker();
    const boxes = [rect(500, 100, 250, 620), rect(420, 20, 420, 700), rect(300, 0, 640, 720), rect(120, 0, 1000, 720), rect(0, 0, 1280, 720)];
    boxes.forEach((box, i) => find(t, [box], i * 150));
    expect(t.tracks.map((x) => x.id)).toEqual([1]);
    expect(t.tracks[0]!.cut).toEqual({ left: true, right: true, top: true, bottom: true });
  });

  it('ดูแค่กลางจอแล้วเห็นคนครึ่งตัว ไม่ทำให้กรอบที่เคยเห็นทั้งตัวหดลง', () => {
    const t = new Tracker();
    find(t, [personBox(640)], 0);
    find(t, [rect(585, 260, 110, 200)], 100, looking(null), rect(440, 260, 400, 200));
    expect(t.place(t.tracks[0]!, 100, looking(null)).box.height).toBeCloseTo(365, -1);
    expect(t.tracks[0]!.cut).toMatchObject({ top: false, bottom: false });
  });

  it('ส่องกลางจอเห็นแค่ท่อนหนึ่งของคนที่ตัวใหญ่กว่าส่วนที่ส่อง ไม่นับเป็นคนใหม่ แต่คนที่ยืนข้างนอกตัวเขานับ', () => {
    const t = new Tracker();
    const middle = rect(424, 144, 432, 432);
    find(t, [rect(200, 300, 860, 420)], 0);
    find(t, [rect(512, 476, 299, 100)], 50, looking(null), middle);
    expect(t.tracks).toHaveLength(1);
    const beside = new Tracker();
    find(beside, [rect(620, 100, 560, 620)], 0);
    find(beside, [rect(440, 200, 120, 370)], 50, looking(null), middle);
    expect(beside.tracks).toHaveLength(2);
  });

  it('คนที่ถูกบังอยู่ ไม่กลับมาเป็นเป้าเพราะรอบที่ส่องกลางจอแล้วไม่เจอใคร', () => {
    const t = new Tracker();
    find(t, [rect(200, 100, 600, 620), rect(640, 100, 420, 620)], 0);
    find(t, [rect(320, 100, 600, 620)], 50);
    find(t, [rect(400, 100, 600, 620)], 100);
    const covered = t.tracks[1]!;
    expect(t.live(covered)).toBe(false);
    find(t, [], 150, looking(null), rect(424, 144, 432, 432));
    expect(t.live(covered)).toBe(false);
  });

  describe('ท่าทาง', () => {
    it('เข้ากับคนที่ถูกตัว โครงที่ไม่ตรงกับใครไม่สร้างคนใหม่', () => {
      const t = new Tracker();
      find(t, [personBox(300), personBox(700)], 0);
      const studied = t.study([standingPose(705), standingPose(1100)], [0.5, 1], 50, looking(null));
      expect(studied.map((x) => x.id)).toEqual([t.tracks[1]!.id]);
      expect(studied[0]!.look).toMatchObject({ turn: 0.5, torso: 100 });
      expect(t.tracks[0]!.look).toBeNull();
      expect(t.tracks).toHaveLength(2);
    });
    it('อ่านทิศอกไม่ได้ แปลว่าลำตัวเป็นการเดา ไม่เชื่อมือกับความยาวลำตัวด้วย', () => {
      const t = new Tracker();
      find(t, [personBox(500)], 0);
      t.study([standingPose(500)], [NaN], 0, looking(null));
      expect(t.tracks[0]!.look).toMatchObject({ turn: null, hands: null, torso: null });
      expect(t.tracks[0]!.look!.head).not.toBeNull();
    });
    it('ดูท่าทางเสร็จก็รู้แล้วว่าเขาอยู่ตรงไหน ไม่ต้องรอรอบหาคน', () => {
      const t = new Tracker();
      find(t, [personBox(500)], 0);
      t.study([standingPose(520)], [0], 100, looking(null));
      const [track] = t.tracks;
      expect(track!.seenAt).toBe(100);
      const { box } = t.place(track!, 100, looking(null));
      expect(box.x + box.width / 2).toBeCloseTo(500 + 20 * CONFIG.tracking.follow, 0);
      // ผลที่มาช้ากว่ารอบหาคนไม่ดึงกรอบย้อนกลับ
      find(t, [personBox(540)], 200);
      t.study([standingPose(520)], [0], 150, looking(null));
      expect(t.tracks[0]!.seenAt).toBe(200);
    });
    it('หัวที่อ่านได้เลื่อนตามคนที่เดินไป', () => {
      const t = new Tracker();
      find(t, [personBox(500)], 0);
      t.study([standingPose(500)], [0], 0, looking(null));
      for (let i = 1; i <= 5; i++) find(t, [personBox(500 + i * 20)], i * 100);
      const { head } = t.place(t.tracks[0]!, 500, looking(null)).shape;
      expect(Math.abs(head!.x + head!.width / 2 - 600)).toBeLessThan(15);
    });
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
  it('คนยืนนิ่งอยู่ทิศเดิมในห้อง กรอบเลื่อนตามกล้องเอง แม้ยังไม่มีผลตรวจใหม่', () => {
    const tracker = new Tracker();
    find(tracker, [personBox(640)], 0, looking(0));
    find(tracker, [personBox(640)], 100, looking(0));
    const [track] = tracker.tracks;
    const x = (deg: number, tilt = 0) => tracker.place(track!, 150, looking(deg, tilt)).box;
    // หันซ้าย ของในภาพเลื่อนไปทางขวา เงยขึ้น ของเลื่อนลง
    expect(x(10).x + x(10).width / 2).toBeCloseTo(640 + 985 * Math.tan(10 * (Math.PI / 180)), -1);
    expect(x(0, 5).y).toBeGreaterThan(x(0).y + 60);
    expect(tracker.bearingOf(track!, 150)).toBeCloseTo(0);
  });
  it('หันเร็วจนคนใหม่มาอยู่กลางจอแทน ต้องไม่ใช่คนเดิม', () => {
    const tracker = new Tracker();
    find(tracker, [personBox(640)], 0, looking(0));
    const first = tracker.tracks[0]!.id;
    // หันขวา 25 องศา คนเดิมเลื่อนไปซ้าย 459 px คนใหม่อยู่กลางจอ
    find(tracker, [personBox(640), personBox(181)], 300, looking(-25));
    const at = (x: number) => tracker.tracks.find((t) => Math.abs(tracker.place(t, 300, looking(-25)).box.x + 55 - x) < 40)?.id;
    expect(at(181)).toBe(first);
    expect(at(640)).not.toBe(first);
  });
  it('เห็นชัดต่อเนื่องแทบไม่สงสัยว่าสลับตัว แต่คนที่โผล่ตรงที่อีกคนหายไปต้องสงสัย', () => {
    const tracker = new Tracker();
    find(tracker, [personBox(500), personBox(900)], 0);
    const [a, b] = tracker.tracks.map((t) => t.id) as [number, number];
    const weight = (track: number, from: number) => tracker.tracks.find((t) => t.id === track)!.origins.find((o) => o.trackId === from)?.weight ?? 0;
    find(tracker, [personBox(510), personBox(890)], 100);
    expect(weight(a, a)).toBeGreaterThan(0.95);
    expect(weight(a, b)).toBeLessThan(0.01);
    // เดินเข้าหากันจนเหลือให้เห็นคนเดียวตรงกลาง
    for (let i = 1; i <= 6; i++) find(tracker, [personBox(510 + i * 26), personBox(890 - i * 26)], 100 + i * 100);
    find(tracker, [personBox(700)], 1000);
    const [seen] = tracker.tracks.filter((t) => t.seenAt === 1000);
    expect(Math.min(weight(seen!.id, a), weight(seen!.id, b))).toBeGreaterThan(0.2);
  });
  it('ไม่มีเซนเซอร์ก็ยังติดตามจากตำแหน่งเดิม', () => {
    const tracker = new Tracker();
    find(tracker, [personBox(640)], 0);
    const { id } = tracker.tracks[0]!;
    find(tracker, [personBox(660)], 100);
    expect(tracker.tracks.map((t) => t.id)).toEqual([id]);
  });
});

describe('decodeBoxes', () => {
  it('แปลงจากส่วนที่ส่งไปตรวจเป็นพิกัดเต็มภาพ และตัดส่วนที่ล้น', () => {
    const data = new Float32Array([0.25, 0.5, 0.5, 0.25, 0.75, 0.5, -0.5, 1, 1, 0.5]);
    const [a, b] = decodeBoxes(data, rect(320, 180, 640, 360));
    expect(a).toEqual({ box: rect(480, 360, 320, 90), score: 0.75 });
    expect(b!.box).toEqual(rect(640, 180, 320, 180));
    expect(decodeBoxes(new Float32Array(0))).toEqual([]);
  });
});
