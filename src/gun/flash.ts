import * as THREE from 'three';
import type { EffectId } from '../core/looks';
import { EFFECT_LOOKS, zigzag, type Heat } from '../fx/effects';
import { canvasTexture, glowTexture } from '../three/kit';

/** ไฟปากกระบอก: หน้าตาขึ้นกับปลอกลดแสงและแรงของปืน */
export interface FlashLook {
  size: number;
  /** จำนวนแฉก 0 คือลูกไฟกลมไม่เป็นแฉก */
  lobes: number;
  /** แฉกยาวกว่าแกนกลางแค่ไหน */
  reach: number;
  /** เปลวที่พุ่งไปข้างหน้ายาวกี่เท่าของขนาด */
  tongue: number;
}

/** ไฟแลบของปืนหนึ่งกระบอก */
export interface Flash {
  group: THREE.Group;
  size: number;
  ignite(): void;
  /** เปลี่ยนสีและรูปไฟตามเอฟเฟกต์ */
  dress(effect: EffectId): void;
  burn(age: number, small?: number): number;
  /** เปิดทุกภาพพร้อมกัน ไว้ส่งขึ้นการ์ดจอก่อนนัดแรก */
  warm(on: boolean): void;
}

const VARIANTS = 3;
/** สีของเปลวทุกระดับความร้อน เปลี่ยนเอฟเฟกต์แล้วระบายใหม่จากแผ่นความร้อนเดิม ไม่ต้องคำนวณเปลวซ้ำ */
function palette(heat: Heat): Uint8ClampedArray {
  const colors = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const h = i / 255;
    const next = Math.max(1, heat.findIndex(([at]) => at >= h));
    const [from, to] = [heat[next - 1]!, heat[next]!];
    const k = (h - from[0]) / (to[0] - from[0]);
    colors.set([from[1] + (to[1] - from[1]) * k, from[2] + (to[2] - from[2]) * k, from[3] + (to[3] - from[3]) * k, Math.min(1, h * 1.7) ** 1.5 * 255], i * 4);
  }
  return colors;
}

/** แผ่นไฟหนึ่งแผ่น จำความร้อนไว้ */
class Fire {
  readonly texture: THREE.CanvasTexture;
  private readonly heat: Uint8ClampedArray;

  constructor(private readonly width: number, private readonly height: number, heat: (x: number, y: number) => number) {
    this.texture = canvasTexture(width, height, () => {});
    this.heat = new Uint8ClampedArray(width * height);
    for (let i = 0, y = 0; y < height; y++) for (let x = 0; x < width; x++, i++) this.heat[i] = heat((x + 0.5) / width, (y + 0.5) / height) * 255;
  }

  tint(colors: Uint8ClampedArray): void {
    const ctx = (this.texture.image as HTMLCanvasElement).getContext('2d')!;
    const image = ctx.createImageData(this.width, this.height);
    this.heat.forEach((h, i) => image.data.set(colors.subarray(h * 4, h * 4 + 4), i * 4));
    ctx.putImageData(image, 0, 0);
    this.texture.needsUpdate = true;
  }
}

/** ผิวไฟขรุขระ: คลื่นหลายความถี่ซ้อนกัน เฟสสุ่ม */
function ripple(): (x: number, y: number) => number {
  const waves = [2.1, 4.3, 7.9, 13.7].map((f) => ({ f, a: Math.random() * 7, b: Math.random() * 7, turn: Math.random() * Math.PI }));
  return (x, y) => waves.reduce((sum, { f, a, b, turn }) => sum + (Math.sin((x * Math.cos(turn) + y * Math.sin(turn)) * f + a) * Math.sin((y * Math.cos(turn) - x * Math.sin(turn)) * f + b)) / Math.sqrt(f), 0);
}

/** มองจากด้านหลังปืน เปลวแตกเป็นแฉกรอบปากกระบอก */
function burst(lobes: number, reach: number): Fire {
  const noise = ripple();
  const arms = Array.from({ length: lobes }, (_, i) => ({ at: ((i + (Math.random() - 0.5) * 0.35) / lobes) * Math.PI * 2, long: reach * (0.65 + Math.random() * 0.35), thin: 9 + Math.random() * 12 }));
  const sparks = Array.from({ length: 14 }, () => ({ at: Math.random() * Math.PI * 2, r: 0.5 + Math.random() * 0.45, long: 0.04 + Math.random() * 0.13, hot: 0.45 + Math.random() * 0.5 }));
  return new Fire(160, 160, (u, v) => {
    const [x, y] = [u * 2 - 1, v * 2 - 1];
    const r = Math.hypot(x, y);
    const angle = Math.atan2(y, x);
    let edge = lobes ? 0.36 : 0.66;
    for (const { at, long, thin } of arms) edge += long * Math.max(0, Math.cos(angle - at)) ** thin;
    edge = Math.min(0.97, edge * (1 + 0.13 * noise(x * 2 + 5, y * 2) + 0.09 * noise(angle * 2.6, 3)));
    let heat = r < edge ? (1 - r / edge) ** 1.15 * 1.35 + 0.09 * noise(x * 4, y * 4) * (r / edge) * (1 - r / edge) * 4 : 0;
    for (const spark of sparks) {
      // ประกายเป็นขีดพุ่งออกจากกลาง
      const [out, side] = [x * Math.cos(spark.at) + y * Math.sin(spark.at) - spark.r, Math.abs(y * Math.cos(spark.at) - x * Math.sin(spark.at))];
      if (Math.abs(out) < spark.long && side < 0.016) heat = Math.max(heat, spark.hot * (1 - side / 0.016) * (1 - Math.abs(out) / spark.long));
    }
    // ขอบภาพต้องดำสนิท ไม่อย่างนั้นเห็นเป็นสี่เหลี่ยม
    return heat * Math.min(1, (1 - Math.max(Math.abs(x), Math.abs(y))) * 12);
  });
}

