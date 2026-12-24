import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { canvasTexture, glowTexture, gripTexture, Kit, outline, pebble, slab as fineSlab, turned, V, type XY } from '../three/kit';
import { WORDMARK } from '../ui/art';
import type { Hand } from './model';
import type { SkinColors } from './skins';

/** ชิ้นปืนมีหลายร้อยชิ้น ลดเหลี่ยมลงให้มือถือวาดไหว */
export const slab = (shape: THREE.Shape, depth: number, bevel: number, detail: readonly [number, number] = [2, 3]) => fineSlab(shape, depth, bevel, detail);

const tiled = (texture: THREE.Texture, repeat: number) => {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
};

/** ผิวพลาสติกปืน: เม็ดละเอียดด้าน ๆ */
const grain = () =>
  tiled(
    canvasTexture(128, 128, (ctx) => {
      const image = ctx.createImageData(128, 128);
      for (let i = 0; i < image.data.length; i += 4) {
        const v = 110 + Math.random() * 90;
        image.data.set([v, v, v, 255], i);
      }
      ctx.putImageData(image, 0, 0);
    }),
    1.4,
  );

/** วัสดุชุดเดียวใช้ทั้งกระบอก สีเปลี่ยนตามสีปืนที่เลือก */
export function createMaterials() {
  const bumpMap = grain();
  return {
    /** ชิ้นพลาสติกสีหลัก */
    shell: new THREE.MeshPhysicalMaterial({ roughness: 0.58, clearcoat: 0.12, clearcoatRoughness: 0.5, envMapIntensity: 0.75, bumpMap, bumpScale: 0.35 }),
    /** โครงปืนพ่นด้าน */
    frame: new THREE.MeshPhysicalMaterial({ roughness: 0.5, metalness: 0.35, clearcoat: 0.15, clearcoatRoughness: 0.45, envMapIntensity: 1.1, bumpMap, bumpScale: 0.15 }),
    /** เหล็กรมดำ */
    steel: new THREE.MeshStandardMaterial({ color: '#34383d', metalness: 0.92, roughness: 0.36, envMapIntensity: 1.15 }),
    /** เหล็กขัด */
    bright: new THREE.MeshStandardMaterial({ color: '#a7aeb5', metalness: 0.95, roughness: 0.26 }),
    brass: new THREE.MeshStandardMaterial({ color: '#cf9c45', metalness: 0.95, roughness: 0.28, envMapIntensity: 1.2 }),
    rubber: new THREE.MeshStandardMaterial({ color: '#17191c', roughness: 0.88, bumpMap: gripTexture(), bumpScale: 1.6 }),
    dark: new THREE.MeshStandardMaterial({ color: '#08090a', roughness: 0.7 }),
    glass: new THREE.MeshPhysicalMaterial({ color: '#0b1016', roughness: 0.06, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6 }),
    lit: new THREE.MeshBasicMaterial(),
    print: new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  };
}

export type Materials = ReturnType<typeof createMaterials>;

export function paint(m: Materials, colors: SkinColors): void {
  // ผิวด้านรับแสงกว้างกว่าผิวเงา สีขาวจึงต้องหรี่ลง และสีดำต้องสว่างขึ้น ให้เห็นรอยต่อ
  const { r, g, b } = m.shell.color.set(colors.shell);
  m.shell.color.multiplyScalar(1.5 - 0.9 * Math.max(r, g, b) ** 0.5);
  m.frame.color.set(colors.frame);
  m.lit.color.set(colors.glow);
  m.print.color.set(colors.print);
}

/** ชุดก่อสร้างของปืนหนึ่งกระบอก ชิ้นที่ใช้ซ้ำทุกแบบอยู่ที่นี่ */
export class Builder extends Kit {
  constructor(readonly m: Materials) {
    super();
  }

  /** แผ่นตามรูปด้านข้าง หนาตามแกน Z */
  plate(points: readonly XY[], width: number, material: THREE.Material, { radius = 0.05, bevel = 0.04, holes = [] as readonly (readonly XY[])[], z = 0 } = {}): void {
    const shape = outline(points, radius);
    for (const hole of holes) shape.holes.push(outline(hole, radius, new THREE.Path()));
    this.add(slab(shape, width, bevel), material, 0, 0, z);
  }

