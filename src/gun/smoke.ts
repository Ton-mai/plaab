import * as THREE from 'three';
import { CONFIG } from '../config';
import { canvasTexture } from '../three/kit';

const COUNT = 12;

/** ก้อนควันนุ่ม ขอบไม่เรียบ */
const puffTexture = () =>
  canvasTexture(128, 128, (ctx) => {
    for (let i = 0; i < 22; i++) {
      const [angle, far] = [Math.random() * Math.PI * 2, Math.random() ** 0.7 * 30];
      const [x, y, r] = [64 + Math.cos(angle) * far, 64 + Math.sin(angle) * far, 13 + Math.random() * 19];
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const shade = 205 + Math.round(Math.random() * 50);
      g.addColorStop(0, `rgba(${shade},${shade},${shade},0.2)`);
      g.addColorStop(1, `rgba(${shade},${shade},${shade},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 128, 128);
    }
  });

/** ควันปากกระบอก พุ่งไปข้างหน้าแล้วลอยขึ้นและจาง ใช้ก้อนเดิมวนซ้ำ */
export class Smoke {
  readonly sprites: THREE.Sprite[];
  private readonly puffs = Array.from({ length: COUNT }, () => ({ from: new THREE.Vector3(), speed: new THREE.Vector3(), bornAt: -Infinity, lifeMs: 1, size: 1, thick: 0, spin: 0 }));
  private next = 0;

  constructor() {
    const maps = [puffTexture(), puffTexture()];
    this.sprites = this.puffs.map((_, i) => {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: maps[i % 2]!, transparent: true, depthWrite: false, toneMapped: false }));
      sprite.visible = false;
      sprite.renderOrder = 2;
      return sprite;
    });
  }

  clear(): void {
    for (const puff of this.puffs) puff.bornAt = -Infinity;
    for (const sprite of this.sprites) sprite.visible = false;
  }

  /** forward คือทิศที่ปากกระบอกชี้ */
  puff(at: THREE.Vector3, forward: THREE.Vector3, size: number, thick: number, now: number): void {
    const puff = this.puffs[this.next]!;
    this.next = (this.next + 1) % COUNT;
    const spread = () => (Math.random() - 0.5) * 0.5;
    puff.from.copy(at).addScaledVector(forward, 0.1);
    puff.speed.copy(forward).multiplyScalar(1.5 + Math.random()).add(new THREE.Vector3(spread(), spread(), spread()));
    Object.assign(puff, { bornAt: now, lifeMs: CONFIG.fx.smokeMs * (0.7 + Math.random() * 0.3), size, thick, spin: spread() * 3 });
  }

  /** คืน true ถ้ายังมีควันอยู่ */
  update(now: number): boolean {
    let drifting = false;
    this.puffs.forEach(({ from, speed, bornAt, lifeMs, size, thick, spin }, i) => {
      const sprite = this.sprites[i]!;
      const age = (now - bornAt) / lifeMs;
      drifting ||= age < 1;
      sprite.visible = age >= 0 && age < 1;
      if (!sprite.visible) return;
      const t = (now - bornAt) / 1000;
      // อากาศหน่วงให้หยุดพุ่งเร็ว แล้วลอยขึ้นช้า ๆ
      sprite.position.copy(from).addScaledVector(speed, (1 - Math.exp(-6 * t)) / 6);
      sprite.position.y += 0.28 * t;
      sprite.scale.setScalar(size * (0.35 + 1.25 * Math.sqrt(age)));
      sprite.material.rotation = i + spin * t;
      sprite.material.opacity = thick * Math.min(1, age * 9) * (1 - age) ** 1.6;
    });
    return drifting;
  }
}
