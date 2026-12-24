import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { turned, type XY } from '../three/kit';
import type { GunModel, ReloadMotion } from './model';
import { MuzzleFlash } from './flash';
import { Builder, createMaterials, gloveHand, gripHand, paint } from './parts';

/** หยิบลูกซองยัดเข้าช่องใต้โครงทีละนัด แล้วชักกระโจมมือ */
const RELOAD: ReloadMotion = {
  gun: [
    [0, 0, 0, 0, 0, 0, 0], [0.1, -0.3, 0.34, 0.1, 0.2, -0.18, 0.95], [0.22, -0.3, 0.34, 0.1, 0.2, -0.18, 0.95], [0.3, -0.3, 0.37, 0.09, 0.22, -0.18, 0.95], [0.34, -0.3, 0.34, 0.1, 0.2, -0.18, 0.95],
    [0.74, -0.3, 0.34, 0.1, 0.2, -0.18, 0.95], [0.84, -0.14, 0.14, 0.06, 0.08, -0.08, 0.1], [0.88, -0.12, 0.12, 0.14, 0.1, -0.08, 0.08], [0.93, -0.12, 0.16, 0.0, 0.02, -0.06, 0.05], [1, 0, 0, 0, 0, 0, 0],
  ],
  mag: [[0, 0, 0, 0, 0, 0], [0.1, -1.3, -3.4, -1.2, 0.5, 0], [0.11, -1.3, -3.4, -1.2, 0.5, 1], [0.22, -0.55, -0.45, 0, 0.3, 1], [0.3, 0.35, 0.12, 0, 0, 1], [0.305, 0.35, 0.12, 0, 0, 0], [0.34, -1.3, -3.4, -1.2, 0.5, 0], [1, -1.3, -3.4, -1.2, 0.5, 0]],
  hand: [
    [0, 0, 0, 0, 0, 0, 0], [0.1, -4.15, -4.0, -1.2, 0.5, 0, 0], [0.22, -3.4, -1.05, 0, 0.3, 0, 0], [0.3, -2.5, -0.5, 0, 0, 0, 0], [0.34, -4.15, -4.0, -1.2, 0.5, 0, 0],
    [0.74, -4.15, -4.0, -1.2, 0.5, 0, 0], [0.83, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0],
  ],
  action: [[0, 0], [0.84, 0], [0.885, 1], [0.895, 1], [0.94, 0]],
  loop: [0.1, 0.34, 0.74],
  cues: [[0.29, 'shell'], [0.86, 'rack'], [0.92, 'charge']],
};

