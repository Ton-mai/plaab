import * as THREE from 'three';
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
  burn(age: number, small?: number): number;
  /** เปิดทุกภาพพร้อมกัน ไว้ส่งขึ้นการ์ดจอก่อนนัดแรก */
  warm(on: boolean): void;
}

const VARIANTS = 3;
/** ความร้อน 0-1 เป็นสีเปลว: แดงคล้ำ ส้ม เหลือง ขาว */
const HEAT: readonly (readonly [at: number, r: number, g: number, b: number])[] = [[0, 190, 62, 12], [0.22, 255, 118, 34], [0.45, 255, 186, 88], [0.68, 255, 232, 172], [0.88, 255, 250, 236], [1, 255, 255, 255]];

function heatColor(heat: number): [number, number, number] {
  const i = Math.max(1, HEAT.findIndex(([at]) => at >= heat));
  const [from, to] = [HEAT[i - 1]!, HEAT[i]!];
  const k = Math.max(0, Math.min(1, (heat - from[0]) / (to[0] - from[0])));
  return [from[1] + (to[1] - from[1]) * k, from[2] + (to[2] - from[2]) * k, from[3] + (to[3] - from[3]) * k];
}

/** ผิวไฟขรุขระ: คลื่นหลายความถี่ซ้อนกัน เฟสสุ่ม */
function ripple(): (x: number, y: number) => number {
  const waves = [2.1, 4.3, 7.9, 13.7].map((f) => ({ f, a: Math.random() * 7, b: Math.random() * 7, turn: Math.random() * Math.PI }));
  return (x, y) => waves.reduce((sum, { f, a, b, turn }) => sum + (Math.sin((x * Math.cos(turn) + y * Math.sin(turn)) * f + a) * Math.sin((y * Math.cos(turn) - x * Math.sin(turn)) * f + b)) / Math.sqrt(f), 0);
}

function fire(width: number, height: number, heat: (x: number, y: number) => number): THREE.CanvasTexture {
  return canvasTexture(width, height, (ctx) => {
    const image = ctx.createImageData(width, height);
    for (let i = 0, y = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i += 4) {
        const h = Math.max(0, Math.min(1, heat((x + 0.5) / width, (y + 0.5) / height)));
        image.data.set([...heatColor(h), Math.min(1, h * 1.7) ** 1.5 * 255], i);
      }
    }
    ctx.putImageData(image, 0, 0);
  });
}

/** มองจากด้านหลังปืน เปลวแตกเป็นแฉกรอบปากกระบอก */
function burst(lobes: number, reach: number): THREE.CanvasTexture {
  const noise = ripple();
  const arms = Array.from({ length: lobes }, (_, i) => ({ at: ((i + (Math.random() - 0.5) * 0.35) / lobes) * Math.PI * 2, long: reach * (0.65 + Math.random() * 0.35), thin: 9 + Math.random() * 12 }));
  const sparks = Array.from({ length: 14 }, () => ({ at: Math.random() * Math.PI * 2, r: 0.5 + Math.random() * 0.45, long: 0.04 + Math.random() * 0.13, hot: 0.45 + Math.random() * 0.5 }));
  return fire(160, 160, (u, v) => {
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
function jet(): THREE.CanvasTexture {
  const noise = ripple();
  return fire(192, 80, (u, v) => {
    const wide = 0.16 + 0.62 * Math.sin(Math.PI * Math.min(1, u * 1.08) ** 0.75) * (1 + 0.22 * noise(u * 4, 1));
    const off = Math.abs(v * 2 - 1 + 0.12 * noise(u * 3, 7) * u) / wide;
    return (1.18 - off) * (1.12 - u) * 1.1 + 0.12 * noise(u * 7, v * 4) * u - 0.05;
  });
}

let glow: THREE.Texture | null = null;

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false } as const;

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
    this.bursts = Array.from({ length: VARIANTS }, () => new THREE.Sprite(new THREE.SpriteMaterial({ ...additive, map: burst(lobes, reach) })));
    const flame = new THREE.MeshBasicMaterial({ ...additive, map: jet(), side: THREE.DoubleSide, forceSinglePass: true });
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
  }

  /** เลือกหน้าตาของนัดใหม่ */
  ignite(): void {
    this.shown = (this.shown + 1 + Math.floor(Math.random() * (VARIANTS - 1))) % VARIANTS;
    this.scale = 0.85 + Math.random() * 0.3;
    this.bursts.forEach((sprite, i) => (sprite.visible = i === this.shown));
    this.bursts[this.shown]!.material.rotation = (Math.random() - 0.5) * 0.7;
    const roll = Math.random() * Math.PI;
    this.jets.forEach((mesh, i) => (mesh.rotation.x = roll + (i * Math.PI) / 3));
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
    return heat;
  }
}
