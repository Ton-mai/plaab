import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { outline, type XY } from '../three/kit';
import type { GunModel, ReloadMotion } from './model';
import { MuzzleFlash } from './flash';
import { Builder, cartridge, createMaterials, gloveHand, gripHand, paint, redDot, slab } from './parts';

/** ซองอยู่หน้าไก: ดึงออก ใส่ใหม่ แล้วตบคันรั้งด้านหน้า */
const RELOAD: ReloadMotion = {
  gun: [
    [0, 0, 0, 0, 0, 0, 0], [0.14, -0.3, 0.26, 0.05, 0.22, -0.14, 0.5], [0.3, -0.32, 0.32, 0.05, 0.28, -0.16, 0.58], [0.5, -0.3, 0.24, 0.05, 0.2, -0.14, 0.5],
    [0.54, -0.3, 0.32, 0.05, 0.25, -0.14, 0.5], [0.68, -0.26, 0.16, 0.1, 0.06, -0.2, 0.2], [0.76, -0.24, 0.14, 0.14, 0.08, -0.2, 0.18], [0.82, -0.27, 0.2, 0.05, 0.02, -0.18, 0.26], [1, 0, 0, 0, 0, 0, 0],
  ],
  mag: [[0, 0, 0, 0, 0, 1], [0.16, 0, 0, 0, 0, 1], [0.3, 0.5, -4, -0.6, 0.4, 1], [0.32, 0.5, -4, -0.6, 0.4, 1], [0.48, 0.06, -0.5, 0, 0.06, 1], [0.54, 0, 0, 0, 0, 1]],
  hand: [
    [0, 0, 0, 0, 0, 0, 0], [0.14, -1.0, -1.24, 0, 1.45, 0, 0], [0.16, -1.0, -1.24, 0, 1.45, 0, 0], [0.3, -0.5, -5.24, -0.6, 1.85, 0, 0], [0.32, -0.5, -5.24, -0.6, 1.85, 0, 0], [0.48, -0.94, -1.74, 0, 1.5, 0, 0], [0.54, -1.0, -1.24, 0, 1.45, 0, 0],
    [0.57, -1.0, -1.28, 0, 1.45, 0, 0], [0.67, 0.22, 0.12, -0.62, 0.9, 0, -0.9], [0.76, -0.62, 0.12, -0.64, 0.9, 0, -0.9], [0.79, -0.64, 0.2, -0.8, 0.9, 0, -0.9], [0.95, 0, 0, 0, 0, 0, 0],
  ],
  action: [[0, 0], [0.67, 0], [0.76, 1], [0.78, 1], [0.8, 0]],
  cues: [[0.17, 'out'], [0.52, 'in'], [0.7, 'rack'], [0.79, 'charge']],
};

