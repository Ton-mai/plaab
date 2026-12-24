import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type XY = readonly [x: number, y: number];

export const V = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

/** เส้นรอบรูปจากจุดมุม ลบมุมมนเท่ากันทุกมุม ใช้เป็นรูเจาะได้ด้วย */
export function outline<T extends THREE.Path = THREE.Shape>(points: readonly XY[], radius: number, path: T = new THREE.Shape() as unknown as T): T {
  const n = points.length;
  points.forEach(([x, y], i) => {
    const [ax, ay] = points[(i + n - 1) % n]!;
    const [bx, by] = points[(i + 1) % n]!;
    const toward = (tx: number, ty: number): XY => {
      const length = Math.hypot(tx - x, ty - y);
      const k = Math.min(radius, length * 0.45) / length;
      return [x + (tx - x) * k, y + (ty - y) * k];
    };
    const [from, to] = [toward(ax, ay), toward(bx, by)];
    if (i === 0) path.moveTo(...from);
    else path.lineTo(...from);
    path.quadraticCurveTo(x, y, ...to);
  });
  path.closePath();
  return path;
}

/** สี่เหลี่ยมเอียงตามแนวรอยต่อเกราะ กลางอยู่ที่ x,y */
export const slanted = (x: number, y: number, width: number, height: number, lean = 0.31): XY[] => {
  const [w, h] = [width / 2, height / 2];
  return [[x - w - h * lean, y - h], [x + w - h * lean, y - h], [x + w + h * lean, y + h], [x - w + h * lean, y + h]];
};

/** แผ่นหนาขอบลบมุม วางกลางแกน Z detail คือความละเอียดของขอบและมุมโค้ง */
export function slab(shape: THREE.Shape, depth: number, bevel: number, detail: readonly [edge: number, corner: number] = [4, 10]): THREE.BufferGeometry {
  const inner = depth - bevel * 2;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: inner, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: detail[0], curveSegments: detail[1],
  });
  return geometry.translate(0, 0, -inner / 2);
}

/** ชิ้นกลึงแกน X จากรายการ [x, รัศมี] ไล่ x จากน้อยไปมาก */
export function turned(profile: readonly XY[], segments = 48): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([x, r]) => new THREE.Vector2(r, x)), segments).rotateZ(-Math.PI / 2);
}

/** ก้อนมนอยู่ระหว่างทรงรีกับกล่อง ค่า e ยิ่งมากยิ่งเหลี่ยม */
export function pebble(x: number, y: number, z: number, e = 2.9, geometry: THREE.BufferGeometry = new THREE.SphereGeometry(1, 64, 44)): THREE.BufferGeometry {
  const p = geometry.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
    const r = (Math.abs(a) ** e + Math.abs(b) ** e + Math.abs(c) ** e) ** (-1 / e);
    p.setXYZ(i, a * r * x, b * r * y, c * r * z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** กลับด้านตามแกน Z และกลับลำดับจุดด้วย ไม่อย่างนั้นผิวจะหันเข้าข้างใน */
function mirrored(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const part = (geometry.index ? geometry.toNonIndexed() : geometry).scale(1, 1, -1);
  for (const attribute of Object.values(part.attributes) as THREE.BufferAttribute[]) {
    const { array, itemSize: n } = attribute;
    for (let i = 0; i < array.length; i += n * 3) {
      for (let k = 0; k < n; k++) [array[i + n + k], array[i + 2 * n + k]] = [array[i + 2 * n + k]!, array[i + n + k]!];
    }
  }
  return part;
}

/** สะสมชิ้นส่วนแล้วรวมเป็น mesh เดียวต่อวัสดุ โมเดลละเอียดจึงไม่ทำให้มือถือช้า */
export class Kit {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0): void {
    const part = geometry.index ? geometry.toNonIndexed() : geometry;
    part.translate(x, y, z);
    for (const name of Object.keys(part.attributes)) if (!['position', 'normal', 'uv'].includes(name)) part.deleteAttribute(name);
    this.parts.set(material, [...(this.parts.get(material) ?? []), part]);
  }

  /** ชิ้นเดียวกันทั้งซ้ายและขวา */
  addSides(make: () => THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number): void {
    this.add(make(), material, x, y, z);
    this.add(mirrored(make()), material, x, y, -z);
  }

  build(parent: THREE.Object3D): void {
    for (const [material, parts] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(parts), material);
      mesh.castShadow = mesh.receiveShadow = true;
      parent.add(mesh);
    }
    this.parts.clear();
  }
}

export function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

export function glowTexture(): THREE.Texture {
  return canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.45)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
}

/** ผิวยางกันลื่น: ปุ่มเล็กเรียงสลับ */
export function gripTexture(): THREE.Texture {
  const texture = canvasTexture(64, 64, (ctx) => {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#fff';
    for (const [x, y] of [[16, 16], [48, 48]] as const) {
      ctx.beginPath();
      ctx.moveTo(x, y - 13);
      ctx.lineTo(x + 13, y);
      ctx.lineTo(x, y + 13);
      ctx.lineTo(x - 13, y);
      ctx.fill();
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(11, 11);
  return texture;
}
