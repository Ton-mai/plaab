import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GUNS } from '../core/guns';
import { canvasTexture, glowTexture, gripTexture, Kit, outline, slab, slanted, turned, V } from '../three/kit';
import { WORDMARK } from '../ui/art';
import { EFFECT_LOOKS } from '../fx/effects';
import { colorOf, Crest, type Flash } from './flash';
import type { GunModel, ReloadMotion } from './model';
import { finish } from './finish';
import { gloveHand, gripHand } from './parts';

/** ถอดแบตเก่า ใส่ก้อนใหม่ แล้วรั้งคันชาร์จข้างซ้าย */
const RELOAD: ReloadMotion = {
  gun: [
    [0, 0, 0, 0, 0, 0, 0], [0.14, -0.3, 0.26, 0.05, 0.22, -0.14, 0.5], [0.3, -0.32, 0.32, 0.05, 0.28, -0.16, 0.58], [0.5, -0.3, 0.24, 0.05, 0.2, -0.14, 0.5],
    [0.54, -0.3, 0.32, 0.05, 0.25, -0.14, 0.5], [0.68, -0.26, 0.16, 0.1, 0.06, -0.2, 0.2], [0.76, -0.24, 0.14, 0.14, 0.08, -0.2, 0.18], [0.82, -0.27, 0.2, 0.05, 0.02, -0.18, 0.26], [1, 0, 0, 0, 0, 0, 0],
  ],
  mag: [[0, 0, 0, 0, 0, 1], [0.16, 0, 0, 0, 0, 1], [0.3, 0.5, -4, -0.6, 0.4, 1], [0.32, 0.5, -4, -0.6, 0.4, 1], [0.48, 0.1, -0.5, 0, 0.06, 1], [0.54, 0, 0, 0, 0, 1]],
  hand: [
    [0, 0, 0, 0, 0, 0, 0], [0.14, -0.64, -0.86, 0, 1.3, 0, 0], [0.16, -0.64, -0.86, 0, 1.3, 0, 0], [0.3, -0.14, -4.86, -0.6, 1.7, 0, 0], [0.32, -0.14, -4.86, -0.6, 1.7, 0, 0], [0.48, -0.54, -1.36, 0, 1.36, 0, 0], [0.54, -0.64, -0.86, 0, 1.3, 0, 0],
    [0.57, -0.64, -0.9, 0, 1.3, 0, 0], [0.67, 0.06, 0.42, -0.62, 0.9, 0, -0.9], [0.76, -0.4, 0.42, -0.64, 0.9, 0, -0.9], [0.79, -0.42, 0.5, -0.8, 0.9, 0, -0.9], [0.95, 0, 0, 0, 0, 0, 0],
  ],
  action: [[0, 0], [0.67, 0], [0.76, 1], [0.78, 1], [0.8, 0]],
  cues: [[0.17, 'out'], [0.52, 'in'], [0.7, 'rack'], [0.79, 'charge']],
};

const LEAN = 0.31;
const AXIS = 0.18;

