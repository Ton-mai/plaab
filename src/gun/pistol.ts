import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { outline, type XY } from '../three/kit';
import type { GunModel, ReloadMotion } from './model';
import { MuzzleFlash } from './flash';
import { Builder, cartridge, createMaterials, gloveHand, gripHand, paint, slab } from './parts';

/** ซองหล่นจากด้าม เสียบซองใหม่จากข้างล่าง แล้วชักสไลด์จากด้านบน */
const RELOAD: ReloadMotion = {
  gun: [
    [0, 0, 0, 0, 0, 0, 0], [0.14, -0.24, 0.3, -0.05, 0.3, 0.12, 0.42], [0.34, -0.24, 0.32, -0.05, 0.34, 0.12, 0.5], [0.5, -0.24, 0.3, -0.05, 0.3, 0.12, 0.44], [0.55, -0.24, 0.38, -0.05, 0.36, 0.12, 0.44],
    [0.7, -0.2, 0.2, 0.05, 0.02, -0.1, 0.1], [0.78, -0.18, 0.2, 0.12, 0.05, -0.1, 0.06], [0.84, -0.22, 0.2, 0.0, -0.02, -0.08, 0.06], [1, 0, 0, 0, 0, 0, 0],
  ],
  // เอียงตามแนวด้ามปืน
  mag: [[0, 0, 0, 0, 0, 1], [0.12, 0, 0, 0, 0, 1], [0.24, -1.2, -4.2, 0, 0.5, 1], [0.27, -1.2, -4.2, 0, 0.5, 0], [0.29, -0.9, -3.4, -0.9, 0, 0], [0.3, -0.9, -3.4, -0.9, 0, 1], [0.47, -0.3, -1.05, 0, 0, 1], [0.55, 0, 0, 0, 0, 1]],
  hand: [
    [0, 0, 0, 0, 0, 0, 0], [0.12, 0.3, -1.6, -0.6, -0.2, 0, 0], [0.28, -0.7, -4.6, -1.2, -0.3, 0, 0], [0.3, -0.7, -4.5, -1.1, -0.3, 0, 0], [0.47, -0.32, -2.2, -0.12, -0.3, 0, 0], [0.55, -0.02, -1.16, -0.12, -0.3, 0, 0],
    [0.58, -0.02, -1.2, -0.12, -0.3, 0, 0], [0.68, -0.36, 1.12, -0.3, 0.2, 0, 1.15], [0.77, -0.96, 1.12, -0.32, 0.2, 0, 1.15], [0.81, -1.1, 1.3, -0.45, 0.2, 0, 1.15], [0.95, 0, 0, 0, 0, 0, 0],
  ],
  action: [[0, 0], [0.68, 0], [0.77, 1], [0.79, 1], [0.81, 0]],
  cues: [[0.12, 'out'], [0.53, 'in'], [0.71, 'rack'], [0.8, 'charge']],
};

