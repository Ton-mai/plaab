import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { turnBetween } from '../src/core/geometry';
import { chestTurn, LM, POSE_POINTS } from '../src/core/pose';
import { Recognizer, type Sense, type Sighting } from '../src/core/recognizer';
import { GaitMeter, HeadingLog, rangeOf, StepMeter } from '../src/core/senses';
import { Spotter } from '../src/core/spotter';
import { Tracker } from '../src/core/tracker';
import { playMany } from './arena';
import { standingPose } from './helpers';

const RAD = Math.PI / 180;
const { maxTilt, headingStaleMs, alignStillMs } = CONFIG.recognition;

describe('ทิศของเครื่อง', () => {
  const held = (yaw: number, tilt = 0) => {
    const log = new HeadingLog();
    for (let t = 0; t <= 500; t += 20) log.add(yaw * RAD, tilt * RAD, t);
    return log;
  };

  it('ก่อนตั้งทิศบอกไม่ได้ ตั้งแล้วนับจากทิศนั้น', () => {
    const log = held(170);
    expect(log.at(500)).toBeNull();
    expect(log.align(500)).toBeNull();
    expect(log.at(500)).toBeCloseTo(0);
    log.add(-170 * RAD, 0, 520);
    expect(log.at(520)! / RAD).toBeCloseTo(20);
    expect(log.at(510)! / RAD).toBeCloseTo(10);
  });
  it('ตั้งทิศเทียบกับเพื่อนที่หันอยู่ 30 องศา', () => {
    const log = held(100);
    expect(log.align(500, 30 * RAD)).toBeNull();
    expect(log.at(500)! / RAD).toBeCloseTo(30);
  });
  it('ก้มเครื่อง ถือไม่นิ่ง หรือเซนเซอร์เงียบ ตั้งทิศไม่ได้', () => {
    expect(held(0, -maxTilt - 5).align(500)).toBe('tilted');
    const log = held(0);
    log.add(10 * RAD, 0, 510);
    expect(log.align(510)).toBe('moving');
    expect(log.aligned).toBe(false);
    expect(held(0).align(500 + alignStillMs + 1)).toBe('silent');
  });
  it('เซนเซอร์เงียบหรือก้มเครื่องกลางเกม ไม่เดาทิศ', () => {
    const log = held(0);
    log.align(500);
    expect(log.at(500 + headingStaleMs + 1)).toBeNull();
    log.add(0, -80 * RAD, 520);
    expect(log.at(520)).toBeNull();
    log.reset();
    expect(log.aligned).toBe(false);
  });
});