/** ปืนลูกซองปั๊ม: ลำกล้องหนา หลอดกระสุนใต้ลำกล้อง กระโจมมือชักได้ และลูกสำรองข้างโครง */
export function buildShotgun(): GunModel {
  const root = new THREE.Group();
  const m = createMaterials();
  const hull = new THREE.MeshPhysicalMaterial({ color: '#d8400c', roughness: 0.42, clearcoat: 0.4 });
  const b = new Builder(m);
  const shell = (x: number, y: number, z: number, vertical = false) => {
    const turn = (g: THREE.BufferGeometry) => (vertical ? g.rotateZ(Math.PI / 2) : g);
    b.add(turn(turned([[0, 0], [0, 0.112], [0.03, 0.112], [0.045, 0.1], [0.2, 0.1], [0.2, 0]], 20)), m.brass, x, y, z);
    b.add(turn(turned([[0.19, 0], [0.19, 0.098], [0.62, 0.098], [0.65, 0.085], [0.65, 0.05], [0.63, 0]], 20)), hull, x, y, z);
  };

  // ---- ลำกล้อง หลอดกระสุน และรางเล็ง ----
  b.lathe([[1.1, 0], [1.1, 0.17], [1.7, 0.16], [2.1, 0.135], [6.3, 0.13], [6.32, 0.12], [6.32, 0.095], [5.9, 0.09], [5.9, 0]], m.steel, 0.14);
  b.add(new THREE.CircleGeometry(0.092, 28).rotateY(Math.PI / 2), m.dark, 5.95, 0.14);
  b.lathe([[1.1, 0], [1.1, 0.125], [5.4, 0.125], [5.4, 0.15], [5.44, 0.165], [5.62, 0.165], [5.66, 0.14], [5.7, 0.08], [5.7, 0]], m.steel, -0.17);
  b.plate([[5.04, 0.3], [5.24, 0.3], [5.24, -0.33], [5.04, -0.33]], 0.3, m.frame, { radius: 0.05, bevel: 0.05 });
  b.plate([[1.4, 0.32], [6.1, 0.3], [6.1, 0.34], [1.4, 0.36]], 0.09, m.steel, { radius: 0.008, bevel: 0.006 });
  for (let i = 0; i < 9; i++) b.add(new THREE.BoxGeometry(0.08, 0.08, 0.05), m.steel, 1.6 + i * 0.54, 0.29);
  b.plate([[5.86, 0.32], [6.08, 0.32], [6.05, 0.44], [5.98, 0.46], [5.92, 0.42]], 0.05, m.steel, { radius: 0.02, bevel: 0.012 });
  b.add(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 12).rotateZ(Math.PI / 2), m.lit, 5.98, 0.46);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(6.36, 0.14, 0);
  root.add(muzzle);

  // ---- โครงปืน ----
  b.plate([[-1.2, -0.3], [-1.24, 0.1], [-1.08, 0.3], [-0.7, 0.36], [1.24, 0.36], [1.32, 0.28], [1.32, -0.34], [1.22, -0.42], [-1.02, -0.42]], 0.42, m.frame, { radius: 0.07, bevel: 0.09 });
  b.plate([[0.1, -0.06], [1.02, -0.06], [1.02, 0.2], [0.1, 0.2]], 0.03, m.dark, { radius: 0.06, bevel: 0.006, z: 0.213 });
  b.plate([[0.14, -0.02], [0.98, -0.02], [0.98, 0.16], [0.14, 0.16]], 0.03, m.bright, { radius: 0.05, bevel: 0.006, z: 0.219 });
  // ช่องใส่ลูกด้านล่าง
  b.plate([[-0.02, -0.4], [0.98, -0.4], [0.98, -0.445], [-0.02, -0.445]], 0.25, m.dark, { radius: 0.02, bevel: 0.008 });
  b.plate([[0.0, -0.42], [0.86, -0.42], [0.9, -0.46], [0.04, -0.48]], 0.18, m.steel, { radius: 0.015, bevel: 0.008 });
  b.rail(-0.7, 1.2, 0.41);
  b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 20), m.lit, -0.92, 0.36);
  for (const [x, y] of [[-0.5, -0.26], [0.0, -0.28], [1.16, 0.06]] as const) b.pin(x, y, 0.21, 0.045, false);
  b.trigger(-0.38, -0.4, { width: 0.76, drop: 0.42 });
  b.decal(root, -0.52, 0.06, 0.212, 0.66, 'RW-M6  12 GA');

  // ---- ลูกสำรองข้างซ้าย ----
  b.plate([[0.02, -0.16], [1.18, -0.16], [1.18, 0.06], [0.02, 0.06]], 0.06, m.rubber, { radius: 0.03, bevel: 0.015, z: -0.24 });
  for (let i = 0; i < 4; i++) shell(0.17 + i * 0.28, -0.38, -0.34, true);
  for (let i = 0; i < 4; i++) b.add(new THREE.TorusGeometry(0.112, 0.022, 8, 24, Math.PI).rotateX(Math.PI / 2).rotateY(0), m.rubber, 0.17 + i * 0.28, -0.05, -0.34);

  // ---- ด้ามจับ ----
  b.plate([[-0.86, -0.34], [-1.3, -0.3], [-1.44, -0.52], [-1.74, -1.42], [-1.7, -1.54], [-1.28, -1.62], [-1.2, -1.52], [-0.98, -0.8], [-0.82, -0.58]], 0.35, m.shell, { radius: 0.09, bevel: 0.09 });
  b.cheek([[-1.06, -0.62], [-1.38, -0.6], [-1.62, -1.38], [-1.28, -1.46]], 0.17, m.rubber, { thick: 0.03, radius: 0.05 });
  b.build(root);

  // ---- กระโจมมือชัก ----
  const action = new THREE.Group();
  root.add(action);
  b.lathe([[2.34, 0.13], [2.34, 0.23], [2.4, 0.26], [3.86, 0.26], [3.92, 0.23], [3.92, 0.13]], m.shell, -0.17, 0, 32);
  b.plate([[2.4, -0.12], [3.86, -0.12], [3.8, -0.44], [2.46, -0.44]], 0.46, m.shell, { radius: 0.07, bevel: 0.11 });
  for (let i = 0; i < 9; i++) b.add(new RoundedBoxGeometry(0.06, 0.27, 0.5, 2, 0.02), m.shell, 2.56 + i * 0.142, -0.26);
  for (const z of [0.13, -0.13]) b.add(new RoundedBoxGeometry(1.5, 0.04, 0.02, 1, 0.006), m.steel, 1.7, -0.14, z);
  b.build(action);

  // ---- ลูกที่มือถือมาใส่ ----
  const mag = new THREE.Group();
  root.add(mag);
  shell(-0.1, -0.56, 0);
  b.build(mag);

  // ---- พานท้าย ----
  const stock = new THREE.Group();
  root.add(stock);
  const butt: XY[] = [[-1.16, 0.2], [-1.7, 0.16], [-4.0, 0.06], [-4.06, 0.0], [-4.14, -1.02], [-4.02, -1.1], [-3.7, -1.02], [-2.0, -0.34], [-1.2, -0.32]];
  b.plate(butt, 0.36, m.shell, { radius: 0.09, bevel: 0.1, holes: [[[-2.4, -0.24], [-3.6, -0.44], [-3.66, -0.78], [-3.4, -0.7]]] });
  b.plate([[-4.04, 0.07], [-4.2, 0.02], [-4.3, -1.04], [-4.18, -1.13], [-4.1, -1.1]], 0.38, m.rubber, { radius: 0.03, bevel: 0.05 });
  b.build(stock);

  const flash = new MuzzleFlash(root, muzzle.position, { size: 1.4, lobes: 0, reach: 0, tongue: 1.9 });
  const left = gloveHand({ w: 0.25, h: 0.25 }, [3.1, -0.24, 0], [0, 0, 0], [-1.6, -9, -4.6]);
  const right = gripHand([-1.26, -0.98, 0], 0.32, [-5.4, -3.2, 1.6]);
  root.add(left.group, right.group);

  return {
    root, muzzle, stock, flash, mag, action, left, right, port: { at: [0.5, 0.08, 0.3], length: 0.62, radius: 0.1, color: '#d8400c' }, pumped: true,
    hip: { at: [0.9, -0.58, -2.6], pitch: 0.14, yaw: 1.84, roll: 0, scale: 0.35 },
    aimed: { at: [0, -0.3, -2.2], pitch: 0, yaw: Math.PI / 2, roll: 0, scale: 0.35 },
    travel: [-0.9, 0, 0],
    cycle: (ms) => (ms < 230 || ms > 640 ? 0 : Math.sin(((ms - 230) / 410) * Math.PI) ** 0.7),
    locksOpen: false,
    reload: RELOAD,
    setSkin: (colors) => paint(m, colors),
    setCharge() {},
  };
}
