import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { outline, type XY } from '../three/kit';
import type { GunModel, ReloadMotion } from './model';
import { MuzzleFlash } from './flash';
import { Builder, cartridge, createMaterials, gloveHand, gripHand, paint, redDot, slab } from './parts';

/** ดึงซองเก่าออก ใส่ซองใหม่ แล้วรั้งคันข้างซ้าย */
const RELOAD: ReloadMotion = {
  gun: [
    [0, 0, 0, 0, 0, 0, 0], [0.14, -0.34, 0.3, 0.1, 0.24, -0.16, 0.5], [0.3, -0.36, 0.36, 0.1, 0.3, -0.18, 0.56], [0.5, -0.34, 0.28, 0.1, 0.22, -0.16, 0.5],
    [0.54, -0.34, 0.36, 0.1, 0.27, -0.16, 0.5], [0.66, -0.3, 0.2, 0.12, 0.1, -0.2, 0.22], [0.76, -0.27, 0.18, 0.16, 0.12, -0.2, 0.2], [0.84, -0.3, 0.2, 0.1, 0.08, -0.18, 0.2], [1, 0, 0, 0, 0, 0, 0],
  ],
  mag: [[0, 0, 0, 0, 0, 1], [0.16, 0, 0, 0, 0, 1], [0.3, -0.5, -4.2, -0.6, 0.35, 1], [0.32, -0.5, -4.2, -0.6, 0.35, 1], [0.48, -0.02, -0.5, 0, 0.04, 1], [0.54, 0, 0, 0, 0, 1]],
  hand: [
    [0, 0, 0, 0, 0, 0, 0], [0.14, -2.14, -1.3, 0, 1.5, 0, 0], [0.16, -2.14, -1.3, 0, 1.5, 0, 0], [0.3, -2.64, -5.5, -0.6, 1.85, 0, 0], [0.32, -2.64, -5.5, -0.6, 1.85, 0, 0], [0.48, -2.16, -1.8, 0, 1.54, 0, 0], [0.54, -2.14, -1.3, 0, 1.5, 0, 0],
    [0.57, -2.14, -1.34, 0, 1.5, 0, 0], [0.67, -1.66, 0.12, -0.72, 0.9, 0, -0.9], [0.77, -2.6, 0.12, -0.74, 0.9, 0, -0.9], [0.8, -2.62, 0.14, -0.86, 0.9, 0, -0.9], [0.95, 0, 0, 0, 0, 0, 0],
  ],
  action: [[0, 0], [0.67, 0], [0.77, 1], [0.79, 1], [0.815, 0]],
  cues: [[0.17, 'out'], [0.52, 'in'], [0.7, 'rack'], [0.8, 'charge']],
};