describe('อ่านคนจากภาพ', () => {
  /** ไหล่สามมิติของคนที่หันไปทางขวาของภาพ turn องศา 0 คือหันหากล้อง */
  const chest = (turn: number) => {
    const world = Array.from({ length: POSE_POINTS }, () => ({ x: 0, z: 0 }));
    world[LM.leftShoulder] = { x: 0.2 * Math.cos(turn * RAD), z: 0.2 * Math.sin(turn * RAD) };
    world[LM.rightShoulder] = { x: -0.2 * Math.cos(turn * RAD), z: -0.2 * Math.sin(turn * RAD) };
    return world;
  };

  it('ทิศอก: หันหากล้อง หันขวา หันซ้าย หันหลัง', () => {
    for (const turn of [0, 90, -90, 35]) expect(chestTurn(chest(turn)) / RAD).toBeCloseTo(turn);
    expect(Math.abs(chestTurn(chest(180)) / RAD)).toBeCloseTo(180);
    expect(chestTurn(undefined)).toBeNaN();
  });
  it('ระยะแปรผกผันกับความยาวลำตัวในภาพ', () => {
    expect(rangeOf(standingPose(500, 300, 1), 100, 1000)).toBeCloseTo(CONFIG.recognition.torsoMetres * 10);
    expect(rangeOf(standingPose(500, 300, 0.5), 50, 1000)).toBeCloseTo(CONFIG.recognition.torsoMetres * 20);
  });
  it('แยกคนยืนกับคนเดินได้ ทั้งจากขาในภาพและแรงสั่นของเครื่อง', () => {
    const gait = (swing: number) => {
      const meter = new GaitMeter();
      for (let t = 0; t <= 800; t += 100) {
        const pose = standingPose();
        pose[LM.leftAnkle] = { ...pose[LM.leftAnkle]!, y: pose[LM.leftAnkle]!.y + swing * Math.sin(t / 90) };
        meter.add(pose, 100, t);
      }
      return meter.read(800);
    };
    expect(gait(0)).toBe(0);
    expect(gait(40)).toBeGreaterThan(0.9);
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
const sense = (yaw: number | null, over: Partial<Sense> = {}): Sense => ({ yaw: yaw === null ? null : yaw * RAD, sees: [], halfFov: 33 * RAD, walking: null, ...over });
const sight = (trackId: number, bearing: number, over: Partial<Sighting> = {}): Sighting => ({ trackId, bearing: bearing * RAD, range: 3, facing: null, walking: null, ...over });
const watch = (r: Recognizer, sightings: Sighting[], senses: (Sense | null)[], ms = 1500, from = 0) => {
  for (let t = from; t <= from + ms; t += 100) r.observe(sightings, senses, t);
  return (track: number) => r.verdict(track, from + ms).id;
};

describe('ระบุคนจากเซนเซอร์', () => {
  const A = 10;
  const B = 20;

  it('อกหันทางเดียวกับเครื่องของใคร คือคนนั้น', () => {
    const who = watch(new Recognizer([A, B]), [sight(1, 10, { facing: 180 * RAD }), sight(2, -10, { facing: 60 * RAD })], [sense(60), sense(180, { halfFov: 0 })]);
    expect([who(1), who(2)]).toEqual([B, A]);
  });
  it('คนที่กล้องเห็นเราในทิศตรงข้ามพอดี คือคนนั้น แม้ดูทิศอกไม่ออก', () => {
    const facesUs = sense(180, { sees: [{ bearing: 190 * RAD, range: 3 }] });
    const seesOther = sense(180, { sees: [{ bearing: 150 * RAD, range: 1.2 }] });
    expect(watch(new Recognizer([A, B]), [sight(1, 10)], [facesUs, seesOther])(1)).toBe(A);
  });
  it('สองคนหันทางเดียวกันและไม่เห็นเรา: ไม่รู้ ไม่เดา', () => {
    const same = [sight(1, 10, { facing: 0 }), sight(2, -10, { facing: 0 })];
    const who = watch(new Recognizer([A, B]), same, [sense(0), sense(0)]);
    expect([who(1), who(2)]).toEqual([null, null]);
  });
  it('คนที่ไม่ตรงกับเครื่องไหนเลยไม่ใช่ผู้เล่น', () => {
    const stranger = watch(new Recognizer([A, B]), [sight(1, 0, { facing: 180 * RAD })], [sense(0), sense(20)]);
    expect(stranger(1)).toBeNull();
  });
  describe('เล่นสองคน', () => {
    const facesUs = sense(180, { sees: [{ bearing: 180 * RAD, range: 3 }] });
    it('เห็นคนเดียวก็ยังไม่ใช่คู่แข่ง จนกว่าหลักฐานจะตรง', () => {
      expect(watch(new Recognizer([A]), [sight(1, 0)], [sense(null)])(1)).toBeNull();
      expect(watch(new Recognizer([A]), [sight(1, 0, { facing: 180 * RAD })], [facesUs])(1)).toBe(A);
    });
    it('คู่แข่งกับคนเดินผ่านอยู่ในภาพพร้อมกัน เลือกถูกคน', () => {
      const both = [sight(1, -15, { facing: 90 * RAD, range: 2 }), sight(2, 0, { facing: 180 * RAD })];
      const who = watch(new Recognizer([A]), both, [facesUs]);
      expect([who(1), who(2)]).toEqual([null, A]);
    });
    it('เห็นคนนอกมาสักพัก คนใหม่ที่โผล่มาต้องพิสูจน์มากขึ้น', () => {
      const first = (r: Recognizer) => {
        r.observe([sight(9, 0)], [sense(null)], 30000);
        return r.verdict(9, 30000).odds[0]!;
      };
      const crowded = new Recognizer([A]);
      watch(crowded, [sight(1, 0, { facing: 0 })], [sense(180)], 20000);
      const alone = new Recognizer([A]);
      watch(alone, [sight(1, 0, { facing: 180 * RAD })], [facesUs], 20000);
      expect(first(crowded)).toBeLessThan(0.5);
      expect(first(alone)).toBeGreaterThan(0.85);
    });
  });
  it('หมุนตัวพร้อมกับไจโรของใคร คือคนนั้น แม้ทิศกลางเพี้ยน', () => {
    const r = new Recognizer([A, B], { ...CONFIG.recognition, facingMistake: 1 } as unknown as typeof CONFIG.recognition);
    for (let t = 0; t <= 4000; t += 100) {
      const swing = 70 * Math.sin(t / 500);
      r.observe([sight(1, 0, { facing: swing * RAD })], [sense(swing + 90), sense(0)], t);
    }
    expect(r.verdict(1, 4000).id).toBe(A);
  });
  it('คนที่ก้าวเดินคือคนที่เครื่องสั่น', () => {
    const { odds } = (() => {
      const r = new Recognizer([A, B]);
      watch(r, [sight(1, 0, { walking: 1 })], [sense(null, { walking: 0 }), sense(null, { walking: 1 })], 3000);
      return r.verdict(1, 3000);
    })();
    expect(odds[1]).toBeGreaterThan(odds[0]! * 5);
  });
  it('คนเดินบังกันแล้วอาจสลับตัว: ไม่เชื่อชื่อเดิมจนกว่าจะพิสูจน์ใหม่', () => {
    const r = new Recognizer([A, B]);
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
    const r = new Recognizer([A, B]);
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

describe('จากภาพถึงชื่อคน', () => {
  it('คนทางขวาของภาพที่หันหาเรา ตรงกับเพื่อนที่เครื่องหันมาทางเรา', () => {
    const spotter = new Spotter([7, 8]);
    const tracker = new Tracker();
    const eye = { yaw: 20 * RAD, focalPx: 985, centreX: 640, width: 1280 };
    // 7 หันมาหาเราและเห็นเรา 8 หันไปทางเดียวกับเรา
    const range = rangeOf(standingPose(985), 100, eye.focalPx);
    for (let t = 0; t <= 1500; t += 100) {
      spotter.hear(7, sense(180, { sees: [{ bearing: 180.7 * RAD, range }] }), t);
      spotter.hear(8, sense(0), t);
      tracker.update([standingPose(985)], t, [0]);
      spotter.see(tracker.tracks, eye, t);
    }
    const id = tracker.tracks[0]!.id;
    expect(spotter.verdict(id, 1500).id).toBe(7);
    // ขวา 345 px ที่โฟกัส 985 คือ 19.3 องศา ทิศจึงเหลือราว 0.7
    const [seen] = spotter.report(20 * RAD, null, 1500).sees;
    expect(seen!.bearing / RAD).toBeCloseTo(0.7, 0);
    expect(spotter.report(null, null, 1500 + CONFIG.recognition.staleMs).sees).toEqual([]);
  });
  it('เรายังไม่ตั้งทิศ บอกไม่ได้ว่าเป็นใคร', () => {
    const spotter = new Spotter([7, 8]);
    const tracker = new Tracker();
    for (let t = 0; t <= 1500; t += 100) {
      spotter.hear(7, sense(180), t);
      tracker.update([standingPose()], t, [0]);
      spotter.see(tracker.tracks, { yaw: null, focalPx: 985, centreX: 640, width: 1280 }, t);
    }
    expect(spotter.verdict(tracker.tracks[0]!.id, 1500).id).toBeNull();
    expect(spotter.report(null, null, 1500).sees).toEqual([]);
  });
});

describe('ความแม่นในสนามจำลอง', () => {
  it('สองคน: รู้ว่าเป็นคู่แข่งเกือบทุกนัด และคนเดินผ่านแทบไม่โดน', () => {
    expect(playMany({ players: 2 }, 10).right).toBeGreaterThan(0.9);
    const r = playMany({ players: 2, strangers: 1 }, 10);
    expect(r.right).toBeGreaterThan(0.8);
    expect(r.strangerHit).toBeLessThan(0.17);
  });
  it('สามคน: ส่วนใหญ่รู้ตัว และแทบไม่ผิดคน', () => {
    const r = playMany({}, 10);
    expect(r.shots).toBeGreaterThan(300);
    expect(r.right).toBeGreaterThan(0.8);
    expect(r.wrong).toBeLessThan(0.015);
    expect(playMany({ strangers: 1 }, 10).strangerHit).toBeLessThan(0.2);
  });
  it('สี่คน: ผิดคนยังน้อย', () => {
    const r = playMany({ players: 4 }, 10);
    expect(r.right).toBeGreaterThan(0.68);
    expect(r.wrong).toBeLessThan(0.03);
  });
  it('เซนเซอร์แย่: ยอมบอกว่าไม่ชัด มากกว่าชี้ผิด', () => {
    const r = playMany({ alignError: 12, poseError: 40, poseFlip: 0.15, detect: 0.7 }, 10);
    expect(r.unsure).toBeGreaterThan(r.wrong * 4);
    expect(r.wrong).toBeLessThan(0.06);
  });
});