/** ปืนเลเซอร์: เกราะสามแผ่นตัดเฉียง คลุมโครงกลไกสีเข้ม ขีดไฟบนรางและข้างปืนติดอยู่กี่ขีดคือเหลือกี่นัด */
export function buildLaser(): GunModel {
  const root = new THREE.Group();
  const shell = new THREE.MeshPhysicalMaterial({ roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25, envMapIntensity: 0.6 });
  const frame = new THREE.MeshPhysicalMaterial({ roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.35, envMapIntensity: 0.85 });
  const rubber = new THREE.MeshStandardMaterial({ color: '#15171a', roughness: 0.85, bumpMap: gripTexture(), bumpScale: 2.2 });
  const metal = new THREE.MeshStandardMaterial({ color: '#8d959d', metalness: 0.95, roughness: 0.3 });
  const glass = new THREE.MeshPhysicalMaterial({ color: '#07080a', roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.8 });
  const lit = new THREE.MeshBasicMaterial();
  const unlit = new THREE.MeshStandardMaterial({ color: '#33383e', roughness: 0.6 });
  const kit = new Kit();

  /** หัวน็อตหกเหลี่ยมมีรูกลาง ทั้งสองข้าง */
  const bolt = (x: number, y: number, z: number, size = 0.034) => {
    kit.addSides(() => new THREE.CylinderGeometry(size, size * 1.12, 0.026, 20).rotateX(Math.PI / 2), metal, x, y, z);
    kit.addSides(() => new THREE.CylinderGeometry(size * 0.5, size * 0.5, 0.01, 6).rotateX(Math.PI / 2), glass, x, y, z + 0.012);
  };

  // ---- โครงใน มองเห็นตามร่องระหว่างเกราะ ----
  kit.add(slab(outline([[-1.5, -0.2], [-1.5, 0.38], [1.02, 0.42], [1.02, -0.2]], 0.06), 0.54, 0.03), frame);

  // ---- เกราะสามแผ่น รอยต่อเอียงแนวเดียวกัน ----
  const rear = outline([[-1.66, 0.1], [-1.5, 0.43], [-1.2, 0.52], [-0.44, 0.52], [-0.645, -0.14], [-1.5, -0.14]], 0.07);
  kit.add(slab(rear, 0.72, 0.055), shell);
  const middle = outline([[-0.37, 0.52], [0.99, 0.52], [0.785, -0.14], [-0.575, -0.14]], 0.05);
  middle.holes.push(outline(slanted(0.22, 0.2, 1.14, 0.27, LEAN), 0.05, new THREE.Path()));
  kit.add(slab(middle, 0.77, 0.055), shell);
  const front = outline([[1.06, 0.52], [1.62, 0.5], [2.02, 0.4], [2.14, 0.24], [2.1, 0.02], [1.94, -0.14], [0.855, -0.14]], 0.06);
  for (const x of [1.24, 1.47, 1.7]) front.holes.push(outline(slanted(x, 0.18, 0.13, 0.36, LEAN), 0.03, new THREE.Path()));
  kit.add(slab(front, 0.68, 0.035), shell);
  // แผ่นปิดข้างซ้อนอีกชั้นที่ท้าย
  kit.addSides(() => slab(outline([[-1.36, 0.36], [-0.62, 0.36], [-0.735, -0.02], [-1.36, -0.02]], 0.05), 0.05, 0.016), shell, 0, 0, 0.365);
  for (const x of [-1.5, -1.44]) kit.addSides(() => slab(outline(slanted(x + 0.02, 0.14, 0.026, 0.28, LEAN), 0.012), 0.02, 0.006), glass, 0, 0, 0.358);
  for (const [x, y] of [[-1.3, 0.3], [-0.72, 0.3], [-1.3, 0.04]] as const) bolt(x, y, 0.4);
  for (const [x, y] of [[0.88, 0.43], [-0.42, -0.06]] as const) bolt(x, y, 0.39, 0.03);
  kit.addSides(() => slab(outline([[0.16, 0.405], [0.74, 0.405], [0.74, 0.455], [0.16, 0.455]], 0.02), 0.02, 0.006), glass, 0, 0, 0.386);
  for (const [x, y] of [[1.96, 0.28], [1.03, -0.05]] as const) bolt(x, y, 0.345, 0.03);

  // ---- ท้องปืน เส้นสี และช่องแบต ----
  kit.add(slab(outline([[-1.34, -0.12], [1.92, -0.12], [1.8, -0.32], [1.4, -0.39], [-1.0, -0.39], [-1.3, -0.3]], 0.06), 0.56, 0.05), frame);
  kit.add(slab(outline([[-0.5, -0.165], [1.86, -0.165], [1.84, -0.2], [-0.515, -0.2]], 0.008), 0.6, 0.01), lit);
  for (let i = 0; i < 6; i++) kit.add(new RoundedBoxGeometry(0.045, 0.05, 0.44, 2, 0.015), rubber, 1.44 + i * 0.07, -0.37 + i * 0.012);
  kit.add(slab(outline([[0.62, -0.32], [1.3, -0.32], [1.33, -0.56], [0.68, -0.56]], 0.05), 0.5, 0.045), frame);
  bolt(0.76, -0.44, 0.25, 0.026);
  bolt(1.23, -0.44, 0.25, 0.026);

  // ---- ด้ามจับ ----
  const grip = outline([[-1.12, -0.32], [-0.34, -0.32], [-0.42, -0.62], [-0.64, -1.5], [-0.74, -1.62], [-1.24, -1.62], [-1.28, -1.46], [-1.0, -0.72]], 0.09);
  kit.add(slab(grip, 0.4, 0.09), frame);
  kit.addSides(() => slab(outline([[-0.92, -0.56], [-0.52, -0.56], [-0.72, -1.38], [-1.14, -1.38], [-0.9, -0.76]], 0.06), 0.05, 0.02), rubber, 0, 0, 0.2);
  kit.add(slab(outline([[-0.62, -1.52], [-1.27, -1.52], [-1.31, -1.66], [-1.26, -1.7], [-0.72, -1.7]], 0.04), 0.44, 0.04), shell);
  for (let i = 0; i < 4; i++) kit.add(new RoundedBoxGeometry(0.05, 0.1, 0.26, 2, 0.02).rotateZ(-0.24), rubber, -0.455 - i * 0.045, -0.78 - i * 0.17);
  bolt(-0.72, -0.46, 0.2, 0.03);

  // ---- โกร่งไกและไก ----
  const guard = outline([[-0.46, -0.3], [0.68, -0.3], [0.66, -0.66], [0.5, -0.86], [-0.52, -0.86]], 0.1);
  guard.holes.push(outline([[-0.4, -0.37], [0.6, -0.37], [0.58, -0.62], [0.45, -0.78], [-0.45, -0.78]], 0.08, new THREE.Path()));
  kit.add(slab(guard, 0.17, 0.025), frame);
  kit.add(slab(outline([[-0.02, -0.34], [0.14, -0.34], [0.09, -0.52], [0.13, -0.7], [0.05, -0.72], [-0.02, -0.54]], 0.03), 0.1, 0.02), lit);
  // คันเลือกและปุ่มปลดแบต
  kit.addSides(() => new THREE.CylinderGeometry(0.062, 0.068, 0.04, 28).rotateX(Math.PI / 2), metal, -0.2, -0.275, 0.29);
  kit.addSides(() => new RoundedBoxGeometry(0.17, 0.034, 0.03, 2, 0.012).rotateZ(0.5), lit, -0.15, -0.248, 0.316);
  kit.addSides(() => new RoundedBoxGeometry(0.1, 0.07, 0.04, 2, 0.015), rubber, 0.42, -0.285, 0.285);

  // ---- ลำกล้องใน เห็นผ่านช่องเกราะหน้า ----
  kit.add(turned([[0.98, 0], [0.98, 0.17], [2.1, 0.17], [2.1, 0]]), metal, 0, AXIS);
  for (const x of [1.24, 1.47, 1.7]) kit.add(turned([[x - 0.035, 0.17], [x - 0.03, 0.205], [x + 0.03, 0.205], [x + 0.035, 0.17]]), lit, 0, AXIS);
  // ปลายกระบอก
  kit.add(turned([[2.04, 0], [2.04, 0.2], [2.08, 0.225], [2.17, 0.225], [2.19, 0.19], [2.26, 0.19], [2.28, 0.235], [2.34, 0.25], [2.66, 0.25], [2.72, 0.225], [2.72, 0.165], [2.56, 0.13], [2.56, 0]], 64), frame, 0, AXIS);
  kit.add(turned([[2.2, 0.19], [2.205, 0.205], [2.245, 0.205], [2.25, 0.19]]), metal, 0, AXIS);
  for (let i = 0; i < 8; i++) {
    const slot = new RoundedBoxGeometry(0.2, 0.03, 0.075, 2, 0.012).translate(0, 0.242, 0).rotateX(((i + 0.5) * Math.PI) / 4);
    kit.add(slot, metal, 2.5, AXIS);
  }
  kit.add(new THREE.TorusGeometry(0.195, 0.02, 12, 56).rotateY(Math.PI / 2), lit, 2.722, AXIS);
  kit.add(new THREE.CircleGeometry(0.125, 32).rotateY(Math.PI / 2), glass, 2.575, AXIS);
  kit.add(new THREE.SphereGeometry(0.06, 20, 12).scale(0.5, 1, 1), lit, 2.58, AXIS);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(2.78, AXIS, 0);
  root.add(muzzle);

  // ---- ราง: ฟันสีเข้มสลับกับขีดไฟกระสุน ----
  const count = GUNS.laser.magazine;
  const [railFront, railPitch] = [1.42, 0.112];
  const railBack = railFront - (count - 1) * railPitch;
  kit.add(new RoundedBoxGeometry(railFront - railBack + 0.3, 0.06, 0.3, 3, 0.02), frame, (railFront + railBack) / 2, 0.53);
  for (let i = 0; i <= count; i++) {
    kit.add(slab(outline([[-0.13, 0], [0.13, 0], [0.1, 0.06], [-0.1, 0.06]], 0.012), 0.05, 0.008).rotateY(Math.PI / 2), frame, railFront + railPitch / 2 - i * railPitch, 0.555);
  }

  // ---- จอข้าง ขีดเอียงตามรอยเกราะ ----
  kit.addSides(() => slab(outline(slanted(0.22, 0.2, 1.12, 0.25, LEAN), 0.045), 0.05, 0.012), glass, 0, 0, 0.325);
  const rounds = Array.from({ length: count }, (_, i) => {
    const x = 0.22 + 0.5 - i * 0.0625;
    const bar = () => slab(outline(slanted(x, 0.2, 0.034, 0.16, LEAN), 0.01), 0.014, 0.004);
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
      mergeGeometries([
        new RoundedBoxGeometry(0.036, 0.02, 0.17, 2, 0.008).translate(railFront - i * railPitch, 0.574, 0),
        bar().translate(0, 0, 0.354),
        bar().translate(0, 0, -0.354),
      ]),
      lit,
    );
    root.add(mesh);
    return mesh;
  });

  // ---- ศูนย์หน้า และกล้องเล็งแบบกรอบ ----
  kit.add(slab(outline([[1.56, 0.5], [1.86, 0.44], [1.8, 0.56], [1.76, 0.66], [1.7, 0.66], [1.64, 0.56]], 0.02), 0.1, 0.02), frame);
  kit.add(new THREE.SphereGeometry(0.024, 12, 10), lit, 1.735, 0.68);
  const sight = outline([[-0.19, 0.56], [0.19, 0.56], [0.19, 0.84], [0.13, 0.91], [-0.13, 0.91], [-0.19, 0.84]], 0.03);
  sight.holes.push(outline([[-0.145, 0.65], [0.145, 0.65], [0.145, 0.82], [0.105, 0.865], [-0.105, 0.865], [-0.145, 0.82]], 0.02, new THREE.Path()));
  const sightX = -0.62;
  kit.add(slab(sight, 0.2, 0.02).rotateY(Math.PI / 2), frame, sightX, 0);
  kit.add(slab(outline([[-0.34, 0.5], [0.24, 0.5], [0.16, 0.63], [-0.34, 0.63]], 0.03), 0.37, 0.03), frame, sightX, 0);
  kit.addSides(() => new THREE.CylinderGeometry(0.05, 0.055, 0.05, 20).rotateX(Math.PI / 2), metal, sightX - 0.18, 0.575, 0.2);
  kit.add(new RoundedBoxGeometry(0.06, 0.02, 0.05, 2, 0.008), lit, sightX - 0.22, 0.635);
  const lens = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true });
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(0.29, 0.215).rotateY(Math.PI / 2), lens);
  pane.position.set(sightX, 0.757, 0);
  root.add(pane);

  // ---- สายไฟจากแบตไปลำกล้อง ----
  for (const side of [1, -1]) {
    const path = new THREE.CatmullRomCurve3([V(1.28, -0.46, side * 0.2), V(1.46, -0.5, side * 0.25), V(1.66, -0.4, side * 0.27), V(1.78, -0.26, side * 0.24)]);
    kit.add(new THREE.TubeGeometry(path, 24, 0.026, 10), rubber);
    kit.add(new THREE.CylinderGeometry(0.04, 0.04, 0.07, 14).rotateZ(-0.55), metal, 1.765, -0.29, side * 0.245);
  }

  // ---- ลายพิมพ์ ----
  const print = new THREE.MeshStandardMaterial({
    map: canvasTexture(1024, 512, drawDecal), transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  for (const side of [1, -1]) {
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.25), print);
    decal.position.set(-1.0, 0.165, side * 0.3915);
    if (side === -1) decal.rotation.y = Math.PI;
    decal.receiveShadow = true;
    root.add(decal);
  }
  kit.build(root);

  // ---- แบตเตอรี่ ถอดได้ ----
  const mag = new THREE.Group();
  root.add(mag);
  const battery: [number, number][] = [[0.75, -0.5], [1.25, -0.5], [1.42, -1.12], [1.36, -1.18], [0.96, -1.18]];
  kit.add(slab(outline(battery, 0.05), 0.37, 0.05), shell);
  kit.add(slab(outline([[0.93, -1.07], [1.43, -1.07], [1.46, -1.22], [0.98, -1.22]], 0.04), 0.42, 0.04), frame);
  kit.addSides(() => slab(outline([[0.9, -0.64], [1.17, -0.64], [1.26, -0.98], [1.0, -0.98]], 0.035), 0.03, 0.01), glass, 0, 0, 0.18);
  for (let i = 0; i < 3; i++) {
    kit.addSides(() => slab(outline(slanted(1.045 + i * 0.027, -0.71 - i * 0.1, 0.18, 0.055, -0.27), 0.012), 0.02, 0.006), lit, 0, 0, 0.196);
  }
  kit.build(mag);

  // ---- คันชาร์จ ----
  const action = new THREE.Group();
  root.add(action);
  kit.addSides(() => new RoundedBoxGeometry(0.1, 0.07, 0.14, 2, 0.02), metal, 0.66, 0.43, 0.43);
  kit.addSides(() => new THREE.CylinderGeometry(0.055, 0.045, 0.08, 18).rotateX(Math.PI / 2), rubber, 0.66, 0.43, 0.52);
  kit.build(action);

  // ---- พานท้าย ----
  const stock = new THREE.Group();
  root.add(stock);
  kit.add(turned([[-2.36, 0], [-2.36, 0.07], [-1.5, 0.07], [-1.5, 0]], 28), metal, 0, 0.3);
  kit.add(turned([[-2.36, 0], [-2.36, 0.05], [-1.4, 0.05], [-1.4, 0]], 28), frame, 0, 0.06);
  kit.add(turned([[-1.72, 0.07], [-1.71, 0.11], [-1.6, 0.11], [-1.59, 0.07]], 28), frame, 0, 0.3);
  const butt = outline([[-2.1, 0.44], [-2.74, 0.44], [-2.84, 0.34], [-2.9, -0.66], [-2.8, -0.78], [-2.62, -0.74], [-2.2, -0.1]], 0.07);
  butt.holes.push(outline([[-2.34, 0.0], [-2.7, 0.0], [-2.73, -0.52]], 0.05, new THREE.Path()));
  kit.add(slab(butt, 0.4, 0.06), shell);
  kit.add(slab(outline([[-2.8, 0.46], [-2.92, 0.42], [-3.0, -0.7], [-2.92, -0.82], [-2.84, -0.8]], 0.04), 0.44, 0.05), rubber);
  kit.addSides(() => slab(outline([[-2.24, 0.34], [-2.66, 0.34], [-2.7, 0.12], [-2.32, 0.12]], 0.04), 0.04, 0.014), frame, 0, 0, 0.2);
  bolt(-2.34, 0.23, 0.22, 0.03);
  bolt(-2.6, 0.23, 0.22, 0.03);
  kit.build(stock);

  // ---- แสงฟุ้งแบบ sprite ถูกกว่าการทำ bloom เต็มจอมาก ----
  const texture = glowTexture();
  const halo = (size: number, at: THREE.Vector3, opacity: number, parent: THREE.Object3D = root) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, opacity, depthWrite: false }));
    sprite.scale.setScalar(size);
    sprite.position.copy(at);
    sprite.renderOrder = 3;
    parent.add(sprite);
    return sprite;
  };
  const tip = halo(0.9, V(2.7, AXIS), 0.3);
  const spark = new THREE.Group();
  spark.position.copy(muzzle.position);
  spark.visible = false;
  root.add(spark);
  const flashOuter = halo(2.8, V(0, 0), 0.95, spark);
  const flashCore = halo(1.3, V(0, 0), 1, spark);
  const crest = new Crest(2);
  spark.add(crest.sprite);
  /** สีไฟตามสีปืน ถ้าเลือกเอฟเฟกต์อื่นใช้สีของเอฟเฟกต์ */
  let [glow, tinted]: [string, string | null] = ['#ffffff', null];
  const flash: Flash = {
    group: spark,
    size: 0.8,
    ignite() {
      flashCore.material.rotation = Math.random() * Math.PI;
      crest.ignite();
    },
    dress(effect) {
      tinted = effect === 'spark' ? null : colorOf(EFFECT_LOOKS[effect].outer);
      flashOuter.material.color.set(tinted ?? glow);
      crest.dress(effect);
    },
    warm: (on) => void (spark.visible = on),
    burn(age, small = 1) {
      spark.visible = age >= 0 && age < 1;
      if (!spark.visible) return 0;
      const heat = 1 - age;
      spark.scale.setScalar(small * (0.7 + heat * 0.5));
      flashOuter.material.opacity = 0.95 * heat;
      flashCore.material.opacity = heat;
      crest.burn(age, small);
      return heat;
    },
  };

  const left = gloveHand({ w: 0.36, h: 0.4 }, [1.74, 0, 0], [0, 0, 0], [-1.8, -9, -4.6]);
  const right = gripHand([-0.8, -0.98, 0], 0.27, [-5, -3.2, 1.6], 1, { w: 0.23, h: 0.32 });
  root.add(left.group, right.group);

  return {
    root, muzzle, stock, flash, mag, action, left, right, port: null, pumped: false,
    hip: { at: [0.84, -0.56, -2.35], pitch: 0.15, yaw: 1.86, roll: 0, scale: 0.42 },
    aimed: { at: [0, -0.42, -2.1], pitch: 0, yaw: Math.PI / 2, roll: 0, scale: 0.42 },
    travel: [-0.44, 0, 0],
    cycle: () => 0,
    locksOpen: false,
    reload: RELOAD,
    setSkin(c) {
      finish(shell, c, { roughness: 0.38, clearcoat: 0.6 });
      frame.color.set(c.frame);
      lit.color.set(c.glow);
      lens.color.set(c.glow);
      print.color.set(c.print);
      glow = c.glow;
      tip.material.color.set(glow);
      flashOuter.material.color.set(tinted ?? glow);
    },
    setCharge(charge, magazine) {
      const shown = Math.ceil((charge / magazine) * count);
      // ดับจากท้ายปืนไปหน้า ขีดหน้าสุดคือนัดสุดท้าย
      rounds.forEach((round, i) => (round.material = i < shown ? lit : unlit));
      tip.material.opacity = charge > 0 ? 0.3 : 0;
    },
  };
}

/** ชื่อเกมกับแถบเฉียง สีขาวล้วน แล้วย้อมตามสีปืน */
function drawDecal(ctx: CanvasRenderingContext2D): void {
  const { path, width, height, stroke, lean } = WORDMARK;
  const scale = 960 / (width + height * lean);
  ctx.strokeStyle = ctx.fillStyle = '#fff';
  ctx.save();
  ctx.transform(scale, 0, -lean * scale, scale, 32 + height * lean * scale, 170);
  ctx.lineWidth = stroke;
  ctx.stroke(new Path2D(path));
  ctx.restore();
  for (let i = 0; i < 6; i++) {
    const x = 40 + i * 54;
    ctx.beginPath();
    ctx.moveTo(x, 470);
    ctx.lineTo(x + 28, 470);
    ctx.lineTo(x + 46, 412);
    ctx.lineTo(x + 18, 412);
    ctx.fill();
  }
}