  /** แผ่นบางปิดข้างทั้งสองฝั่ง z คือผิวข้างปืน */
  cheek(points: readonly XY[], z: number, material: THREE.Material, { thick = 0.04, radius = 0.03, bevel = 0.012 } = {}): void {
    this.addSides(() => slab(outline(points, radius), thick, bevel), material, 0, 0, z);
  }

  /** แท่งยาวตามแกน X จากรูปหน้าตัด (z, y) */
  bar(section: readonly XY[], from: number, to: number, material: THREE.Material, { radius = 0.05, bevel = 0.025 } = {}): void {
    this.add(slab(outline(section, radius), to - from, bevel).rotateY(Math.PI / 2), material, (from + to) / 2);
  }

  /** ชิ้นกลึงแกน X */
  lathe(profile: readonly XY[], material: THREE.Material, y = 0, z = 0, segments = 40): void {
    this.add(turned(profile, segments), material, 0, y, z);
  }

  /** สลักหรือน็อตหัวหกเหลี่ยมสองข้าง */
  pin(x: number, y: number, z: number, size = 0.045, hex = true): void {
    this.addSides(() => new THREE.CylinderGeometry(size, size * 1.1, 0.03, 20).rotateX(Math.PI / 2), this.m.steel, x, y, z);
    if (hex) this.addSides(() => new THREE.CylinderGeometry(size * 0.5, size * 0.5, 0.012, 6).rotateX(Math.PI / 2), this.m.dark, x, y, z + 0.013);
  }

  /** รางติดอุปกรณ์มาตรฐาน ฟันถี่เท่ากันตลอด */
  rail(from: number, to: number, y: number, width = 0.21): void {
    this.bar([[-width * 0.36, y - 0.05], [width * 0.36, y - 0.05], [width * 0.36, y + 0.03], [-width * 0.36, y + 0.03]], from, to, this.m.frame, { radius: 0.01, bevel: 0.008 });
    const pitch = 0.1;
    const w = width / 2;
    const tooth: XY[] = [[-w * 0.72, y], [w * 0.72, y], [w, y + 0.045], [w * 0.8, y + 0.085], [-w * 0.8, y + 0.085], [-w, y + 0.045]];
    for (let x = from + 0.04; x < to - 0.03; x += pitch) this.add(slab(outline(tooth, 0.008), 0.054, 0.006, [1, 1]).rotateY(Math.PI / 2), this.m.frame, x);
  }

  /** ร่องเซาะเรียงกันทั้งสองข้าง เอียงตาม lean */
  grooves(from: number, count: number, pitch: number, y: number, height: number, z: number, material: THREE.Material = this.m.dark, lean = 0.12, width = 0.035): void {
    for (let i = 0; i < count; i++) {
      const x = from + i * pitch;
      this.addSides(() => slab(outline([[x - lean * height - width, y - height / 2], [x - lean * height + width, y - height / 2], [x + lean * height + width, y + height / 2], [x + lean * height - width, y + height / 2]], 0.012), 0.02, 0.006), material, 0, 0, z);
    }
  }

  /** ปลอกลดแสง: ผ่าเป็นร่องรอบปลาย */
  muzzleBrake(from: number, length: number, radius: number, slots = 6): void {
    const [a, b] = [from, from + length];
    this.lathe([[a, 0], [a, radius * 0.86], [a + 0.05, radius], [b - 0.05, radius], [b, radius * 0.9], [b, radius * 0.55], [b - length * 0.5, radius * 0.5], [b - length * 0.5, 0]], this.m.steel);
    for (let i = 0; i < slots; i++) {
      this.add(new RoundedBoxGeometry(length * 0.55, 0.03, radius * 0.42, 2, 0.012).translate(0, radius * 0.985, 0).rotateX(((i + 0.5) * Math.PI * 2) / slots), this.m.dark, a + length * 0.58);
    }
    this.add(new THREE.CircleGeometry(radius * 0.5, 28).rotateY(Math.PI / 2), this.m.dark, b - length * 0.49);
  }

  /** โกร่งไกและไก x คือกลางไก */
  trigger(x: number, top: number, { width = 0.72, drop = 0.42, thick = 0.13 } = {}): void {
    const [l, r, b] = [x - width * 0.5, x + width * 0.55, top - drop];
    const outer: XY[] = [[l, top + 0.05], [r, top + 0.05], [r, b + 0.08], [r - 0.12, b - 0.04], [l, b - 0.04]];
    const inner: XY[] = [[l + 0.075, top - 0.03], [r - 0.075, top - 0.03], [r - 0.075, b + 0.12], [r - 0.155, b + 0.035], [l + 0.075, b + 0.035]];
    this.plate(outer, thick, this.m.frame, { radius: 0.04, bevel: 0.014, holes: [inner] });
    this.plate([[x - 0.02, top + 0.02], [x + 0.1, top + 0.02], [x + 0.045, top - 0.14], [x + 0.085, top - 0.3], [x + 0.02, top - 0.32], [x - 0.03, top - 0.15]], 0.075, this.m.steel, { radius: 0.02, bevel: 0.014 });
  }

