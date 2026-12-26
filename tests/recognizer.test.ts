import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { bell, ShiftBelief } from '../src/core/bearings';
import { turnBetween } from '../src/core/geometry';
import { chestTurn, LM, POSE_POINTS } from '../src/core/pose';
import { Recognizer, type Sense, type Shifts, type Sighting } from '../src/core/recognizer';
import { GaitMeter, HeadingLog, rangeOf, StepMeter } from '../src/core/senses';
import { parseToHost } from '../src/core/messages';
import { Spotter } from '../src/core/spotter';
import { Tracker } from '../src/core/tracker';
import { playMany } from './arena';
import { find, LENS, looking, personBox, standingPose } from './helpers';

const RAD = Math.PI / 180;
const { maxTilt, headingStaleMs, compassWarmMs } = CONFIG.recognition;

describe('ทิศของเครื่อง', () => {
  it('อ่านทิศย้อนหลังได้ ข้ามรอยต่อ 180 องศา และไม่เดาเมื่อก้มหรือเซนเซอร์เงียบ', () => {
    const log = new HeadingLog();
    log.add(170 * RAD, 0, 500);
    log.add(-170 * RAD, 0, 520);
    expect(turnBetween(log.gaze(510)!.yaw, Math.PI)).toBeCloseTo(0);
    expect(log.gaze(520 + headingStaleMs + 1)).toBeNull();
    log.add(0, -(maxTilt + 5) * RAD, 540);
    expect(log.gaze(540)).toBeNull();
  });
  it('เข็มทิศ: เชื่อหลังฟังมาสักพัก เฉลี่ยข้ามรอยต่อได้ และเริ่มใหม่เมื่อเซนเซอร์เริ่มนับใหม่', () => {
    const log = new HeadingLog();
    log.addNorth(175 * RAD, 100);
    expect(log.north).toBeNull();
    log.addNorth(-175 * RAD, 100 + compassWarmMs);
    expect(Math.abs(log.north!)).toBeCloseTo(Math.PI);
    const { zero } = log;
    log.reset();
    expect(log.north).toBeNull();
    expect(log.zero).not.toBe(zero);
  });
  it('สิ่งที่เครื่องหนึ่งส่ง อีกเครื่องต้องรับได้เสมอ', () => {
    for (let i = 0; i < 200; i++) {
      const wire = JSON.parse(JSON.stringify(new Spotter([1]).report(1, new HeadingLog(), 0.5, 0)));
      expect(parseToHost({ type: 'sense', sense: wire })).toEqual({ type: 'sense', sense: wire });
    }
  });
});