/** เปลวที่พุ่งไปข้างหน้า มองจากด้านข้าง */
function jet(): Fire {
  const noise = ripple();
  return new Fire(192, 80, (u, v) => {
    const wide = 0.16 + 0.62 * Math.sin(Math.PI * Math.min(1, u * 1.08) ** 0.75) * (1 + 0.22 * noise(u * 4, 1));
    const off = Math.abs(v * 2 - 1 + 0.12 * noise(u * 3, 7) * u) / wide;
    return (1.18 - off) * (1.12 - u) * 1.1 + 0.12 * noise(u * 7, v * 4) * u - 0.05;
  });
}

let glow: THREE.Texture | null = null;

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false } as const;

/** ลวดลายเฉพาะเอฟเฟกต์ที่ซ้อนรอบไฟปากกระบอก ปืนทุกกระบอกใช้ร่วมกัน */
const CRESTS: Partial<Record<EffectId, (ctx: CanvasRenderingContext2D) => void>> = {
  volt: (ctx) => {
    ctx.lineJoin = 'round';
    for (let i = 0; i < 7; i++) {
      const [angle, long] = [((i + Math.random() * 0.6) / 7) * Math.PI * 2, 74 + Math.random() * 46];
      const line = zigzag(7, 0.17);
      const path = new Path2D();
      for (const [along, aside] of line) path.lineTo((Math.cos(angle) * along - Math.sin(angle) * aside) * long, (Math.sin(angle) * along + Math.cos(angle) * aside) * long);
      for (const [tint, width] of [['rgb(50 80 255 / 0.4)', 10], ['rgb(120 160 255 / 0.8)', 4.5], ['#fff', 1.8]] as const) {
        ctx.strokeStyle = tint;
        ctx.lineWidth = width;
        ctx.stroke(path);
      }
    }
  },
  frost: (ctx) => {
    for (let i = 0; i < 11; i++) {
      const [angle, long, wide] = [((i + Math.random() * 0.4) / 11) * Math.PI * 2, i % 2 ? 58 + Math.random() * 24 : 92 + Math.random() * 30, 5 + Math.random() * 5];
      ctx.save();
      ctx.rotate(angle);
      // ผลึกสองหน้า ด้านรับแสงสว่างกว่า
      for (const [tint, side] of [['rgb(236 251 255 / 0.95)', 1], ['rgb(110 196 236 / 0.85)', -1]] as const) {
        ctx.fillStyle = tint;
        ctx.beginPath();
        ctx.moveTo(14, 0);
        ctx.lineTo(long * 0.42, wide * side);
        ctx.lineTo(long, 0);
        ctx.fill();
      }
      ctx.restore();
    }
  },
  plasma: (ctx) => {
    for (const [r, width, tint] of [[86, 16, 'rgb(14 200 96 / 0.35)'], [86, 6, 'rgb(90 255 160 / 0.9)'], [86, 2, '#fff'], [54, 9, 'rgb(20 220 108 / 0.4)'], [54, 2.5, 'rgb(200 255 224 / 0.9)']] as const) {
      ctx.strokeStyle = tint;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  },
};
const crests = new Map<EffectId, THREE.Texture | null>();

function crestOf(effect: EffectId): THREE.Texture | null {
  if (!crests.has(effect)) {
    const draw = CRESTS[effect];
    crests.set(effect, draw ? canvasTexture(256, 256, (ctx) => {
      ctx.translate(128, 128);
      draw(ctx);
    }) : null);
  }
  return crests.get(effect)!;
}

/** "r g b" เป็นสีที่ three.js อ่านได้ */
export const colorOf = (tint: string) => `rgb(${tint.replaceAll(' ', ',')})`;

/** ลวดลายรอบไฟ ใช้ได้ทั้งปืนกระสุนและปืนเลเซอร์ */
export class Crest {
  readonly sprite: THREE.Sprite;
  private grows = false;
  private worn = false;

  constructor(private readonly size: number) {
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ ...additive }));
    this.sprite.renderOrder = 4;
    this.sprite.visible = false;
  }

  dress(effect: EffectId): void {
    const map = crestOf(effect);
    this.worn = map !== null;
    this.sprite.visible = this.worn;
    this.grows = effect === 'plasma';
    if (!map) return;
    this.sprite.material.map = map;
    this.sprite.material.needsUpdate = true;
  }

  ignite(): void {
    this.sprite.material.rotation = Math.random() * Math.PI * 2;
  }

  /** วงคลื่นขยายออก ลายอื่นหดลงเล็กน้อย */
  burn(age: number, small: number): void {
    if (!this.worn) return;
    this.sprite.scale.setScalar(this.size * small * (this.grows ? 0.5 + 1.5 * Math.sqrt(age) : 1.15 - age * 0.25));
    this.sprite.material.opacity = (1 - age) ** (this.grows ? 1.1 : 0.7);
  }
}