  /** ชื่อเกมพิมพ์ข้างปืน */
  decal(root: THREE.Object3D, x: number, y: number, z: number, width: number, model: string): void {
    this.m.print.map ??= canvasTexture(1024, 256, (ctx) => drawDecal(ctx, model));
    for (const side of [1, -1]) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width / 4), this.m.print);
      mesh.position.set(x, y, side * (z + 0.002));
      if (side === -1) mesh.rotation.y = Math.PI;
      root.add(mesh);
    }
  }
}

function drawDecal(ctx: CanvasRenderingContext2D, model: string): void {
  const { path, height, stroke, lean } = WORDMARK;
  const scale = 1.55;
  ctx.strokeStyle = ctx.fillStyle = '#fff';
  ctx.save();
  ctx.transform(scale, 0, -lean * scale, scale, 20 + height * lean * scale, 26);
  ctx.lineWidth = stroke;
  ctx.stroke(new Path2D(path));
  ctx.restore();
  ctx.font = '600 74px "Anuphan Variable", sans-serif';
  ctx.fillText(model, 14, 220);
  for (let i = 0; i < 5; i++) {
    const x = 560 + i * 34;
    ctx.beginPath();
    ctx.moveTo(x, 218);
    ctx.lineTo(x + 16, 218);
    ctx.lineTo(x + 32, 168);
    ctx.lineTo(x + 16, 168);
    ctx.fill();
  }
}

/** กล้องจุดแดงแบบเปิด วางบนราง คืนตำแหน่งจุดเล็ง */
export function redDot(b: Builder, root: THREE.Object3D, x: number, y: number): void {
  const { m } = b;
  b.plate([[x - 0.42, y], [x + 0.42, y], [x + 0.36, y + 0.17], [x - 0.36, y + 0.17]], 0.34, m.frame, { radius: 0.04, bevel: 0.025 });
  const hood = outline([[-0.24, y + 0.14], [0.24, y + 0.14], [0.24, y + 0.52], [0.16, y + 0.62], [-0.16, y + 0.62], [-0.24, y + 0.52]], 0.05);
  hood.holes.push(outline([[-0.185, y + 0.2], [0.185, y + 0.2], [0.185, y + 0.49], [0.125, y + 0.56], [-0.125, y + 0.56], [-0.185, y + 0.49]], 0.04, new THREE.Path()));
  b.add(slab(hood, 0.42, 0.025).rotateY(Math.PI / 2), m.frame, x + 0.08);
  b.addSides(() => new THREE.CylinderGeometry(0.075, 0.08, 0.07, 24).rotateX(Math.PI / 2), m.steel, x - 0.16, y + 0.1, 0.19);
  b.pin(x + 0.22, y + 0.08, 0.17, 0.035);
  const pane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.38, 0.37).rotateY(Math.PI / 2),
    new THREE.MeshPhysicalMaterial({ color: '#ff9b6b', transparent: true, opacity: 0.13, roughness: 0.02, metalness: 0.6, depthWrite: false, side: THREE.DoubleSide }),
  );
  pane.position.set(x + 0.22, y + 0.38, 0);
  root.add(pane);
  b.add(new THREE.SphereGeometry(0.014, 12, 8), m.lit, x + 0.21, y + 0.38);
}

/** แสงปากกระบอก: sprite ถูกกว่า bloom เต็มจอมาก ห้ามใส่ไฟจริง เพราะเปิดปิดไฟแล้วทุกวัสดุต้องคอมไพล์ใหม่ เกมจะค้างตอนยิงนัดแรก */
export function muzzleFlash(root: THREE.Object3D, at: THREE.Vector3, size: number, color = '#ffb45e'): THREE.Group {
  const texture = glowTexture();
  const flash = new THREE.Group();
  flash.position.copy(at);
  flash.visible = false;
  const halo = (scale: number, opacity: number, tint: string) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: tint, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending }));
    sprite.scale.setScalar(scale * size);
    sprite.renderOrder = 3;
    flash.add(sprite);
  };
  halo(3, 0.9, color);
  halo(1.3, 1, '#fff3d6');
  // เปลวแฉก ให้ต่างจากดวงไฟกลม ๆ
  const flame = new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  for (let i = 0; i < 5; i++) {
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.12 * size, (i ? 0.7 : 1.5) * size, 8, 1, true).rotateZ(-Math.PI / 2).translate(((i ? 0.35 : 0.75) + 0.05) * size, 0, 0), flame);
    if (i) spike.rotation.set((i * Math.PI) / 2, 0, 0.95, 'XYZ');
    flash.add(spike);
  }
  root.add(flash);
  return flash;
}