describe('อ่านคนจากภาพ', () => {
  /** ไหล่สามมิติของคนที่หันไปทางขวาของภาพ turn องศา 0 คือหันหากล้อง */
  /** จุดสามมิติของโมเดล y บวกคือลง */
  const trunk = (chest: number, hips = chest, hipY = 0) => {
    const world = Array.from({ length: POSE_POINTS }, () => ({ x: 0, y: 0, z: 0 }));
    const put = (left: number, right: number, turn: number, half: number, y: number) => {
      const [x, z] = [half * Math.cos(turn * RAD), half * Math.sin(turn * RAD)];
      world[left] = { x, y, z };
      world[right] = { x: -x, y, z: -z };
    };
    put(LM.leftShoulder, LM.rightShoulder, chest, 0.2, -0.5);
    put(LM.leftHip, LM.rightHip, hips, 0.12, hipY);
    return world;
  };
  const inView = Array.from({ length: POSE_POINTS }, () => ({ x: 0.5, y: 0.5 }));

  it('ทิศอก: หันหากล้อง หันขวา หันซ้าย หันหลัง', () => {
    for (const turn of [0, 90, -90, 35]) expect(chestTurn(trunk(turn), inView) / RAD).toBeCloseTo(turn);
    expect(Math.abs(chestTurn(trunk(180), inView) / RAD)).toBeCloseTo(180);
    expect(chestTurn(undefined, undefined)).toBeNaN();
  });
  it('ทิศอก: ไม่เชื่อเมื่อไหล่หลุดภาพ สะโพกอยู่เหนือไหล่ หรือตัวบิดเกินจริง', () => {
    const cut = inView.map((p, i) => (i === LM.leftShoulder ? { x: 1.1, y: 0.5 } : p));
    expect(chestTurn(trunk(20), cut)).toBeNaN();
    expect(chestTurn(trunk(20, 20, -0.9), inView)).toBeNaN();
    expect(chestTurn(trunk(20, 20 + CONFIG.hitbox.maxTwist + 5), inView)).toBeNaN();
    expect(chestTurn(trunk(20, 20 + CONFIG.hitbox.maxTwist - 5), inView)).toBeCloseTo(20 * RAD);
  });
  it('ระยะแปรผกผันกับความยาวลำตัวในภาพ', () => {
    expect(rangeOf(100, 1000)).toBeCloseTo(CONFIG.recognition.torsoMetres * 10);
    expect(rangeOf(50, 1000)).toBeCloseTo(CONFIG.recognition.torsoMetres * 20);
  });
  it('แยกคนยืนกับคนเดินได้ ทั้งจากขาในภาพและแรงสั่นของเครื่อง', () => {
    const gait = (swing: number) => {
      const meter = new GaitMeter();
      for (let t = 0; t <= 800; t += 100) {
        meter.add({ x: 0.5, y: swing * Math.sin(t / 90) }, t);
      }
      return meter.read(800);
    };
    expect(gait(0)).toBe(0);
    expect(gait(0.4)).toBeGreaterThan(0.9);
    const hidden = new GaitMeter();
    for (let t = 0; t <= 800; t += 100) hidden.add(null, t);
    expect(hidden.read(800)).toBeNull();
    const steps = (force: number) => {
      const meter = new StepMeter();
      for (let t = 0; t <= 800; t += 50) meter.add(force, t);
      return meter.read(800);
    };
    expect(steps(0.2)).toBe(0);
    expect(steps(2.5)).toBe(1);
    expect(new StepMeter().read(0)).toBeNull();
  });
});

// เรายืนที่ (0,0) หันไปทาง 0 องศา A กับ B อยู่ข้างหน้า
const sense = (yaw: number | null, over: Partial<Sense> = {}): Sense => ({ yaw: yaw === null ? null : yaw * RAD, sees: [], halfFov: 33 * RAD, walking: null, zero: 1, north: 0, ...over });
const sight = (trackId: number, bearing: number, over: Partial<Sighting> = {}): Sighting => ({ trackId, bearing: bearing * RAD, range: 3, facing: null, walking: null, ...over });
/** เครื่องที่รู้ทิศของทุกคนแล้ว และตรงกับเราพอดี */
const oriented = (ids: number[], cfg = CONFIG.recognition, me?: number) => {
  const shifts: Shifts = new Map(ids.map((id) => {
    const belief = new ShiftBelief(cfg);
    belief.learn(belief.shifts.map((s) => 1e-9 + bell(turnBetween(s, 0), 4 * RAD)), 0);
    return [id, { zeros: '0 1', belief }];
  }));
  return new Recognizer(ids, cfg, shifts, me);
};
const watch = (r: Recognizer, sightings: Sighting[], senses: (Sense | null)[], ms = 1500, from = 0) => {
  for (let t = from; t <= from + ms; t += 100) r.observe(sightings, senses, t);
  return (track: number) => r.verdict(track, from + ms).id;
};

