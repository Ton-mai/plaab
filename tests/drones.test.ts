import { describe, expect, it } from 'vitest';
import { CONFIG } from '../src/config';
import { type Airspace, DroneField, type Vec3 } from '../src/core/drones';
import { GUNS } from '../src/core/guns';
import { cameraRotation, focalLength, forward, heading, project, Steadicam, toCamera } from '../src/core/orientation';

const air = (heading = 0, turnRate = 0, anchored = true): Airspace => ({ heading, spread: 48, pitch: [-6, 20], anchored, turnRate });

/** สุ่มแบบคงที่ ให้ผลเทสต์เหมือนเดิมทุกครั้ง */
function seeded(seed = 7): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
function flying(count = 3): DroneField {
  const field = new DroneField({ ...CONFIG.drones, count }, seeded());
  for (let i = 0; i < 300; i++) field.update(16, air());
  return field;
}
const unit = (v: Vec3): Vec3 => {
  const n = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / n, y: v.y / n, z: v.z / n };
};
/** เล็งห่างจากกลางโดรนไปทางขวาและขึ้นบน หน่วยเมตร */
const aimAt = (p: Vec3, right = 0, up = 0): Vec3 => {
  const flat = Math.hypot(p.x, p.z);
  return unit({ x: p.x + (-p.z / flat) * right, y: p.y + up, z: p.z + (p.x / flat) * right });
};