/** ปืนกลมือ: โครงสั้น ปลอกหุ้มลำกล้องเจาะรูกลม ซองยาวหน้าไก พานพับโครงเหล็ก */
export function buildSmg(): GunModel {
  const root = new THREE.Group();
  const m = createMaterials();
  const b = new Builder(m);

  // ---- ลำกล้องกับปลอกเจาะรู ----
  b.lathe([[1.4, 0], [1.4, 0.1], [3.55, 0.1], [3.55, 0]], m.steel, 0.04);
  const holes: XY[][] = [];
  for (let i = 0; i < 4; i++) {
    const x = 1.98 + i * 0.32;
    holes.push(Array.from({ length: 8 }, (_, k): XY => [x + 0.1 * Math.cos((k * Math.PI) / 4), 0.05 + 0.1 * Math.sin((k * Math.PI) / 4)]));
  }
  for (const side of [1, -1]) b.plate([[1.66, -0.2], [3.18, -0.2], [3.24, -0.1], [3.24, 0.2], [3.14, 0.28], [1.66, 0.28]], 0.06, m.shell, { radius: 0.045, bevel: 0.016, holes, z: side * 0.215 });
  b.bar([[-0.21, 0.24], [0.21, 0.24], [0.15, 0.36], [-0.15, 0.36]], 1.64, 3.2, m.shell, { radius: 0.02, bevel: 0.015 });
  b.bar([[-0.24, -0.16], [0.24, -0.16], [0.2, -0.38], [-0.2, -0.38]], 1.62, 3.12, m.shell, { radius: 0.05, bevel: 0.03 });
  for (let i = 0; i < 7; i++) b.add(new RoundedBoxGeometry(0.07, 0.05, 0.34, 2, 0.016), m.rubber, 1.92 + i * 0.16, -0.4);
  // กันมือลื่นไปหน้าลำกล้อง
  b.plate([[2.98, -0.3], [3.2, -0.3], [3.28, -0.66], [3.14, -0.68]], 0.24, m.shell, { radius: 0.03, bevel: 0.03 });
  b.lathe([[3.2, 0], [3.2, 0.2], [3.24, 0.215], [3.32, 0.215], [3.36, 0.19], [3.36, 0]], m.steel, 0.04);
  b.muzzleBrake(3.44, 0.44, 0.16, 5);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(3.92, 0.04, 0);
  root.add(muzzle);

  // ---- โครงบน ----
  b.plate([[-1.5, -0.12], [-1.5, 0.24], [-1.36, 0.36], [1.62, 0.36], [1.7, 0.28], [1.7, -0.2], [0.6, -0.2], [0.5, -0.12]], 0.42, m.frame, { radius: 0.05, bevel: 0.07 });
  b.rail(-1.36, 3.1, 0.42);
  b.plate([[0.0, 0.0], [0.62, 0.0], [0.62, 0.2], [0.0, 0.2]], 0.03, m.dark, { radius: 0.03, bevel: 0.006, z: 0.213 });
  b.plate([[0.04, 0.03], [0.58, 0.03], [0.58, 0.17], [0.04, 0.17]], 0.03, m.bright, { radius: 0.02, bevel: 0.006, z: 0.218 });
  b.plate([[0.5, 0.14], [1.6, 0.14], [1.6, 0.22], [0.5, 0.22]], 0.03, m.dark, { radius: 0.03, bevel: 0.006, z: -0.213 });
  b.grooves(-1.26, 5, 0.09, 0.12, 0.24, 0.212);
  for (const [x, y] of [[-1.3, -0.02], [1.5, 0.02], [-0.3, -0.04]] as const) b.pin(x, y, 0.21, 0.04, false);

  // ---- โครงล่างและช่องซอง ----
  b.plate([[-1.4, -0.08], [1.64, -0.1], [1.64, -0.36], [1.42, -0.42], [1.4, -0.86], [0.76, -0.86], [0.72, -0.46], [-1.28, -0.46], [-1.4, -0.36]], 0.38, m.shell, { radius: 0.05, bevel: 0.055 });
  b.plate([[0.7, -0.76], [1.44, -0.76], [1.48, -0.92], [0.7, -0.92]], 0.43, m.shell, { radius: 0.03, bevel: 0.03 });
  b.addSides(() => new THREE.CylinderGeometry(0.07, 0.075, 0.04, 28).rotateX(Math.PI / 2), m.steel, -0.78, -0.24, 0.205);
  b.addSides(() => new RoundedBoxGeometry(0.22, 0.05, 0.05, 2, 0.018).rotateZ(-0.35), m.steel, -0.86, -0.21, 0.235);
  for (const [i, tone] of [m.lit, m.steel, m.steel].entries()) b.addSides(() => new RoundedBoxGeometry(0.045, 0.06, 0.02, 2, 0.008), tone, -0.62 + i * 0.09, -0.24, 0.193);
  b.plate([[0.62, -0.5], [0.74, -0.5], [0.72, -0.78], [0.6, -0.74]], 0.12, m.steel, { radius: 0.03, bevel: 0.015 });
  b.trigger(-0.1, -0.44, { width: 0.7, drop: 0.4 });
  b.decal(root, 0.36, -0.27, 0.206, 0.62, 'RW-S9  9 mm');

  // ---- ด้ามปืน ----
  b.plate([[-0.5, -0.4], [-1.02, -0.4], [-1.08, -0.56], [-1.34, -1.46], [-1.3, -1.56], [-0.86, -1.62], [-0.78, -1.54], [-0.58, -0.8], [-0.44, -0.6]], 0.34, m.shell, { radius: 0.09, bevel: 0.085 });
  b.cheek([[-0.68, -0.64], [-1.0, -0.64], [-1.22, -1.4], [-0.88, -1.46]], 0.166, m.rubber, { thick: 0.03, radius: 0.05 });

  // ---- ศูนย์ ----
  b.plate([[2.72, 0.48], [3.02, 0.48], [2.98, 0.6], [2.93, 0.82], [2.81, 0.82], [2.76, 0.6]], 0.14, m.frame, { radius: 0.025, bevel: 0.02 });
  b.add(new THREE.SphereGeometry(0.022, 12, 8), m.lit, 2.87, 0.82);
  redDot(b, root, -0.36, 0.49);
  b.build(root);

  const action = new THREE.Group();
  root.add(action);
  b.add(new RoundedBoxGeometry(0.13, 0.09, 0.26, 3, 0.03), m.steel, 1.52, 0.18, -0.32);
  b.add(new THREE.CylinderGeometry(0.08, 0.065, 0.12, 20).rotateX(Math.PI / 2), m.rubber, 1.52, 0.18, -0.48);
  b.build(action);

  // ---- ซองยาว โค้งเล็กน้อย ----
  const mag = new THREE.Group();
  root.add(mag);
  const [top, bottom] = [-0.4, -2.36];
  const curve = (y: number) => 0.3 * ((top - y) / 2) ** 1.8;
  const edge = (offset: number) => Array.from({ length: 8 }, (_, i): XY => { const y = top + ((bottom - top) * i) / 7; return [offset + curve(y), y]; });
  b.plate([...edge(0.82), ...edge(1.32).reverse()], 0.24, m.steel, { radius: 0.03, bevel: 0.03 });
  b.plate([[1.08, -2.28], [1.68, -2.36], [1.72, -2.5], [1.1, -2.42]], 0.3, m.shell, { radius: 0.03, bevel: 0.035 });
  b.cheek([[0.9 + curve(-1.0), -1.0], [0.98 + curve(-1.0), -1.0], [0.98 + curve(-2.2), -2.2], [0.9 + curve(-2.2), -2.2]], 0.122, m.dark, { thick: 0.012, radius: 0.02, bevel: 0.004 });
  cartridge(b, 0.88, -0.36, 0.03, 0.05, 0.36);
  b.build(mag);
  const rounds = Array.from({ length: 10 }, (_, i) => {
    const y = -1.06 - i * 0.118;
    b.addSides(() => new THREE.CylinderGeometry(0.044, 0.044, 0.03, 14).rotateX(Math.PI / 2), m.brass, 1.1 + curve(y), y, 0.13);
    const row = new THREE.Group();
    b.build(row);
    mag.add(row);
    return row;
  });

  // ---- พานพับ โครงเหล็กสองเส้น ----
  const stock = new THREE.Group();
  root.add(stock);
  b.plate([[-1.44, 0.24], [-1.66, 0.24], [-1.7, -0.36], [-1.44, -0.36]], 0.32, m.frame, { radius: 0.05, bevel: 0.04 });
  for (const z of [0.13, -0.13]) b.lathe([[-3.5, 0], [-3.5, 0.055], [-1.6, 0.055], [-1.6, 0]], m.steel, 0.12, z, 20);
  b.add(slab(outline([[-3.42, 0.24], [-3.56, 0.22], [-3.66, -0.82], [-3.54, -0.86], [-3.42, -0.62]], 0.05), 0.4, 0.05), m.rubber);
  b.plate([[-2.5, 0.2], [-3.3, 0.2], [-3.3, 0.06], [-2.5, 0.06]], 0.4, m.shell, { radius: 0.04, bevel: 0.045 });
  b.build(stock);

  const flash = new MuzzleFlash(root, muzzle.position, { size: 0.88, lobes: 4, reach: 0.42, tongue: 1.4 });
  const left = gloveHand({ w: 0.24, h: 0.42 }, [2.2, 0, 0], [0, 0, 0], [-1.8, -9, -4.6]);
  const right = gripHand([-0.92, -0.98, 0], 0.28, [-5, -3.2, 1.6]);
  root.add(left.group, right.group);

  return {
    root, muzzle, stock, flash, mag, action, left, right, port: { at: [0.3, 0.12, 0.3], length: 0.2, radius: 0.05, color: '#cf9c45' }, pumped: false,
    hip: { at: [0.86, -0.6, -2.35], pitch: 0.15, yaw: 1.86, roll: 0, scale: 0.36 },
    aimed: { at: [0, -0.42, -2.1], pitch: 0, yaw: Math.PI / 2, roll: 0, scale: 0.36 },
    travel: [-0.86, 0, 0],
    cycle: (ms) => (ms < 55 ? Math.sin((ms / 55) * Math.PI) : 0),
    locksOpen: false,
    reload: RELOAD,
    setSkin: (colors) => paint(m, colors),
    setCharge(left_, magazine) {
      const shown = Math.ceil((left_ / magazine) * rounds.length);
      rounds.forEach((row, i) => (row.visible = i >= rounds.length - shown));
    },
  };
}