describe('ระบุคนจากเซนเซอร์', () => {
  const A = 10;
  const B = 20;

  it('อกหันทางเดียวกับเครื่องของใคร คือคนนั้น', () => {
    const who = watch(oriented([A, B]), [sight(1, 10, { facing: 180 * RAD }), sight(2, -10, { facing: 60 * RAD })], [sense(60), sense(180, { halfFov: 0 })]);
    expect([who(1), who(2)]).toEqual([B, A]);
  });
  it('คนที่กล้องเห็นเราในทิศตรงข้ามพอดี คือคนนั้น แม้ดูทิศอกไม่ออก', () => {
    const facesUs = sense(180, { sees: [{ bearing: 190 * RAD, range: 3 }] });
    const seesOther = sense(180, { sees: [{ bearing: 150 * RAD, range: 1.2 }] });
    expect(watch(oriented([A, B]), [sight(1, 10)], [facesUs, seesOther])(1)).toBe(A);
  });
  it('สองคนหันทางเดียวกันและไม่เห็นเรา: ไม่รู้ ไม่เดา', () => {
    const same = [sight(1, 10, { facing: 0 }), sight(2, -10, { facing: 0 })];
    const who = watch(oriented([A, B]), same, [sense(0), sense(0)]);
    expect([who(1), who(2)]).toEqual([null, null]);
  });
  it('เพื่อนหลบไปแล้วโผล่กลับมาที่เดิม จำได้ทันที แต่ไปโผล่ที่อื่นหรือหายไปนานต้องดูหลักฐานใหม่', () => {
    const seenAgain = (bearing: number, awayMs: number) => {
      const r = oriented([A, B]);
      watch(r, [sight(1, 10, { facing: 180 * RAD })], [sense(60), sense(180, { halfFov: 0 })]);
      const from = 1500 + awayMs;
      return watch(r, [sight(2, bearing)], [sense(null), sense(null)], CONFIG.recognition.minWatchMs, from)(2);
    };
    expect(seenAgain(12, 500)).toBe(B);
    expect(seenAgain(-25, 500)).toBeNull();
    expect(seenAgain(12, 30_000)).toBeNull();
  });
  it('คนที่ไม่ตรงกับเครื่องไหนเลยไม่ใช่ผู้เล่น', () => {
    const stranger = watch(oriented([A, B]), [sight(1, 0, { facing: 180 * RAD })], [sense(0), sense(20)]);
    expect(stranger(1)).toBeNull();
  });
  describe('เล่นสองคน', () => {
    const facesUs = sense(180, { sees: [{ bearing: 180 * RAD, range: 3 }] });
    it('เห็นคนเดียวก็ยังไม่ใช่คู่แข่ง จนกว่าหลักฐานจะตรง', () => {
      expect(watch(oriented([A]), [sight(1, 0)], [sense(null)])(1)).toBeNull();
      expect(watch(oriented([A]), [sight(1, 0, { facing: 180 * RAD })], [facesUs])(1)).toBe(A);
    });
    it('คู่แข่งกับคนเดินผ่านอยู่ในภาพพร้อมกัน เลือกถูกคน', () => {
      const both = [sight(1, -15, { facing: 90 * RAD, range: 2 }), sight(2, 0, { facing: 180 * RAD })];
      const who = watch(oriented([A]), both, [facesUs]);
      expect([who(1), who(2)]).toEqual([null, A]);
    });
    it('เห็นคนนอกมาสักพัก คนใหม่ที่โผล่มาต้องพิสูจน์มากขึ้น', () => {
      const first = (r: Recognizer) => {
        r.observe([sight(9, 0)], [sense(null)], 30000);
        return r.verdict(9, 30000).odds[0]!;
      };
      const crowded = oriented([A]);
      watch(crowded, [sight(1, 0, { facing: 0 })], [sense(180)], 20000);
      const alone = oriented([A]);
      watch(alone, [sight(1, 0, { facing: 180 * RAD })], [facesUs], 20000);
      expect(first(crowded)).toBeLessThan(0.5);
      expect(first(alone)).toBeGreaterThan(0.85);
    });
  });
  it('หมุนตัวพร้อมกับไจโรของใคร คือคนนั้น แม้ยังไม่รู้ทิศ', () => {
    const r = oriented([A, B], { ...CONFIG.recognition, facingMistake: 1 } as unknown as typeof CONFIG.recognition);
    for (let t = 0; t <= 4000; t += 100) {
      const swing = 70 * Math.sin(t / 500);
      r.observe([sight(1, 0, { facing: swing * RAD })], [sense(swing + 90), sense(0)], t);
    }
    expect(r.verdict(1, 4000).id).toBe(A);
  });
  it('คนที่ก้าวเดินคือคนที่เครื่องสั่น', () => {
    const { odds } = (() => {
      const r = oriented([A, B]);
      watch(r, [sight(1, 0, { walking: 1 })], [sense(null, { walking: 0 }), sense(null, { walking: 1 })], 3000);
      return r.verdict(1, 3000);
    })();
    expect(odds[1]).toBeGreaterThan(odds[0]! * 5);
  });
  it('คนห้อยมือไม่ใช่คนที่ยกเครื่องเล็งอยู่', () => {
    const chanceOf = (hands: number) => {
      const r = oriented([A]);
      watch(r, [sight(1, 0, { hands })], [sense(90, { halfFov: 0 })], 2000);
      return r.verdict(1, 2000).odds[0]!;
    };
    expect(chanceOf(0.1)).toBeGreaterThan(0.85);
    expect(chanceOf(1)).toBeLessThan(0.2);
  });
  it('เพื่อนคนที่สองเห็นทั้งเราและเขา บอกได้ว่าใครอยู่ตรงไหน แม้เราเห็นแค่แผ่นหลัง', () => {
    const me = 1;
    // A อยู่ห่างไปข้างหน้า 4 ม. หันกลับมา เห็นเราทาง 180 องศา และเห็น B อยู่ข้างซ้ายของเรา 2 ม.
    const told = sense(180, { sees: [{ bearing: 180 * RAD, range: 4, id: me }, { bearing: (180 - Math.atan2(2, 2) / RAD) * RAD, range: Math.hypot(2, 2), id: B }] });
    const guess = (senses: Sense[]) => {
      const belief = oriented([A, B]);
      const shifts: Shifts = new Map([A, B].map((id) => [id, { zeros: '0 1', belief: (belief as unknown as { shifts: Shifts }).shifts.get(id)!.belief }]));
      const r = new Recognizer([A, B], CONFIG.recognition, shifts, me);
      watch(r, [sight(1, 45, { range: Math.hypot(2, 2) })], senses, 1500);
      return r.verdict(1, 1500);
    };
    const blindB = sense(null);
    const { odds, claim } = guess([told, blindB]);
    expect(odds[1]).toBeGreaterThan(0.9);
    // รู้จากคนอื่นล้วน ๆ จึงไม่บอกต่อว่าเราเห็นเอง ไม่อย่างนั้นข่าวผิดจะวนกลับมายืนยันตัวเอง
    expect(claim).toBeNull();
    expect(guess([{ ...told, sees: [] }, blindB]).odds[1]).toBeLessThan(0.8);
  });
  it('ยืนชิดกันแล้วกล้องเพื่อนหาเราไม่เจอ ไม่ได้แปลว่าไม่ใช่เขา แต่ยืนห่างแล้วไม่เห็นคือไม่น่าใช่', () => {
    const chanceAt = (range: number) => {
      const r = oriented([A]);
      watch(r, [sight(1, 0, { range })], [sense(180)], 600);
      return r.verdict(1, 600).odds[0]!;
    };
    expect(chanceAt(0.4)).toBeGreaterThan(chanceAt(3) * 3);
  });
  it('คนเดินบังกันแล้วอาจสลับตัว: ไม่เชื่อชื่อเดิมจนกว่าจะพิสูจน์ใหม่', () => {
    const r = oriented([A, B]);
    const facts: [Sighting[], Sense[]] = [[sight(1, 10, { facing: 180 * RAD }), sight(2, -10, { facing: 60 * RAD })], [sense(180, { halfFov: 0 }), sense(60)]];
    const who = watch(r, ...facts);
    expect([who(1), who(2)]).toEqual([A, B]);
    const blind = [sense(null), sense(null)];
    // คนที่เห็นอยู่คนเดียวอาจเป็นคนไหนก็ได้
    r.observe([sight(1, 0, { origins: [{ trackId: 1, weight: 0.6 }, { trackId: 2, weight: 0.4 }] })], blind, 1600);
    expect(r.verdict(1, 1600).id).toBeNull();
    expect(r.verdict(1, 1600).odds[0]).toBeGreaterThan(r.verdict(1, 1600).odds[1]!);
    expect(watch(r, ...facts, 1500, 1700)(1)).toBe(A);
    expect(r.verdict(1, 3200 + CONFIG.recognition.staleMs + 1).id).toBeNull();
  });
  it('หลุดจอแวบเดียวแล้วกลับมาที่เดิม ยังพอจำได้ แต่ไม่มั่นใจเท่าเดิม', () => {
    const r = oriented([A, B]);
    watch(r, [sight(1, 10, { facing: 180 * RAD })], [sense(180, { halfFov: 0 }), sense(60)]);
    r.observe([sight(5, 12, { origins: [{ trackId: 1, weight: 0.7 }] })], [sense(null), sense(null)], 2000);
    const { id, odds } = r.verdict(5, 2000);
    expect(id).toBeNull();
    expect(odds[0]).toBeGreaterThan(odds[1]! * 3);
  });
  it('มุมข้ามรอยต่อ 180 องศา', () => {
    expect(turnBetween(179 * RAD, -179 * RAD) / RAD).toBeCloseTo(-2);
  });
});

