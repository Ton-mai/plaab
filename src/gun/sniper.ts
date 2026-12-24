import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { XY } from '../three/kit';
import type { GunModel, ReloadMotion } from './model';
import { MuzzleFlash } from './flash';
import { Builder, cartridge, createMaterials, gloveHand, gripHand, paint } from './parts';

/** เปลี่ยนซองเหล็กใต้โครง แล้วดึงลูกเลื่อน */
const RELOAD: ReloadMotion = {
  gun: [
    [0, 0, 0, 0, 0, 0, 0], [0.13, -0.3, 0.28, 0.1, 0.2, -0.14, 0.6], [0.32, -0.32, 0.34, 0.1, 0.25, -0.16, 0.68], [0.5, -0.3, 0.26, 0.1, 0.18, -0.14, 0.6], [0.54, -0.3, 0.33, 0.1, 0.23, -0.14, 0.6],
    [0.68, -0.12, 0.1, 0.08, 0.05, -0.1, -0.3], [0.78, -0.1, 0.08, 0.16, 0.07, -0.1, -0.34], [0.88, -0.12, 0.12, 0.02, 0.02, -0.08, -0.26], [1, 0, 0, 0, 0, 0, 0],
  ],
  mag: [[0, 0, 0, 0, 0, 1], [0.16, 0, 0, 0, 0, 1], [0.31, -0.3, -4.4, -0.7, 0.3, 1], [0.33, -0.3, -4.4, -0.7, 0.3, 1], [0.48, 0, -0.5, 0, 0.04, 1], [0.54, 0, 0, 0, 0, 1]],
  hand: [
    [0, 0, 0, 0, 0, 0, 0], [0.13, -2.44, -0.98, 0, 1.55, 0, 0], [0.16, -2.44, -0.98, 0, 1.55, 0, 0], [0.31, -2.74, -5.38, -0.7, 1.85, 0, 0], [0.33, -2.74, -5.38, -0.7, 1.85, 0, 0], [0.48, -2.44, -1.48, 0, 1.59, 0, 0], [0.54, -2.44, -0.98, 0, 1.55, 0, 0],
    [0.57, -2.44, -1.02, 0, 1.55, 0, 0], [0.7, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0],
  ],
  action: [[0, 0], [0.68, 0], [0.78, 1], [0.81, 1], [0.9, 0]],
  cues: [[0.17, 'out'], [0.52, 'in'], [0.7, 'rack'], [0.86, 'charge']],
};

