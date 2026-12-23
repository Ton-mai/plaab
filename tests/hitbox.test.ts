import { describe, expect, it } from 'vitest';
import { contains } from '../src/core/geometry';
import { buildHitbox } from '../src/core/hitbox';
import { decodePoses, LM } from '../src/core/pose';
import { standingPose } from './helpers';

describe('buildHitbox', () => {
  it('หัวและลำตัวครอบจุดที่ควรครอบ', () => {
    const box = buildHitbox(standingPose())!;
    expect(contains(box.head!, { x: 500, y: 250 })).toBe(true);
    expect(contains(box.head!, { x: 500, y: 300 })).toBe(false);
    expect(contains(box.body!, { x: 500, y: 350 })).toBe(true);
    expect(contains(box.body!, { x: 500, y: 570 })).toBe(true);
    expect(contains(box.body!, { x: 500, y: 250 })).toBe(false);
    expect(contains(box.body!, { x: 600, y: 350 })).toBe(false);
  });

  it('ขนาดกรอบเป็นสัดส่วนกับระยะใกล้ไกล', () => {
    const near = buildHitbox(standingPose(500, 300, 2))!;
    const far = buildHitbox(standingPose(500, 300, 0.5))!;
    expect(near.head!.height / far.head!.height).toBeCloseTo(4);
    expect(near.body!.width / far.body!.width).toBeCloseTo(4);
    expect(near.size / far.size).toBeCloseTo(4);
  });

  it('หันข้างแล้วกรอบไม่หดเหลือเส้นเดียว', () => {
    const pose = standingPose().map((p) => ({ ...p, x: 500 }));
    const box = buildHitbox(pose)!;
    expect(box.body!.width).toBeGreaterThanOrEqual(50);
    expect(box.head!.width).toBeGreaterThan(30);
  });

  it('กางขาแล้วเท้าไม่ดันกรอบให้กว้าง แต่กรอบยังยาวถึงเท้า', () => {
    const pose = standingPose();
    const before = buildHitbox(pose)!.body!;
    pose[LM.leftAnkle]!.x = 700;
    pose[LM.rightAnkle]!.x = 300;
    const after = buildHitbox(pose)!.body!;
    expect(after.width).toBe(before.width);
    expect(after.y + after.height).toBeGreaterThan(580);
  });

  it('กางแขนแล้วกรอบไม่กว้างขึ้น', () => {
    const pose = standingPose();
    const before = buildHitbox(pose)!.body!.width;
    pose[15] = { x: 700, y: 300, visibility: 1 };
    pose[16] = { x: 300, y: 300, visibility: 1 };
    expect(buildHitbox(pose)!.body!.width).toBe(before);
  });

  it('เห็นแค่ครึ่งบน ประมาณลำตัวจากไหล่', () => {
    const pose = standingPose();
    for (let i = LM.leftHip; i <= LM.rightToe; i++) pose[i]!.visibility = 0.1;
    const box = buildHitbox(pose)!;
    expect(box.body!.y + box.body!.height).toBeGreaterThanOrEqual(300 + 80 * 1.4);
  });

  it('ไม่เห็นหน้าหรือหู ไม่มีกรอบหัว', () => {
    const pose = standingPose();
    for (let i = 0; i <= 10; i++) pose[i]!.visibility = 0;
    const box = buildHitbox(pose)!;
    expect(box.head).toBeNull();
    expect(box.body).not.toBeNull();
  });

  it('ไม่เห็นไหล่ คืน null', () => {
    const pose = standingPose();
    pose[LM.leftShoulder]!.visibility = 0;
    pose[LM.rightShoulder]!.visibility = 0;
    expect(buildHitbox(pose)).toBeNull();
  });
});

describe('decodePoses', () => {
  it('แยกหลายคนและคูณขนาดวิดีโอ', () => {
    const data = new Float32Array(33 * 3 * 2);
    data.set([0.5, 0.25, 0.75], 0);
    data.set([1, 1, 0.5], 33 * 3);
    const poses = decodePoses(data, { x: 0, y: 0, width: 1280, height: 720 });
    expect(poses).toHaveLength(2);
    expect(poses[0]![0]).toEqual({ x: 640, y: 180, visibility: 0.75 });
    expect(poses[1]![0]).toEqual({ x: 1280, y: 720, visibility: 0.5 });
  });

  it('ตรวจเฉพาะส่วนกลางตอนซูม แล้วแปลงกลับเป็นพิกัดเต็มภาพ', () => {
    const data = new Float32Array(33 * 3);
    data.set([0.5, 0.5, 1, 0, 1, 1], 0);
    const [pose] = decodePoses(data, { x: 320, y: 180, width: 640, height: 360 });
    expect(pose![0]).toMatchObject({ x: 640, y: 360 });
    expect(pose![1]).toMatchObject({ x: 320, y: 540 });
  });
});