describe('เรดาร์', () => {
  const [A, B] = [10, 20];
  it('รู้ทิศจากที่เห็นเอง และจำได้จนข่าวเก่าเกินไป', () => {
    const r = oriented([A, B]);
    expect(r.whereIs(A, 0, 6000)).toBeNull();
    watch(r, [sight(1, 10, { facing: 180 * RAD })], [sense(180), sense(60, { halfFov: 0 })]);
    expect(r.whereIs(A, 1500, 6000)! / RAD).toBeCloseTo(10);
    expect(r.whereIs(A, 1500 + 6000, 6000)).toBeNull();
    expect(r.whereIs(B, 1500, 6000)).toBeNull();
  });
  it('ไม่เห็นเอง แต่เพื่อนที่กล้องเห็นเราบอกทิศได้', () => {
    const ME = 1;
    const r = oriented([A, B], CONFIG.recognition, ME);
    watch(r, [], [sense(140, { sees: [{ bearing: 150 * RAD, range: 3, id: ME }] }), null]);
    expect(turnBetween(r.whereIs(A, 1500, 6000)!, -30 * RAD) / RAD).toBeCloseTo(0, 0);
  });
});

describe('หาทิศเอง', () => {
  // เครื่องเพื่อนนับจากคนละทิศ ต้องบวก 100 องศาจึงตรงกับเรา
  const raw = (yaw: number, range = 3, over: Partial<Sense> = {}) => sense(yaw - 100, { north: null, sees: [{ bearing: (yaw - 100) * RAD, range }], ...over });

  it('ไม่มีเข็มทิศ: แค่หันกล้องหากันก็รู้ทิศและรู้ว่าเป็นใคร', () => {
    const r = new Recognizer([1]);
    expect(watch(r, [sight(5, 0, { facing: 180 * RAD })], [raw(180)], 2500)(5)).toBe(1);
    expect(turnBetween(r.shiftOf(1)!.shift, 100 * RAD) / RAD).toBeCloseTo(0, -1);
    expect(r.shiftOf(1)!.sure).toBeGreaterThan(0.9);
  });
  it('เห็นคนแต่ยังไม่มีหลักฐานเรื่องทิศ ไม่บอกว่าเป็นใคร', () => {
    expect(watch(new Recognizer([1]), [sight(5, 0)], [raw(180, 3, { sees: [], walking: null })])(5)).toBeNull();
  });
  it('เข็มทิศให้จุดเริ่ม แต่ถ้าเพี้ยน 120 องศา กล้องแก้ให้ได้', () => {
    const start = new Recognizer([1]);
    start.observe([], [raw(180, 3, { north: 100 * RAD })], 0, { zero: 0, north: 0 });
    expect(turnBetween(start.shiftOf(1)!.shift, 100 * RAD) / RAD).toBeCloseTo(0, -1);
    const r = new Recognizer([1]);
    for (let t = 0; t <= 5000; t += 100) r.observe([sight(5, 0, { facing: 180 * RAD })], [raw(180, 3, { north: -20 * RAD })], t, { zero: 0, north: 0 });
    expect(turnBetween(r.shiftOf(1)!.shift, 100 * RAD) / RAD).toBeCloseTo(0, -1);
  });
  it('รอบใหม่จำทิศเดิมได้ แต่ถ้าเซนเซอร์เริ่มนับใหม่ต้องหาใหม่', () => {
    const shifts: Shifts = new Map();
    watch(new Recognizer([1], CONFIG.recognition, shifts), [sight(5, 0, { facing: 180 * RAD })], [raw(180)], 2500);
    const next = new Recognizer([1], CONFIG.recognition, shifts);
    next.observe([], [raw(180)], 0);
    expect(next.shiftOf(1)!.sure).toBeGreaterThan(0.9);
    next.observe([], [raw(180, 3, { zero: 2 })], 100);
    expect(next.shiftOf(1)!.sure).toBeLessThan(0.3);
  });
});

