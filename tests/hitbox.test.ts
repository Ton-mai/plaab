import { describe, expect, it } from 'vitest';
import { contains } from '../src/core/geometry';
import { fitOf, readPosture, shapeOf, type Cut } from '../src/core/hitbox';
import { decodePoses, LM } from '../src/core/pose';
import { personBox, standingPose } from './helpers';

const hide = (pose: ReturnType<typeof standingPose>, ...points: number[]) => points.forEach((i) => (pose[i]!.visibility = 0.1));
const WHOLE: Cut = { left: false, right: false, top: false, bottom: false };

describe('readPosture', () => {
  it('หัวอยู่เหนือไหล่ และทุกอย่างเป็นสัดส่วนกับระยะใกล้ไกล', () => {
    const { head, torso } = readPosture(standingPose())!;
    expect(contains(head!, { x: 500, y: 250 })).toBe(true);
    expect(contains(head!, { x: 500, y: 300 })).toBe(false);
    expect(torso).toBe(100);
    const [near, far] = [2, 0.5].map((scale) => readPosture(standingPose(500, 300, scale))!);
    expect(near!.head!.height / far!.head!.height).toBeCloseTo(4);
    expect(near!.torso! / far!.torso!).toBeCloseTo(4);
    expect(near!.hands).toBeCloseTo(far!.hands!);
  });

  it('หันข้างแล้วหัวไม่หดเหลือเส้นเดียว', () => {
    expect(readPosture(standingPose().map((p) => ({ ...p, x: 500 })))!.head!.width).toBeGreaterThan(30);
  });

  it('มือยกกับมือห้อย และเท้าห่างกันเท่าไร', () => {
    const pose = standingPose();
    expect(readPosture(pose)!.hands).toBeCloseTo(0.2);
    pose[LM.leftWrist]!.y = pose[LM.rightWrist]!.y = 400;
    expect(readPosture(pose)!.hands).toBeCloseTo(1);
    expect(readPosture(pose)!.stride).toEqual({ x: 0.5, y: 0 });
  });

  it('ไม่เห็นส่วนไหน ไม่เดาส่วนนั้น', () => {
    const pose = standingPose();
    hide(pose, LM.leftHip, LM.rightHip, LM.leftWrist, LM.rightWrist, LM.leftAnkle);
    expect(readPosture(pose)).toMatchObject({ torso: null, hands: null, stride: null });
    hide(pose, ...Array.from({ length: 11 }, (_, i) => i));
    expect(readPosture(pose)!.head).toBeNull();
    hide(pose, LM.leftShoulder, LM.rightShoulder);
    expect(readPosture(pose)).toBeNull();
  });
});

describe('fitOf', () => {
  it('โครงของคนนี้อยู่ในกรอบ โครงของคนข้าง ๆ หรือที่วาดมั่วไม่อยู่', () => {
    expect(fitOf(standingPose(500), personBox(500))).toBe(1);
    expect(fitOf(standingPose(700), personBox(500))).toBe(0);
    expect(fitOf(standingPose(500, 300, 3), personBox(500))).toBeLessThan(0.75);
  });
});

describe('shapeOf', () => {
  const box = personBox();
  const { head } = readPosture(standingPose())!;

  it.each([['เห็นหัวจากโครงร่าง', head], ['ประมาณจากกรอบ', null]])('ไม่มีช่องว่างตรงคอ ยิงตั้งแต่หัวถึงเท้าโดนตลอดแนว: %s', (_, known) => {
    const shape = shapeOf(box, WHOLE, 100, known);
    for (let y = 235; y < 585; y += 2) expect(contains(shape.head!, { x: 500, y }) || contains(shape.body, { x: 500, y }), `y ${y}`).toBe(true);
  });

  it('อากาศข้างหัวไม่ใช่ตัว แม้อยู่ในกรอบของตัวหาคน', () => {
    const shape = shapeOf(box, WHOLE, 100, head);
    const beside = { x: box.x + 12, y: box.y + 10 };
    expect(contains(box, beside)).toBe(true);
    expect(contains(shape.head!, beside) || contains(shape.body, beside)).toBe(false);
  });

  it('ขอบภาพตัดไว้ด้านไหน ตัวยาวต่อออกไปด้านนั้น', () => {
    const shape = shapeOf(box, { ...WHOLE, bottom: true, right: true }, 100, head);
    expect(contains(shape.body, { x: 500, y: 650 })).toBe(true);
    expect(contains(shape.body, { x: 565, y: 450 })).toBe(true);
    expect(contains(shape.body, { x: 440, y: 450 })).toBe(false);
  });

  it('ยืนชิดจนหัวหลุดจอ ไม่เดาว่าหัวอยู่ไหน ทั้งกรอบคือตัว', () => {
    const shape = shapeOf(box, { ...WHOLE, top: true }, 100, null);
    expect(shape.head).toBeNull();
    expect(contains(shape.body, { x: 500, y: box.y })).toBe(true);
  });

  it('คนผอมหรือหันข้าง ตัวไม่แคบกว่าที่เล็งโดนได้', () => {
    expect(shapeOf({ ...box, width: 50 }, WHOLE, 100, head).body.width).toBeGreaterThanOrEqual(45);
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
