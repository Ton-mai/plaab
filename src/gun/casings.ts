import * as THREE from 'three';
import type { Port } from './model';

const COUNT = 8;
const LIFE_MS = 650;

/** ปลอกกระสุนที่กระเด็นออกจากช่องคัดปลอก ใช้ชิ้นเดิมวนซ้ำ */
export class Casings {
  readonly meshes: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshStandardMaterial>[];
  private readonly flights = Array.from({ length: COUNT }, () => ({ from: new THREE.Vector3(), speed: new THREE.Vector3(), spin: new THREE.Vector3(), bornAt: -Infinity }));
  private port: Port | null = null;
  private next = 0;

  constructor() {
    const geometry = new THREE.CylinderGeometry(1, 1, 1, 12);
    const material = new THREE.MeshStandardMaterial({ metalness: 0.8, roughness: 0.3, envMapIntensity: 1.3 });
    this.meshes = this.flights.map(() => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.visible = false;
      return mesh;
    });
  }

  use(port: Port | null): void {
    this.port = port;
    this.clear();
    if (port) this.meshes[0]!.material.color.set(port.color);
  }

  clear(): void {
    for (const flight of this.flights) flight.bornAt = -Infinity;
    for (const mesh of this.meshes) mesh.visible = false;
  }

  /** gun ต้องอัปเดตตำแหน่งในฉากแล้ว ปลอกออกทางขวาของคนถือเสมอ */
  eject(gun: THREE.Object3D, now: number): void {
    if (!this.port) return;
    const { at, length, radius } = this.port;
    const flight = this.flights[this.next]!;
    const mesh = this.meshes[this.next]!;
    this.next = (this.next + 1) % COUNT;
    const spread = () => (Math.random() - 0.5) * 0.5;
    flight.bornAt = now;
    gun.localToWorld(flight.from.set(...at));
    flight.speed.set(1.1 + spread(), 2.1 + spread(), 0.35 + spread());
    flight.spin.set(8 + spread() * 10, spread() * 12, 14 + spread() * 12);
    mesh.scale.set(radius, length, radius).multiplyScalar(gun.scale.x);
  }

  /** คืน true ถ้ายังมีปลอกลอยอยู่ */
  update(now: number): boolean {
    let flying = false;
    this.flights.forEach(({ from, speed, spin, bornAt }, i) => {
      const mesh = this.meshes[i]!;
      const t = (now - bornAt) / 1000;
      mesh.visible = t * 1000 < LIFE_MS;
      if (!mesh.visible) return;
      flying = true;
      mesh.position.copy(from).addScaledVector(speed, t);
      mesh.position.y -= 4.5 * t * t;
      mesh.rotation.set(spin.x * t, spin.y * t, 1.2 + spin.z * t);
    });
    return flying;
  }
}