/** ปืนพกกึ่งอัตโนมัติ: สไลด์เหล็กชักได้ โครงโพลิเมอร์ */
export function buildPistol(): GunModel {
  const root = new THREE.Group();
  const m = createMaterials();
  const b = new Builder(m);

  // ---- โครงและรางล่าง ----
  b.plate([[-0.98, 0.1], [1.02, 0.1], [1.02, -0.1], [0.94, -0.2], [0.3, -0.24], [-0.4, -0.24], [-0.98, -0.16]], 0.27, m.shell, { radius: 0.04, bevel: 0.035 });
  for (const x of [0.46, 0.62, 0.78]) b.addSides(() => new RoundedBoxGeometry(0.06, 0.05, 0.03, 2, 0.01), m.dark, x, -0.13, 0.13);
  // ---- ด้าม เอียงและมีลายกันลื่น ----
  const grip: XY[] = [[-0.3, -0.16], [-0.34, -0.36], [-0.52, -0.98], [-0.6, -1.42], [-0.66, -1.48], [-1.2, -1.42], [-1.24, -1.34], [-1.1, -0.86], [-1.0, -0.42], [-1.1, -0.18], [-1.22, -0.02], [-1.14, 0.08], [-0.92, 0.06]];
  b.plate(grip, 0.3, m.shell, { radius: 0.05, bevel: 0.075 });
  b.cheek([[-0.46, -0.44], [-0.96, -0.44], [-1.14, -1.3], [-0.66, -1.36]], 0.146, m.rubber, { thick: 0.03, radius: 0.06 });
  for (let i = 0; i < 6; i++) b.add(new RoundedBoxGeometry(0.03, 0.05, 0.2, 2, 0.012).rotateZ(-0.24), m.shell, -0.42 - i * 0.03, -0.5 - i * 0.13);
  b.trigger(0.12, -0.2, { width: 0.8, drop: 0.42, thick: 0.13 });
  b.addSides(() => slab(outline([[-0.42, 0.0], [-0.06, 0.0], [-0.1, 0.07], [-0.36, 0.07]], 0.02), 0.03, 0.008), m.steel, 0, 0, 0.15);
  b.addSides(() => new RoundedBoxGeometry(0.1, 0.09, 0.03, 2, 0.012), m.steel, -0.28, -0.32, 0.15);
  for (const [x, y] of [[-0.02, -0.1], [-0.78, -0.1]] as const) b.pin(x, y, 0.135, 0.028, false);
  // ลำกล้องโผล่ใต้สไลด์และแกนสปริง
  b.lathe([[-0.3, 0], [-0.3, 0.09], [1.08, 0.09], [1.12, 0.075], [1.12, 0.05], [0.7, 0.045], [0.7, 0]], m.bright, 0.28, 0, 28);
  b.lathe([[0.9, 0], [0.9, 0.05], [1.07, 0.05], [1.07, 0]], m.steel, 0.12, 0, 20);
  b.add(new THREE.CircleGeometry(0.046, 20).rotateY(Math.PI / 2), m.dark, 0.72, 0.28);
  b.decal(root, 0.32, -0.055, 0.137, 0.34, 'RW-P12');
  b.build(root);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(1.16, 0.28, 0);
  root.add(muzzle);

  // ---- สไลด์ ----
  const action = new THREE.Group();
  root.add(action);
  const side: XY[] = [[-1.02, 0.1], [1.06, 0.1], [1.06, 0.38], [0.98, 0.46], [-0.96, 0.46], [-1.02, 0.4]];
  // ฝั่งขวามีช่องคัดปลอก จึงแยกสองซีก
  b.plate(side, 0.1, m.steel, { radius: 0.03, bevel: 0.02, z: -0.095 });
  b.plate([[-1.02, 0.1], [1.06, 0.1], [1.06, 0.38], [0.98, 0.46], [0.36, 0.46], [0.34, 0.27], [-0.16, 0.27], [-0.18, 0.46], [-0.96, 0.46], [-1.02, 0.4]], 0.1, m.steel, { radius: 0.025, bevel: 0.02, z: 0.095 });
  for (const [from, to] of [[-0.99, -0.17], [0.35, 1.02]] as const) b.bar([[-0.13, 0.34], [0.13, 0.34], [0.1, 0.475], [-0.1, 0.475]], from, to, m.steel, { radius: 0.03, bevel: 0.02 });
  b.plate([[-0.16, 0.28], [0.34, 0.28], [0.34, 0.42], [-0.16, 0.42]], 0.12, m.bright, { radius: 0.02, bevel: 0.01 });
  b.add(slab(outline([[-0.13, 0.1], [0.13, 0.1], [0.13, 0.4], [0.08, 0.46], [-0.08, 0.46], [-0.13, 0.4]], 0.03), 0.04, 0.01).rotateY(Math.PI / 2), m.steel, -1.0);
  b.grooves(-0.88, 6, 0.07, 0.28, 0.24, 0.147);
  b.grooves(0.66, 4, 0.07, 0.28, 0.24, 0.147);
  // ศูนย์สามจุด
  b.plate([[0.84, 0.46], [0.98, 0.46], [0.96, 0.56], [0.88, 0.56]], 0.06, m.dark, { radius: 0.012, bevel: 0.01 });
  b.add(new THREE.SphereGeometry(0.02, 12, 8), m.lit, 0.875, 0.53);
  for (const z of [0.075, -0.075]) {
    b.plate([[-0.94, 0.46], [-0.78, 0.46], [-0.82, 0.57], [-0.92, 0.57]], 0.06, m.dark, { radius: 0.012, bevel: 0.01, z });
    b.add(new THREE.SphereGeometry(0.014, 10, 8), m.lit, -0.93, 0.54, z);
  }
  b.build(action);

  // ---- ซองในด้าม ----
  const mag = new THREE.Group();
  root.add(mag);
  b.plate([[-0.46, -0.3], [-0.86, -0.3], [-1.12, -1.46], [-0.7, -1.5]], 0.18, m.steel, { radius: 0.03, bevel: 0.02 });
  b.plate([[-0.56, -1.44], [-1.18, -1.4], [-1.23, -1.5], [-1.2, -1.56], [-0.6, -1.6]], 0.32, m.shell, { radius: 0.03, bevel: 0.05 });
  cartridge(b, -0.82, -0.25, 0, 0.05, 0.36);
  b.build(mag);

  const flash = new MuzzleFlash(root, muzzle.position, { size: 0.62, lobes: 0, reach: 0, tongue: 1.5 });
  const right = gripHand([-0.82, -0.78, 0], 0.25, [-5.4, -4, 1.4], 0.94, { w: 0.17, h: 0.26 });
  // มือซ้ายประคองทับมือขวาจากด้านหน้า
  const left = gloveHand({ w: 0.36, h: 0.3 }, [-0.5, -0.94, -0.3], [-1.1, 0.1, 1.25], [-4.4, -7.5, -4.8], 0.94);
  root.add(left.group, right.group);

  return {
    root, muzzle, stock: new THREE.Group(), flash, mag, action, left, right, port: { at: [0.08, 0.42, 0.16], length: 0.2, radius: 0.05, color: '#cf9c45' }, pumped: false,
    hip: { at: [0.6, -0.36, -2.2], pitch: 0.12, yaw: 1.8, roll: 0, scale: 0.42 },
    aimed: { at: [0, -0.34, -2.1], pitch: 0, yaw: Math.PI / 2, roll: 0, scale: 0.42 },
    travel: [-0.6, 0, 0],
    cycle: (ms) => (ms < 90 ? Math.sin((ms / 90) * Math.PI) : 0),
    locksOpen: true,
    reload: RELOAD,
    setSkin: (colors) => paint(m, colors),
    setCharge() {},
  };
}