/** ปลอกหรือลูกกระสุน ชี้ +X ปลายหัวอยู่ที่ length */
export function cartridge(b: Builder, x: number, y: number, z: number, radius: number, length: number, pitch = 0): void {
  const body = turned([[0, 0], [0, radius], [length * 0.05, radius], [length * 0.07, radius * 0.86], [length * 0.09, radius], [length * 0.62, radius * 0.97], [length * 0.7, radius * 0.66], [length * 0.72, 0]], 18);
  const head = turned([[length * 0.7, 0], [length * 0.7, radius * 0.64], [length * 0.84, radius * 0.5], [length, 0.004], [length, 0]], 18);
  b.add(body.rotateZ(pitch), b.m.brass, x, y, z);
  b.add(head.rotateZ(pitch), b.m.bright, x, y, z);
}

/** หลอดโค้งผ่านจุด ปลายมน ใช้ทำนิ้วและสายรัด */
function finger(points: readonly THREE.Vector3[], radius: number, taper = 0.82): THREE.BufferGeometry[] {
  const curve = new THREE.CatmullRomCurve3([...points]);
  const tube = new THREE.TubeGeometry(curve, 22, 1, 14);
  const p = tube.attributes.position!;
  const ring = 15;
  const centre = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const t = Math.floor(i / ring) / 22;
    curve.getPointAt(t, centre);
    // ข้อนิ้วหนากว่าระหว่างข้อเล็กน้อย
    const r = radius * (1 - (1 - taper) * t) * (1 + 0.07 * Math.cos(t * Math.PI * 4));
    v.fromBufferAttribute(p, i).sub(centre).multiplyScalar(r).add(centre);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  tube.computeVertexNormals();
  const tip = new THREE.SphereGeometry(radius * taper * 1.05, 16, 12);
  const end = points.at(-1)!;
  return [tube, tip.translate(end.x, end.y, end.z)];
}

const glove = {
  cloth: new THREE.MeshStandardMaterial({ color: '#2a2e33', roughness: 0.92 }),
  pad: new THREE.MeshStandardMaterial({ color: '#121417', roughness: 0.7 }),
  sleeve: new THREE.MeshStandardMaterial({ color: '#3c4248', roughness: 0.95 }),
  strap: new THREE.MeshStandardMaterial({ color: '#f04a0a', roughness: 0.6 }),
};

const X = V(1, 0, 0);
const Y = V(0, 1, 0);

/**
 * มือสวมถุงมือกำแท่งตามแกน X จากด้านล่าง: ฝ่ามืออยู่ใต้แท่ง นิ้วโอบขึ้นฝั่งขวา นิ้วโป้งแนบฝั่งซ้าย
 * bar คือครึ่งความกว้างและครึ่งความสูงของแท่ง at กับ turn คือท่าปกติบนปืน elbow คือจุดที่แขนชี้ไปหา
 */