describe('จากภาพถึงชื่อคน', () => {
  it('คนทางขวาของภาพที่หันหาเรา ตรงกับเพื่อนที่เครื่องหันมาทางเรา', () => {
    const spotter = new Spotter([7, 8]);
    const tracker = new Tracker();
    const eye = { yaw: 20 * RAD, north: 0, zero: 1, focalPx: LENS.focalPx };
    const span = { centreX: 640, left: 0, right: 1280 };
    // 7 หันมาหาเราและเห็นเรา 8 หันไปทางเดียวกับเรา
    const range = rangeOf(100, eye.focalPx);
    for (let t = 0; t <= 1500; t += 100) {
      spotter.hear(7, sense(180, { sees: [{ bearing: 180.7 * RAD, range }] }), t);
      spotter.hear(8, sense(0), t);
      find(tracker, [personBox(985)], t, looking(20));
      spotter.see(tracker, eye, span, t);
      spotter.study(tracker, tracker.study([standingPose(985)], [0], t + 50, looking(20)), eye, t + 50);
    }
    const id = tracker.tracks[0]!.id;
    expect(spotter.verdict(id, 1500).id).toBe(7);
    // ลืมไปแล้วคือไม่มีข้อมูล ไม่ใช่คนนอก
    expect(spotter.likely(id, 1500)).toBe(7);
    expect(spotter.likely(id, 9000)).toBeUndefined();
    // ขวา 345 px ที่โฟกัส 985 คือ 19.3 องศา ทิศจึงเหลือราว 0.7
    const [seen] = spotter.report(20 * RAD, eye, null, 1500).sees;
    expect(seen!.bearing / RAD).toBeCloseTo(0.7, 0);
    expect(spotter.report(null, eye, null, 1500 + CONFIG.recognition.staleMs).sees).toEqual([]);
    // 7 ยิงเรา: เขาหันมา 180 องศา เขาจึงอยู่ทาง 0 องศาของเรา แม้หลังยิงแล้วจะหันไปทางอื่น
    expect(spotter.attackerAt(7, 1400, 1500)! / RAD).toBeCloseTo(0, -1);
    for (const t of [1700, 1800, 1900]) spotter.hear(7, sense(90), t);
    expect(spotter.attackerAt(7, 1400, 1900)! / RAD).toBeCloseTo(0, -1);
    expect(spotter.attackerAt(7, 1840, 1900)! / RAD).toBeCloseTo(-90, -1);
    // เขาก้มเครื่องอยู่ ใช้ที่ที่เพิ่งเห็นเขาแทน แล้วลืมเมื่อนานเกินไป
    spotter.hear(7, { ...sense(0), yaw: null }, 4000);
    expect(spotter.attackerAt(7, 3950, 4000)! / RAD).toBeCloseTo(0.7, 0);
    expect(spotter.attackerAt(7, 9000, 9000)).toBeNull();
  });
  it('เราก้มเครื่องอยู่ บอกไม่ได้ว่าเป็นใคร', () => {
    const spotter = new Spotter([7, 8]);
    const tracker = new Tracker();
    for (let t = 0; t <= 1500; t += 100) {
      spotter.hear(7, sense(180), t);
      find(tracker, [personBox()], t);
      const eye = { yaw: null, north: 0, zero: 1, focalPx: LENS.focalPx };
      spotter.see(tracker, eye, { centreX: 640, left: 0, right: 1280 }, t);
      spotter.study(tracker, tracker.study([standingPose()], [0], t, looking(null)), eye, t);
    }
    const { id } = tracker.tracks[0]!;
    expect(spotter.verdict(id, 1500).id).toBeNull();
    expect(spotter.likely(id, 1500)).toBeUndefined();
    expect(spotter.report(null, { zero: 1, north: 0 }, null, 1500).sees).toEqual([]);
  });
});