/**
 * แสงปากกระบอก: sprite ถูกกว่า bloom เต็มจอมาก
 * สว่างจ้าแวบแรกแล้วหดเป็นส้มก่อนดับ แต่ละนัดหน้าตาไม่ซ้ำ
 */
export class MuzzleFlash implements Flash {
  readonly group = new THREE.Group();
  readonly size: number;
  private readonly bursts: THREE.Sprite[];
  private readonly jets: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[];
  private readonly halo: THREE.Sprite;
  private readonly fires: Fire[];
  private readonly crest: Crest;
  private worn: EffectId | null = null;
  private shown = 0;
  private scale = 1;

  constructor(root: THREE.Object3D, at: THREE.Vector3, { size, lobes, reach, tongue }: FlashLook) {
    this.size = size;
    this.group.position.copy(at);
    this.group.visible = false;
    root.add(this.group);
    glow ??= glowTexture();
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ ...additive, map: glow, color: '#ff9a45' }));
    this.halo.scale.setScalar(size * 4.4);
    const [side, ...fronts] = [jet(), ...Array.from({ length: VARIANTS }, () => burst(lobes, reach))] as [Fire, ...Fire[]];
    this.fires = [side, ...fronts];
    this.bursts = fronts.map(({ texture }) => new THREE.Sprite(new THREE.SpriteMaterial({ ...additive, map: texture })));
    const flame = new THREE.MeshBasicMaterial({ ...additive, map: side.texture, side: THREE.DoubleSide, forceSinglePass: true });
    this.jets = [0, 1, 2].map((i) => {
      const plane = new THREE.PlaneGeometry(tongue * size, size * 0.95).translate((tongue * size) / 2 - 0.04, 0, 0);
      const mesh = new THREE.Mesh(plane, flame);
      mesh.rotation.x = (i * Math.PI) / 3;
      return mesh;
    });
    for (const part of [this.halo, ...this.bursts, ...this.jets]) {
      part.renderOrder = 3;
      this.group.add(part);
    }
    this.crest = new Crest(size * 2.7);
    this.group.add(this.crest.sprite);
    this.dress('spark');
  }

  dress(effect: EffectId): void {
    if (effect === this.worn) return;
    this.worn = effect;
    const { heat, light } = EFFECT_LOOKS[effect];
    const colors = palette(heat);
    for (const fire of this.fires) fire.tint(colors);
    this.halo.material.color.set(colorOf(light));
    this.crest.dress(effect);
  }

  /** เลือกหน้าตาของนัดใหม่ */
  ignite(): void {
    this.shown = (this.shown + 1 + Math.floor(Math.random() * (VARIANTS - 1))) % VARIANTS;
    this.scale = 0.85 + Math.random() * 0.3;
    this.bursts.forEach((sprite, i) => (sprite.visible = i === this.shown));
    this.bursts[this.shown]!.material.rotation = (Math.random() - 0.5) * 0.7;
    const roll = Math.random() * Math.PI;
    this.jets.forEach((mesh, i) => (mesh.rotation.x = roll + (i * Math.PI) / 3));
    this.crest.ignite();
  }

  warm(on: boolean): void {
    this.group.visible = on;
    for (const sprite of this.bursts) sprite.visible = on;
  }

  /** age 0-1 ของเวลาที่ไฟติด small ย่อตอนเล็ง ไฟจะได้ไม่บังเป้า คืนความสว่าง */
  burn(age: number, small = 1): number {
    const lit = age >= 0 && age < 1;
    this.group.visible = lit;
    if (!lit) return 0;
    const heat = (1 - age) ** 1.3;
    const grow = (age < 0.2 ? 0.8 + age : 1 - (age - 0.2) * 0.45) * this.scale * small;
    const front = this.bursts[this.shown]!;
    front.scale.setScalar(this.size * 2.5 * grow);
    front.material.opacity = Math.min(1, heat * 1.35);
    this.jets[0]!.material.opacity = Math.min(1, heat * 1.1);
    for (const mesh of this.jets) mesh.scale.set(grow, grow, grow);
    this.halo.material.opacity = heat * 0.55;
    this.crest.burn(age, small);
    return heat;
  }
}