export function gloveHand(bar: { w: number; h: number }, at: XYZ, turn: XYZ, elbow: XYZ, size = 1): Hand {
  const group = new THREE.Group();
  const kit = new Kit();
  const { w, h } = bar;
  // ฝ่ามือ
  kit.add(pebble(0.46, 0.17, w * 0.75 + 0.2, 3.2, ball()), glove.cloth, 0, -h - 0.16, 0);
  kit.add(pebble(0.4, 0.12, w * 0.6 + 0.12, 3.4, ball()), glove.pad, 0.02, -h - 0.27, -0.03);
  for (let i = 0; i < 4; i++) {
    const x = 0.34 - i * 0.215;
    const reach = [0.96, 1.05, 1, 0.84][i]!;
    const r = [0.112, 0.116, 0.112, 0.1][i]!;
    const path = [V(x * 0.95, -h - 0.16, w * 0.35), V(x, -h - 0.12, w + 0.1), V(x, -h * 0.1, w + 0.17), V(x + 0.01, h * 0.62 * reach, w + 0.1), V(x + 0.015, h * 0.98 * reach, w * 0.72)];
    for (const part of finger(path, r)) kit.add(part, glove.cloth);
    // แผ่นกันกระแทกหลังข้อนิ้ว
    kit.add(pebble(0.085, 0.13, 0.05, 3, ball()), glove.pad, x, -h * 0.35, w + 0.27);
  }
  for (const part of finger([V(-0.3, -h - 0.12, -w * 0.5), V(-0.22, -h * 0.75, -w - 0.12), V(-0.02, -h * 0.12, -w - 0.17), V(0.22, h * 0.32, -w - 0.12)], 0.128, 0.86)) kit.add(part, glove.cloth);
  kit.add(pebble(0.1, 0.075, 0.05, 3, ball()), glove.pad, 0.06, h * 0.06, -w - 0.27);
  kit.build(group);

  // แขนหมุนรอบข้อมือได้ จึงชี้ไปหาศอกเสมอไม่ว่ามือจะไปจับตรงไหน
  const arm = new THREE.Group();
  arm.position.set(-0.34, -h - 0.2, -w * 0.15);
  group.add(arm);
  const ring = (from: number, to: number, r0: number, r1: number, material: THREE.Material, squash = 0.86) =>
    kit.add(new THREE.CylinderGeometry(r1, r0, to - from, 28, 1).scale(1, 1, squash), material, 0, (from + to) / 2);
  kit.add(pebble(0.29, 0.26, 0.27, 2.3, ball()), glove.cloth);
  ring(0.05, 0.62, 0.27, 0.3, glove.cloth);
  ring(0.26, 0.42, 0.31, 0.315, glove.pad);
  ring(0.3, 0.38, 0.322, 0.325, glove.strap);
  ring(0.58, 0.72, 0.345, 0.36, glove.pad);
  ring(0.68, 5.5, 0.36, 0.6, glove.sleeve, 0.9);
  for (let i = 0; i < 5; i++) ring(0.95 + i * 0.4, 1.0 + i * 0.4, 0.388 + i * 0.02, 0.39 + i * 0.02, glove.sleeve, 0.9);
  kit.build(arm);

  const mirrored = size < 0;
  group.scale.set(Math.abs(size), Math.abs(size), size);
  const [base, joint] = [new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn, 'ZYX')), new THREE.Quaternion()];
  const target = V(...elbow);
  const toElbow = new THREE.Vector3();
  const euler = new THREE.Euler();
  return {
    group,
    pose([x, y, z, pitch, yaw, roll], gunRoll = 0) {
      group.position.set(at[0] + x!, at[1] + y!, at[2] + z!);
      group.quaternion.setFromEuler(euler.set(roll!, yaw!, pitch!, 'ZYX')).multiply(base);
      toElbow.copy(target).applyAxisAngle(X, -gunRoll).sub(group.position).applyQuaternion(joint.copy(group.quaternion).invert());
      if (mirrored) toElbow.z *= -1;
      toElbow.divideScalar(Math.abs(size)).sub(arm.position).normalize();
      arm.quaternion.setFromUnitVectors(Y, toElbow);
    },
  };
}

type XYZ = readonly [x: number, y: number, z: number];
const ball = () => new THREE.SphereGeometry(1, 24, 16);

/** มือขวากำด้ามปืน at คือกลางด้าม slant คือมุมเอียงของด้าม */
export function gripHand(at: XYZ, slant: number, elbow: XYZ, size = 1, bar = { w: 0.2, h: 0.27 }): Hand {
  const hand = gloveHand(bar, [0, 0, 0], [0, 0, 0], [0, 0, 0], -size);
  // ฝ่ามืออยู่หลังด้าม นิ้วโอบไปข้างหน้า
  const turn = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), -slant).multiply(new THREE.Quaternion(Math.SQRT1_2, Math.SQRT1_2, 0, 0));
  hand.group.position.set(...at);
  hand.group.quaternion.copy(turn);
  const arm = hand.group.children.at(-1)!;
  const toElbow = V(...elbow).sub(hand.group.position).applyQuaternion(turn.clone().invert());
  toElbow.z *= -1;
  arm.quaternion.setFromUnitVectors(Y, toElbow.divideScalar(size).sub(arm.position).normalize());
  return hand;
}