const gun = GUNS.laser;
describe('DroneField', () => {
  it('ทยอยเข้ามาจนครบ และอยู่ในช่วงระยะกับมุมที่กำหนด', () => {
    const field = new DroneField(CONFIG.drones, seeded());
    field.update(16, air());
    expect(field.drones.filter((d) => d.state === 'flying')).toHaveLength(1);
    for (let i = 0; i < 300; i++) field.update(16, air());
    for (let i = 0; i < 2000; i++) {
      field.update(16, air());
      for (const { state, position: p } of field.drones) {
        expect(state).toBe('flying');
        const yaw = (Math.atan2(-p.x, -p.z) * 180) / Math.PI;
        expect(Math.abs(yaw)).toBeLessThanOrEqual(CONFIG.drones.leash + CONFIG.drones.roam);
        const distance = Math.hypot(p.x, p.y, p.z);
        expect(distance).toBeGreaterThan(CONFIG.drones.distance[0] - 0.1);
        expect(distance).toBeLessThan(CONFIG.drones.distance[1] + 0.1);
      }
    }
  });

  it('แก้วตาแรงกว่าตัว และนอกตัวไม่โดน', () => {
    const [drone] = flying(1).drones;
    const field = flying(1);
    expect(field.find(aimAt(drone!.position))?.zone).toBe('head');
    expect(field.find(aimAt(drone!.position, 0.35))?.zone).toBe('body');
    expect(field.find(aimAt(drone!.position, -0.35))?.zone).toBe('body');
    expect(field.find(aimAt(drone!.position, 0.6))).toBeNull();
    // แบนกว่ากว้าง
    expect(field.find(aimAt(drone!.position, 0, 0.4))).toBeNull();
    const p = drone!.position;
    expect(field.find(unit({ x: -p.x, y: -p.y, z: -p.z }))).toBeNull();
  });

  it('ยิงจนตก นับหนึ่งครั้ง ยิงซ้ำไม่ได้ แล้วกลับมาเลือดเต็ม', () => {
    const field = flying(1);
    const drone = field.drones[0]!;
    const aim = aimAt(drone.position, 0.3);
    expect(field.shoot(aim, gun)).toMatchObject({ hit: true, zone: 'body', damage: gun.body, left: CONFIG.drones.hp - gun.body });
    field.shoot(aim, gun);
    expect(field.shoot(aim, gun)).toMatchObject({ hit: true, left: 0 });
    expect(drone.state).toBe('falling');
    expect(field.shoot(aim, gun)).toEqual({ hit: false, offBy: null });
    expect(field.downed).toBe(1);
    const y = drone.position.y;
    field.update(500, air());
    expect(drone.position.y).toBeLessThan(y);
    field.update(CONFIG.drones.fallMs, air());
    field.update(CONFIG.drones.respawnMs, air());
    expect(drone).toMatchObject({ state: 'flying', hp: CONFIG.drones.hp });
  });

  it('ซ้อนกันสองลำ โดนลำที่อยู่ใกล้', () => {
    const field = flying(2);
    field.drones[0]!.position = { x: 0, y: 0, z: -4 };
    field.drones[1]!.position = { x: 0, y: 0, z: -3 };
    expect(field.shoot({ x: 0, y: 0, z: -1 }, gun)).toMatchObject({ hit: true, slot: 1 });
  });

  it('พลาด บอกว่าห่างกี่องศา', () => {
    const field = flying(1);
    field.drones[0]!.position = { x: 0, y: 0, z: -4 };
    const shot = field.shoot({ x: Math.sin(0.3), y: 0, z: -Math.cos(0.3) }, gun);
    expect(shot.hit).toBe(false);
    if (!shot.hit) expect(shot.offBy).toBeCloseTo((0.3 * 180) / Math.PI, 3);
  });

  const yawOf = (p: Vec3) => (Math.atan2(-p.x, -p.z) * 180) / Math.PI;

  it('หันไปไกลแล้วโดรนย้ายมาหา หันแค่นิดเดียวอยู่ที่เดิม', () => {
    const field = flying();
    const before = field.drones.map((d) => yawOf(d.position));
    for (let i = 0; i < 60; i++) field.update(16, air(0.35));
    field.drones.forEach((d, i) => expect(Math.abs(yawOf(d.position) - before[i]!)).toBeLessThan(CONFIG.drones.roam + 0.1));
    for (let i = 0; i < 900; i++) field.update(16, air(2.6));
    for (const { position } of field.drones) {
      const off = ((yawOf(position) - (2.6 * 180) / Math.PI + 540) % 360) - 180;
      expect(Math.abs(off)).toBeLessThan(CONFIG.drones.leash + CONFIG.drones.roam);
    }
  });

  it('โดรนหยุดนิ่งในห้องระหว่างหันกล้องเร็ว แล้วบินต่อ', () => {
    const field = flying();
    const before = field.drones.map((d) => ({ ...d.position }));
    for (let i = 0; i < 200; i++) field.update(16, air(i / 100, 60));
    expect(field.drones.map((d) => ({ ...d.position }))).toEqual(before);
    expect(field.drones.map((d) => Math.abs(d.drift))).toEqual([0, 0, 0]);
    for (let i = 0; i < 200; i++) field.update(16, air());
    expect(field.drones.map((d) => ({ ...d.position }))).not.toEqual(before);
  });

  it('ไม่มีเซนเซอร์ บินข้ามจอต่อเนื่องไม่หยุดลอย', () => {
    const field = new DroneField({ ...CONFIG.drones, count: 1 }, seeded());
    let still = 0;
    for (let i = 0; i < 2000; i++) {
      const { x } = field.drones[0]!.position;
      field.update(16, air(0, 0, false));
      if (i > 200) still = field.drones[0]!.position.x === x ? still + 1 : 0;
      expect(still).toBeLessThan(5);
    }
  });
});