/** ไรเฟิลจู่โจม: โครงบนล่างแยกชิ้น กระโจมมือมีช่องระบาย ซองโค้ง พานปรับได้ */
export function buildRifle(): GunModel {
  const root = new THREE.Group();
  const m = createMaterials();
  const b = new Builder(m);

  // ---- ลำกล้องและปลาย ----
  b.lathe([[1.2, 0], [1.2, 0.13], [3.2, 0.12], [3.2, 0.105], [5.75, 0.1], [5.75, 0]], m.steel);
  b.lathe([[4.95, 0.1], [4.95, 0.17], [5.0, 0.185], [5.26, 0.185], [5.31, 0.17], [5.31, 0.1]], m.steel);
  b.plate([[4.98, 0.1], [5.28, 0.1], [5.24, 0.34], [5.02, 0.34]], 0.17, m.steel, { radius: 0.02, bevel: 0.015 });
  b.muzzleBrake(5.7, 0.62, 0.155, 6);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(6.36, 0, 0);
  root.add(muzzle);

  // ---- กระโจมมือแปดเหลี่ยม มีช่องระบายจริงมองทะลุเห็นลำกล้อง ----
  const [gx0, gx1] = [1.62, 4.82];
  const slotted = (y: number, height: number, lean = 0.05) => {
    const holes: XY[][] = [];
    for (let i = 0; i < 6; i++) {
      const x = gx0 + 0.36 + i * 0.49;
      holes.push([[x - 0.16 - lean, y - height], [x + 0.16 - lean, y - height], [x + 0.16 + lean, y + height], [x - 0.16 + lean, y + height]]);
    }
    return holes;
  };
  for (const side of [1, -1]) {
    b.plate([[gx0, -0.15], [gx1 - 0.1, -0.15], [gx1, 0.0], [gx1, 0.17], [gx0, 0.17]], 0.05, m.shell, { radius: 0.02, bevel: 0.012, holes: slotted(0.02, 0.062), z: side * 0.262 });
  }
  const chamfer = (sign: number, y0: number, z0: number, y1: number, z1: number) => {
    const length = Math.hypot(y1 - y0, z1 - z0);
    const panel = slab(outline([[gx0, -length / 2], [gx1 - 0.05, -length / 2], [gx1 - 0.02, length / 2], [gx0, length / 2]], 0.012), 0.045, 0.012);
    panel.rotateX(Math.atan2(sign * (z1 - z0), y1 - y0));
    b.add(panel, m.shell, 0, (y0 + y1) / 2, (sign * (z0 + z1)) / 2);
  };
  for (const side of [1, -1]) {
    chamfer(side, 0.16, 0.262, 0.32, 0.12);
    chamfer(side, -0.32, 0.12, -0.14, 0.262);
  }
  b.add(slab(outline([[gx0, -0.12], [gx1 - 0.12, -0.12], [gx1 - 0.12, 0.12], [gx0, 0.12]], 0.02), 0.05, 0.012).rotateX(Math.PI / 2), m.shell, 0, -0.325);
  b.bar([[-0.12, 0.29], [0.12, 0.29], [0.12, 0.35], [-0.12, 0.35]], gx0, gx1, m.shell, { radius: 0.01, bevel: 0.01 });
  // แหวนยึดท้ายกระโจม
  b.lathe([[1.5, 0.1], [1.5, 0.3], [1.54, 0.325], [1.66, 0.325], [1.7, 0.3], [1.7, 0.1]], m.frame);
  for (const x of [1.8, 4.6]) b.pin(x, 0.1, 0.285, 0.03);

  // ---- โครงบน ----
  b.plate([[-1.02, -0.12], [-1.02, 0.26], [-0.9, 0.35], [1.56, 0.35], [1.56, -0.2], [1.0, -0.2], [0.9, -0.12]], 0.44, m.frame, { radius: 0.05, bevel: 0.06 });
  b.rail(-0.98, 4.78, 0.42);
  // ช่องคัดปลอกฝั่งขวา ฝาปิดเปิดห้อยลง
  b.plate([[0.08, -0.03], [0.92, -0.03], [0.92, 0.17], [0.08, 0.17]], 0.03, m.dark, { radius: 0.03, bevel: 0.006, z: 0.222 });
  b.plate([[0.12, 0.0], [0.88, 0.0], [0.88, 0.14], [0.12, 0.14]], 0.03, m.bright, { radius: 0.02, bevel: 0.006, z: 0.227 });
  b.plate([[0.06, -0.2], [0.94, -0.2], [0.94, -0.05], [0.06, -0.05]], 0.03, m.steel, { radius: 0.02, bevel: 0.008, z: 0.25 });
  b.plate([[-0.28, 0.02], [0.0, 0.02], [0.0, 0.2], [-0.2, 0.2]], 0.16, m.frame, { radius: 0.03, bevel: 0.03, z: 0.24 });
  // ร่องคันรั้งฝั่งซ้าย
  b.plate([[0.0, 0.12], [1.42, 0.12], [1.42, 0.2], [0.0, 0.2]], 0.03, m.dark, { radius: 0.03, bevel: 0.006, z: -0.222 });

  // ---- โครงล่าง ----
  b.plate([[-1.1, -0.1], [1.3, -0.14], [1.3, -0.5], [1.26, -0.86], [0.36, -0.86], [0.3, -0.56], [-0.98, -0.56], [-1.1, -0.42]], 0.4, m.shell, { radius: 0.05, bevel: 0.055 });
  b.plate([[0.3, -0.76], [1.32, -0.76], [1.35, -0.93], [0.3, -0.93]], 0.46, m.shell, { radius: 0.03, bevel: 0.03 });
  // ขอบเหลี่ยมนูนข้างช่องซอง
  b.cheek([[0.46, -0.3], [1.16, -0.3], [1.16, -0.68], [0.5, -0.68]], 0.2, m.shell, { thick: 0.03 });
  for (const [x, y] of [[-0.86, -0.24], [1.14, -0.2], [0.05, -0.38], [-0.32, -0.4]] as const) b.pin(x, y, 0.205, 0.04, false);
  // คันเลือก ปุ่มปลดซอง ปุ่มปล่อยลูกเลื่อน
  b.addSides(() => new THREE.CylinderGeometry(0.075, 0.08, 0.04, 28).rotateX(Math.PI / 2), m.steel, -0.56, -0.32, 0.215);
  b.addSides(() => new RoundedBoxGeometry(0.24, 0.05, 0.05, 2, 0.018).rotateZ(-0.35), m.steel, -0.64, -0.29, 0.245);
  b.plate([[0.2, -0.24], [0.36, -0.24], [0.36, -0.46], [0.24, -0.46]], 0.06, m.steel, { radius: 0.03, bevel: 0.012, z: -0.225 });
  b.add(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 20).rotateX(Math.PI / 2), m.steel, 0.4, -0.52, 0.22);
  b.addSides(() => new RoundedBoxGeometry(0.03, 0.03, 0.02, 2, 0.008), m.lit, -0.75, -0.36, 0.206);
  b.trigger(0.0, -0.54);
  b.decal(root, 0.82, -0.49, 0.216, 0.56, 'RW-R1  5.56');

  // ---- ด้ามปืน ----
  const grip: XY[] = [[-0.42, -0.5], [-0.92, -0.5], [-1.0, -0.66], [-1.32, -1.62], [-1.28, -1.72], [-0.86, -1.8], [-0.78, -1.7], [-0.52, -0.94], [-0.36, -0.72]];
  b.plate(grip, 0.36, m.shell, { radius: 0.09, bevel: 0.09 });
  b.cheek([[-0.62, -0.78], [-0.94, -0.78], [-1.2, -1.58], [-0.86, -1.66]], 0.176, m.rubber, { thick: 0.03, radius: 0.05 });

  // ---- ศูนย์เปิดพับได้และกล้อง ----
  b.plate([[4.36, 0.48], [4.66, 0.48], [4.6, 0.62], [4.56, 0.9], [4.46, 0.9], [4.42, 0.62]], 0.14, m.frame, { radius: 0.025, bevel: 0.02 });
  b.add(new THREE.SphereGeometry(0.022, 12, 8), m.lit, 4.51, 0.9);
  b.plate([[-0.92, 0.48], [-0.56, 0.48], [-0.6, 0.6], [-0.88, 0.6]], 0.22, m.frame, { radius: 0.025, bevel: 0.02 });
  redDot(b, root, 0.42, 0.49);
  b.build(root);

  // ---- คันรั้งและลูกเลื่อน ----
  const action = new THREE.Group();
  root.add(action);
  b.add(new RoundedBoxGeometry(0.14, 0.09, 0.3, 3, 0.03), m.steel, 1.34, 0.16, -0.35);
  b.add(new THREE.CylinderGeometry(0.075, 0.06, 0.12, 20).rotateX(Math.PI / 2), m.rubber, 1.34, 0.16, -0.52);
  b.build(action);

  // ---- ซองกระสุนโค้ง มีช่องใสเห็นลูกปืน ----
  const mag = new THREE.Group();
  root.add(mag);
  const curve = (y: number) => 0.04 + 0.16 * ((-0.4 - y) / 1.6) ** 1.7;
  const [top, bottom] = [-0.4, -2.12];
  const edge = (offset: number) => Array.from({ length: 9 }, (_, i): XY => { const y = top + ((bottom - top) * i) / 8; return [offset + curve(y) + 0.42, y]; });
  const body: XY[] = [...edge(0), ...edge(0.72).reverse()];
  b.plate(body, 0.25, m.shell, { radius: 0.03, bevel: 0.035 });
  b.plate([[0.36 + curve(-2.05), -2.03], [1.2 + curve(-2.05), -2.1], [1.24 + curve(-2.05), -2.24], [0.38 + curve(-2.05), -2.16]], 0.33, m.shell, { radius: 0.03, bevel: 0.035 });
  for (let i = 0; i < 4; i++) {
    const y = -1.18 - i * 0.2;
    const x = 0.42 + curve(y);
    b.cheek([[x + 0.06, y], [x + 0.66, y - 0.03], [x + 0.66, y - 0.1], [x + 0.06, y - 0.07]], 0.128, m.shell, { thick: 0.028, radius: 0.015 });
  }
  const window_ = (x: number): XY[] => [[x, -0.98], [x + 0.13, -0.98], [x + 0.13 + 0.11, -1.96], [x + 0.11, -1.96]];
  b.cheek(window_(0.94), 0.135, m.dark, { thick: 0.012, radius: 0.02, bevel: 0.004 });
  cartridge(b, 0.42, -0.36, 0.03, 0.055, 0.66);
  b.build(mag);
  const rounds = Array.from({ length: 9 }, (_, i) => {
    const y = -1.04 - i * 0.107;
    b.addSides(() => new THREE.CylinderGeometry(0.043, 0.043, 0.03, 14).rotateX(Math.PI / 2), m.brass, 1.015 + (i / 8) * 0.105, y, 0.15);
    const row = new THREE.Group();
    b.build(row);
    mag.add(row);
    return row;
  });

  // ---- พานท้าย ----
  const stock = new THREE.Group();
  root.add(stock);
  b.lathe([[-3.3, 0], [-3.3, 0.15], [-1.1, 0.15], [-1.1, 0]], m.steel, 0.02);
  b.lathe([[-1.24, 0.15], [-1.24, 0.22], [-1.06, 0.22], [-1.06, 0.15]], m.frame, 0.02);
  b.plate([[-1.86, 0.26], [-3.36, 0.26], [-3.42, 0.2], [-3.5, -0.98], [-3.36, -1.06], [-3.12, -1.02], [-2.5, -0.36], [-1.92, -0.26]], 0.3, m.shell, { radius: 0.06, bevel: 0.05, holes: [[[-2.62, -0.2], [-3.2, -0.2], [-3.24, -0.72]]] });
  b.plate([[-3.4, 0.28], [-3.52, 0.22], [-3.62, -0.98], [-3.52, -1.08], [-3.42, -1.04]], 0.34, m.rubber, { radius: 0.03, bevel: 0.04 });
  b.cheek([[-2.0, 0.16], [-3.2, 0.16], [-3.22, 0.0], [-2.04, 0.0]], 0.15, m.shell, { thick: 0.05 });
  b.pin(-2.2, -0.14, 0.15, 0.04);
  b.build(stock);

  const flash = new MuzzleFlash(root, muzzle.position, { size: 1.25, lobes: 5, reach: 0.6, tongue: 1.9 });
  const left = gloveHand({ w: 0.27, h: 0.34 }, [3.0, 0, 0], [0, 0, 0], [-1.6, -9, -4.6]);
  const right = gripHand([-0.84, -1.12, 0], 0.31, [-5.2, -3.2, 1.6]);
  root.add(left.group, right.group);

  return {
    root, muzzle, stock, flash, mag, action, left, right, port: { at: [0.5, 0.1, 0.3], length: 0.42, radius: 0.055, color: '#cf9c45' }, pumped: false,
    hip: { at: [0.92, -0.62, -2.6], pitch: 0.14, yaw: 1.84, roll: 0, scale: 0.34 },
    aimed: { at: [0, -0.34, -2.2], pitch: 0, yaw: Math.PI / 2, roll: 0, scale: 0.34 },
    travel: [-0.95, 0, 0],
    cycle: (ms) => (ms < 70 ? Math.sin((ms / 70) * Math.PI) : 0),
    locksOpen: false,
    reload: RELOAD,
    setSkin: (colors) => paint(m, colors),
    setCharge(left, magazine) {
      const shown = Math.ceil((left / magazine) * rounds.length);
      rounds.forEach((row, i) => (row.visible = i >= rounds.length - shown));
    },
  };
}