// จำลองหลายเกมต่อข้อ เครื่องช้าใช้เวลาเกินห้าวินาที
describe('ความแม่นในสนามจำลอง', { timeout: 60_000 }, () => {
  // เล่นสองคนไม่มีทางลดเลือดผิดคน จึงเชื่อง่ายกว่า แลกกับการที่คนนอกถูกนับเป็นคู่แข่งบ้าง ถ้ายืนอยู่ทางเดียวกัน
  it('สองคน: รู้ว่าเป็นคู่แข่งเกือบทุกนัด และเล็งคนเดินผ่านส่วนใหญ่ไม่นับ', () => {
    expect(playMany({ players: 2 }, 10).right).toBeGreaterThan(0.95);
    const r = playMany({ players: 2, strangers: 1 }, 25);
    expect(r.right).toBeGreaterThan(0.93);
    expect(r.strangerHit).toBeLessThan(0.45);
  });
  it('สามคน: ส่วนใหญ่รู้ตัว และแทบไม่ผิดคน', () => {
    const r = playMany({}, 10);
    expect(r.shots).toBeGreaterThan(300);
    expect(r.right).toBeGreaterThan(0.9);
    expect(r.wrong).toBeLessThan(0.02);
    expect(playMany({ strangers: 1 }, 10).strangerHit).toBeLessThan(0.25);
  });
  it('สี่คน: ผิดคนยังน้อย', () => {
    const r = playMany({ players: 4 }, 10);
    expect(r.right).toBeGreaterThan(0.85);
    expect(r.wrong).toBeLessThan(0.03);
  });
  it('กล้องส่องทีละส่วนของภาพ: ไม่ทำให้ชี้ผิดคนมากขึ้น', () => {
    expect(playMany({ players: 2, scan: true }, 6).wrong).toBe(0);
    const r = playMany({ scan: true }, 10);
    expect(r.right).toBeGreaterThan(0.9);
    expect(r.wrong).toBeLessThan(0.02);
  });
  it('เซนเซอร์แย่: ยอมบอกว่าไม่ชัด มากกว่าชี้ผิด', () => {
    const r = playMany({ compassError: null, poseError: 40, poseFlip: 0.15, detect: 0.7 }, 10);
    expect(r.unsure).toBeGreaterThan(r.wrong * 4);
    expect(r.wrong).toBeLessThan(0.06);
  });
});