/** ไรเฟิลซุ่มยิงลูกเลื่อน: ลำกล้องหนาเซาะร่อง โครงอะลูมิเนียม กล้องเล็งใหญ่ ขาทรายพับ */
export function buildSniper(): GunModel {
  const root = new THREE.Group();
  const m = createMaterials();
  const b = new Builder(m);
  const axis = 0.12;

  // ---- ลำกล้องเซาะร่อง ----
  b.lathe([[1.5, 0], [1.5, 0.2], [1.9, 0.19], [2.2, 0.155], [7.3, 0.13], [7.3, 0]], m.steel, axis);
  for (let i = 0; i < 6; i++) b.add(new RoundedBoxGeometry(2.5, 0.03, 0.05, 2, 0.012).translate(0, 0.139, 0).rotateX((i * Math.PI) / 3), m.dark, 5.5, axis);
  // เบรกปลายลำกล้องสองห้อง
  b.lathe([[7.2, 0.1], [7.2, 0.19], [7.26, 0.21], [7.42, 0.21], [7.44, 0.17]], m.steel, axis);
  b.plate([[7.42, -0.1], [8.16, -0.1], [8.2, -0.04], [8.2, 0.28], [8.16, 0.34], [7.42, 0.34]], 0.36, m.steel, { radius: 0.04, bevel: 0.05, holes: [[[7.56, 0.0], [7.72, 0.0], [7.78, 0.24], [7.62, 0.24]], [[7.86, 0.0], [8.02, 0.0], [8.08, 0.24], [7.92, 0.24]]] });
  b.add(new THREE.CircleGeometry(0.075, 24).rotateY(Math.PI / 2), m.dark, 8.206, axis);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(8.26, axis, 0);
  root.add(muzzle);

  // ---- แกนโครงเหล็กและช่องคัดปลอก ----
  b.lathe([[-1.3, 0], [-1.3, 0.2], [-1.24, 0.225], [1.52, 0.225], [1.58, 0.2], [1.58, 0]], m.frame, axis);
  b.plate([[0.2, 0.06], [1.12, 0.06], [1.12, 0.28], [0.2, 0.28]], 0.08, m.dark, { radius: 0.06, bevel: 0.01, z: 0.19 });
  b.lathe([[0.24, 0], [0.24, 0.13], [1.08, 0.13], [1.08, 0]], m.bright, axis, 0.095);
  b.rail(-1.2, 1.5, 0.36);

  // ---- โครงแชสซี ----
  b.plate([[-1.36, 0.06], [1.6, 0.06], [1.6, -0.5], [1.3, -0.56], [1.28, -0.74], [0.32, -0.74], [0.28, -0.5], [-1.2, -0.5], [-1.36, -0.36]], 0.42, m.shell, { radius: 0.05, bevel: 0.06 });
  const ports: XY[][] = Array.from({ length: 5 }, (_, i) => { const x = 2.1 + i * 0.52; return [[x - 0.17, -0.2], [x + 0.15, -0.2], [x + 0.19, -0.06], [x - 0.13, -0.06]]; });
  for (const side of [1, -1]) b.plate([[1.6, -0.36], [4.6, -0.3], [4.76, -0.2], [4.76, 0.04], [1.6, 0.08]], 0.07, m.shell, { radius: 0.03, bevel: 0.018, holes: ports, z: side * 0.225 });
  b.plate([[1.56, -0.24], [4.7, -0.2], [4.66, -0.34], [1.56, -0.48]], 0.4, m.shell, { radius: 0.04, bevel: 0.05 });
  b.cheek([[-1.16, -0.06], [0.1, -0.06], [0.06, -0.24], [-1.1, -0.24]], 0.21, m.shell, { thick: 0.04 });
  for (const [x, y] of [[-1.2, -0.38], [0.16, -0.36], [1.46, -0.16], [1.46, -0.38]] as const) b.pin(x, y, 0.215, 0.045);
  b.trigger(-0.2, -0.48, { width: 0.8, drop: 0.42 });
  b.decal(root, 0.76, -0.24, 0.224, 0.76, 'RW-L7  .308');
  // ขาทรายพับแนบไปข้างหน้า
  b.plate([[4.1, -0.3], [4.44, -0.3], [4.4, -0.48], [4.14, -0.48]], 0.34, m.frame, { radius: 0.03, bevel: 0.03 });
  for (const side of [1, -1]) {
    b.lathe([[4.3, 0], [4.3, 0.062], [5.7, 0.062], [5.7, 0.045], [6.3, 0.045], [6.3, 0.07], [6.5, 0.075], [6.54, 0.05], [6.54, 0]], m.steel, -0.42, side * 0.17, 18);
    b.lathe([[5.6, 0.05], [5.6, 0.08], [5.74, 0.08], [5.74, 0.05]], m.rubber, -0.42, side * 0.17, 18);
  }

  // ---- ด้ามและพาน ----
  b.plate([[-0.72, -0.44], [-1.22, -0.44], [-1.3, -0.62], [-1.58, -1.54], [-1.54, -1.64], [-1.12, -1.72], [-1.04, -1.62], [-0.8, -0.88], [-0.66, -0.66]], 0.36, m.shell, { radius: 0.09, bevel: 0.09 });
  b.cheek([[-0.9, -0.72], [-1.22, -0.72], [-1.46, -1.48], [-1.12, -1.56]], 0.176, m.rubber, { thick: 0.03, radius: 0.05 });

  // ---- กล้องเล็ง ----
  const sight = 0.86;
  b.lathe([[-1.5, 0], [-1.5, 0.21], [-1.46, 0.24], [-0.98, 0.24], [-0.86, 0.16], [1.5, 0.16], [1.84, 0.27], [2.56, 0.29], [2.6, 0.27], [2.6, 0.23], [2.44, 0.22], [2.44, 0]], m.frame, sight, 0, 48);
  b.lathe([[-1.36, 0.24], [-1.35, 0.255], [-1.08, 0.255], [-1.07, 0.24]], m.rubber, sight, 0, 48);
  b.add(new THREE.CircleGeometry(0.218, 40).rotateY(Math.PI / 2), m.glass, 2.46, sight);
  b.add(new THREE.CircleGeometry(0.19, 40).rotateY(-Math.PI / 2), m.glass, -1.505, sight);
  b.add(new THREE.TorusGeometry(0.262, 0.014, 10, 48).rotateY(Math.PI / 2), m.lit, 2.3, sight);
  b.plate([[0.24, sight - 0.17], [0.66, sight - 0.17], [0.66, sight + 0.17], [0.24, sight + 0.17]], 0.35, m.frame, { radius: 0.06, bevel: 0.06 });
  b.add(new THREE.CylinderGeometry(0.13, 0.14, 0.2, 28), m.steel, 0.45, sight + 0.26);
  b.add(new THREE.CylinderGeometry(0.13, 0.14, 0.2, 28).rotateX(Math.PI / 2), m.steel, 0.45, sight, 0.27);
  b.add(new THREE.CylinderGeometry(0.11, 0.12, 0.12, 28).rotateX(-Math.PI / 2), m.steel, 0.45, sight, -0.23);
  for (const x of [-0.4, 1.16]) {
    b.plate([[x - 0.12, 0.4], [x + 0.12, 0.4], [x + 0.1, sight - 0.08], [x - 0.1, sight - 0.08]], 0.24, m.steel, { radius: 0.02, bevel: 0.02 });
    b.lathe([[x - 0.1, 0.15], [x - 0.1, 0.2], [x - 0.08, 0.21], [x + 0.08, 0.21], [x + 0.1, 0.2], [x + 0.1, 0.15]], m.steel, sight, 0, 32);
    b.pin(x, sight, 0.205, 0.03);
  }
  b.build(root);

  // ---- ลูกเลื่อน ก้านยื่นขวา ----
  const action = new THREE.Group();
  root.add(action);
  b.lathe([[-1.62, 0], [-1.62, 0.13], [-1.56, 0.16], [-1.3, 0.16], [-1.3, 0.125], [0.2, 0.125], [0.2, 0]], m.bright, axis);
  b.add(new THREE.CylinderGeometry(0.05, 0.06, 0.55, 16).rotateX(Math.PI / 2 - 0.5), m.steel, -0.86, axis - 0.13, 0.42);
  b.add(new THREE.SphereGeometry(0.13, 24, 18), m.rubber, -0.86, axis - 0.28, 0.72);
  b.build(action);

  // ---- ซองห้านัด ----
  const mag = new THREE.Group();
  root.add(mag);
  b.plate([[0.42, -0.5], [1.18, -0.5], [1.22, -1.42], [0.48, -1.46]], 0.26, m.steel, { radius: 0.04, bevel: 0.035 });
  b.plate([[0.44, -1.38], [1.26, -1.34], [1.28, -1.48], [0.46, -1.54]], 0.33, m.shell, { radius: 0.03, bevel: 0.04 });
  for (let i = 0; i < 3; i++) b.cheek([[0.58, -0.84 - i * 0.17], [1.06, -0.83 - i * 0.17], [1.06, -0.9 - i * 0.17], [0.58, -0.91 - i * 0.17]], 0.132, m.dark, { thick: 0.012, radius: 0.02, bevel: 0.004 });
  cartridge(b, 0.46, -0.46, 0.02, 0.065, 0.72);
  b.build(mag);

  const stock = new THREE.Group();
  root.add(stock);
  b.plate([[-1.2, 0.04], [-1.9, 0.02], [-2.1, 0.12], [-4.2, 0.12], [-4.26, 0.06], [-4.32, -1.06], [-4.18, -1.14], [-3.7, -1.1], [-3.3, -0.78], [-2.2, -0.5], [-1.24, -0.44]], 0.34, m.shell, { radius: 0.07, bevel: 0.07, holes: [[[-2.3, -0.2], [-3.5, -0.24], [-3.9, -0.8], [-3.66, -0.86], [-3.2, -0.56], [-2.3, -0.36]]] });
  b.plate([[-2.3, 0.2], [-3.7, 0.2], [-3.66, 0.34], [-3.5, 0.4], [-2.5, 0.4], [-2.34, 0.34]], 0.3, m.rubber, { radius: 0.06, bevel: 0.08 });
  b.plate([[-4.24, 0.14], [-4.4, 0.08], [-4.48, -1.08], [-4.36, -1.18], [-4.28, -1.14]], 0.38, m.rubber, { radius: 0.03, bevel: 0.05 });
  for (const x of [-2.7, -3.3]) b.lathe([[x - 0.04, 0], [x - 0.04, 0.05], [x + 0.04, 0.05], [x + 0.04, 0]], m.steel, 0.18, 0, 16);
  b.build(stock);

  const flash = new MuzzleFlash(root, muzzle.position, { size: 1.7, lobes: 2, reach: 0.68, tongue: 1.5 });
  const left = gloveHand({ w: 0.27, h: 0.3 }, [3.2, -0.12, 0], [0, 0, 0], [-1.6, -9, -4.6]);
  const right = gripHand([-1.12, -1.06, 0], 0.31, [-5.4, -3.2, 1.6]);
  root.add(left.group, right.group);

  return {
    root, muzzle, stock, flash, mag, action, left, right, port: { at: [0.6, 0.24, 0.3], length: 0.6, radius: 0.065, color: '#cf9c45' }, pumped: false,
    hip: { at: [0.94, -0.62, -2.75], pitch: 0.13, yaw: 1.82, roll: 0, scale: 0.33 },
    aimed: { at: [0, -0.46, -2.4], pitch: 0, yaw: Math.PI / 2, roll: 0, scale: 0.33 },
    travel: [-0.95, 0, 0],
    cycle: (ms) => (ms < 360 || ms > 1050 ? 0 : Math.min(1, Math.sin(((ms - 360) / 690) * Math.PI) * 1.25)),
    locksOpen: false,
    reload: RELOAD,
    setSkin: (colors) => paint(m, colors),
    setCharge() {},
  };
}