describe('Steadicam', () => {
  const cfg = { cameraLagMs: 80, steadyMs: [90, 8], freezeTurn: [8, 30] } as const;
  const turn = (yawAt: (ms: number) => number) => {
    const cam = new Steadicam(cfg);
    const out: { at: number; yaw: number; rate: number }[] = [];
    for (let at = 0; at <= 1500; at += 16) {
      cam.add(cameraRotation(yawAt(at), 90, 0, 0), at);
      const r = cam.read(at + 1)!;
      out.push({ at, yaw: (heading(r.rotation) * 180) / Math.PI, rate: r.turnRate });
    }
    return out;
  };

  it('ยังไม่มีข้อมูลคืน null', () => expect(new Steadicam(cfg).read(0)).toBeNull());

  it('หันเร็วคงที่ ทิศตามหลังเท่าความช้าของภาพกล้อง', () => {
    const { at, yaw, rate } = turn((ms) => ms * 0.09).at(-1)!;
    expect(rate).toBeCloseTo(90, 0);
    expect(Math.abs(yaw - (at - cfg.cameraLagMs) * 0.09)).toBeLessThan(1.2);
  });

  it('ถือนิ่งมือสั่น ทิศแทบไม่ขยับ', () => {
    const late = turn((ms) => ((ms / 16) % 2 ? 0.15 : -0.15)).slice(40).map((o) => o.yaw);
    expect(Math.max(...late) - Math.min(...late)).toBeLessThan(0.12);
  });
});

describe('ทิศกล้องจากเซนเซอร์', () => {
  const near = (v: Vec3, x: number, y: number, z: number) => {
    expect(v.x).toBeCloseTo(x);
    expect(v.y).toBeCloseTo(y);
    expect(v.z).toBeCloseTo(z);
  };

  it('วางหงายกล้องหลังมองพื้น ตั้งขึ้นมองไปข้างหน้า', () => {
    near(forward(cameraRotation(0, 0, 0, 0)), 0, -1, 0);
    near(forward(cameraRotation(0, 90, 0, 0)), 0, 0, -1);
  });

  it('หมุนตัวไปทางซ้าย heading เป็นบวก', () => {
    expect(heading(cameraRotation(30, 90, 0, 0))).toBeCloseTo(Math.PI / 6);
  });

  it('ถือแนวนอนทั้งสองด้าน มองไปข้างหน้าและขอบบนของจอชี้ขึ้น', () => {
    // หมุนเครื่องทวนเข็ม: จอ 90 องศา ขอบซ้ายของเครื่องอยู่ล่าง gamma -90 / หมุนตามเข็ม: 270 gamma 90
    for (const [gamma, angle] of [[-90, 90], [90, 270], [90, -90]] as const) {
      const q = cameraRotation(0, 0, gamma, angle);
      expect(forward(q).y).toBeCloseTo(0);
      const up = toCamera({ x: 0, y: 1, z: 0 }, q);
      near(up, 0, 1, 0);
    }
  });

  it('สิ่งที่กลางจอชี้อยู่ ฉายลงกลางจอพอดี และโดนยิงพอดี', () => {
    const q = cameraRotation(40, 10, -75, 90);
    const aim = forward(q);
    const view = { width: 844, height: 390 };
    const p = project(toCamera({ x: aim.x * 4, y: aim.y * 4, z: aim.z * 4 }, q), 650, view)!;
    expect(p.x).toBeCloseTo(422);
    expect(p.y).toBeCloseTo(195);
    expect(p.pixelsPerMetre).toBeCloseTo(162.5);
  });

  it('ขวาและบนของห้องอยู่ขวาและบนของจอ ข้างหลังไม่ฉาย', () => {
    const level = cameraRotation(0, 90, 0, 0);
    const view = { width: 844, height: 390 };
    const p = project(toCamera({ x: 1, y: 0.5, z: -4 }, level), 600, view)!;
    expect(p.x).toBeCloseTo(572);
    expect(p.y).toBeCloseTo(120);
    expect(project(toCamera({ x: 0, y: 0, z: 3 }, level), 600, view)).toBeNull();
  });

  it('ขอบภาพด้านยาวตรงกับมุมกว้างของกล้อง ทั้งแนวนอนและแนวตั้ง', () => {
    const f = focalLength({ width: 1280, height: 720 }, 66);
    expect((Math.atan(640 / f) * 180) / Math.PI).toBeCloseTo(33);
    expect(focalLength({ width: 720, height: 1280 }, 66)).toBeCloseTo(f);
  });
});
