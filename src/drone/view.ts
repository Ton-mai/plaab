import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Drone, Vec3 } from '../core/drones';
import { quality } from '../quality';
import { createStudio, type Shot } from '../three/studio';
import { Measure } from '../ui/measure';
import { KINDS, WAVE_KINDS } from '../core/waves';
import { buildDrone, buildWaveDrone, DRONE_COLORS, type DroneModel } from './model';

const PIECES = 34;
/** บินพร้อมกันได้มากสุดในทุกโหมด */
const SLOTS = Math.max(CONFIG.drones.count, CONFIG.waves.slots);
const SHARDS = ['#f4f5f6', '#1c1f22', '#ff5314', '#f4f5f6', '#8b9299'].map((c) => new THREE.Color(c));

interface Burst {
  bornAt: number;
  origin: THREE.Vector3;
  velocities: THREE.Vector3[];
}

/** วาดโดรนลอยทับภาพกล้อง ใช้ context เดียวตลอดแอป */
export class DroneView {
  readonly canvas: HTMLCanvasElement;
  /** ให้คลิปที่กำลังอัดวาดซ้ำ */
  readonly shot: Shot;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 40);
  /** โมเดลที่สร้างไว้แล้วของแต่ละแบบ */
  private readonly hangar = new Map<string, DroneModel[]>();
  /** แต่ละช่องใช้โมเดลไหนอยู่ */
  private readonly worn: ({ look: string; model: DroneModel } | null)[] = Array.from({ length: SLOTS }, () => null);
  private readonly props: THREE.Object3D[] = [];
  private readonly shards: THREE.InstancedMesh;
  private readonly bursts: (Burst | null)[];
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly measure: Measure;
  private size = '';

  /** คืน null ถ้าเครื่องไม่มี WebGL */
  static create(): DroneView | null {
    try {
      return new DroneView();
    } catch (error) {
      console.warn('แสดงโดรนไม่ได้', error);
      return null;
    }
  }

  private constructor() {
    const studio = createStudio(() => (this.size = ''));
    this.renderer = studio.renderer;
    this.scene = studio.scene;
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'drones';
    this.measure = new Measure(this.canvas);

    this.shards = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.035, 0.05),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      PIECES * SLOTS,
    );
    this.shards.frustumCulled = false;
    for (let i = 0; i < this.shards.count; i++) this.shards.setColorAt(i, SHARDS[i % SHARDS.length]!);
    this.shards.visible = false;
    this.bursts = this.worn.map(() => null);
    this.scene.add(this.shards);
    this.props.push(this.shards);
    this.shot = { scene: this.scene, camera: this.camera, props: this.props };
  }

  /** สร้างโมเดลของโหมดนี้ ครั้งแรกใช้เวลาครู่หนึ่ง */
  prepare(mode: 'practice' | 'waves'): void {
    const stock = (look: string, make: () => DroneModel[]) => {
      if (this.hangar.has(look)) return;
      const models = make();
      this.hangar.set(look, models);
      for (const { root } of models) {
        root.visible = false;
        this.scene.add(root);
        this.props.push(root);
      }
    };
    if (mode === 'practice') stock('practice', () => Array.from({ length: CONFIG.drones.count }, (_, i) => buildDrone(DRONE_COLORS[i % DRONE_COLORS.length]!, i + 1)));
    else for (const kind of WAVE_KINDS) {
      stock(kind, () => {
        const first = buildWaveDrone(kind);
        return [first, ...Array.from({ length: KINDS[kind].most - 1 }, () => first.copy())];
      });
    }
  }

  /** คอมไพล์ shader ตอนหน้าโหลด โดรนลำแรกและเศษชุดแรกจะได้ไม่ทำให้จอกระตุก */
  async warmUp(): Promise<void> {
    this.bursts.fill(null);
    this.worn.fill(null);
    for (const prop of this.props) prop.visible = true;
    await this.renderer.compileAsync(this.scene, this.camera).catch(() => {});
    for (const prop of this.props) prop.visible = false;
  }

  /** เศษชิ้นส่วนกระเด็นตรงที่โดรนถูกยิงตก */
  burst(slot: number, at: Vec3, now: number): void {
    if (this.reducedMotion.matches) return;
    this.bursts[slot] = {
      bornAt: now,
      origin: new THREE.Vector3(at.x, at.y, at.z),
      velocities: Array.from({ length: PIECES }, () =>
        new THREE.Vector3().randomDirection().multiplyScalar(0.9 + Math.random() * 2.1).add(new THREE.Vector3(0, 0.9, 0)),
      ),
    };
  }

  /** @param charge โดรนช่องนี้ชาร์จจะยิงไปแค่ไหน 0-1 */
  render(drones: readonly Drone[], rotation: THREE.Quaternion, focalPx: number, now: number, charge: (slot: number) => number = () => 0): void {
    this.resize();
    this.camera.quaternion.copy(rotation);
    this.camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(this.measure.height / 2 / focalPx));
    this.camera.updateProjectionMatrix();
    // คืนโมเดลให้ครบก่อน ลำใหม่จะได้หยิบตัวที่เพิ่งว่างได้
    for (const drone of drones) if (drone.state === 'waiting') this.park(drone.slot);
    for (const drone of drones) if (drone.state !== 'waiting') this.pose(this.modelFor(drone), drone, now, charge(drone.slot));
    this.moveShards(now);
    this.renderer.render(this.scene, this.camera);
  }

  private park(slot: number): void {
    const now = this.worn[slot];
    if (now) now.model.root.visible = false;
    this.worn[slot] = null;
  }

  private modelFor({ slot, spec: { look } }: Drone): DroneModel {
    const now = this.worn[slot];
    if (now?.look === look) return now.model;
    this.park(slot);
    const model = this.hangar.get(look)!.find((m) => !this.worn.some((other, i) => i !== slot && other?.model === m))!;
    this.worn[slot] = { look, model };
    return model;
  }

  private pose(model: DroneModel, drone: Drone, now: number, charge: number): void {
    const { root } = model;
    root.visible = true;
    const { x, y, z } = drone.position;
    root.position.set(x, y, z);
    // หันแก้วตาเข้าหาผู้เล่น ก้มหน้าเล็กน้อยให้เห็นหลังคา และเอียงตามทิศที่บิน
    root.rotation.set(0.2, Math.atan2(-x, -z), 0, 'YXZ');
    const falling = drone.state === 'falling';
    const t = drone.stateMs / CONFIG.drones.fallMs;
    if (falling) root.rotateZ(t * 7).rotateX(t * 3);
    else root.rotateZ(THREE.MathUtils.clamp(-drone.drift * 0.2, -0.45, 0.45));
    root.scale.setScalar(drone.spec.scale * (falling ? Math.max(0.01, 1 - t * t) : 1));

    const flash = Math.max(0, 1 - drone.sinceHitMs / 160);
    root.position.z -= falling ? 0 : flash * 0.08;
    model.spin(now * (falling ? 0.012 : 0.034));
    const weak = drone.hp <= drone.spec.hp * 0.45;
    // ใกล้ตกแล้วแก้วตากะพริบ
    const blink = weak && !this.reducedMotion.matches ? 0.65 + 0.35 * Math.sin(now / 70) : 1;
    model.setGlow(flash, falling ? 0.2 : charge > 0 ? 1 : blink, charge);
  }

  private moveShards(now: number): void {
    const life = CONFIG.fx.shardsMs;
    const matrix = new THREE.Matrix4();
    const [position, turn, scale] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
    const euler = new THREE.Euler();
    let any = false;
    this.bursts.forEach((burst, slot) => {
      const age = burst ? now - burst.bornAt : life;
      if (age >= life) this.bursts[slot] = null;
      const t = age / 1000;
      for (let i = 0; i < PIECES; i++) {
        if (burst && age < life) {
          any = true;
          // ต้านอากาศ: พุ่งแรงแล้วหน่วง จากนั้นค่อย ๆ ร่วง
          const reach = (1 - Math.exp(-3 * t)) / 3;
          position.copy(burst.origin).addScaledVector(burst.velocities[i]!, reach * 2);
          position.y -= 0.9 * t * t;
          turn.setFromEuler(euler.set(t * (5 + (i % 5)), t * (3 + (i % 7)), i));
          scale.setScalar(age / life < 0.7 ? 1 : (1 - age / life) / 0.3);
        } else scale.setScalar(0);
        this.shards.setMatrixAt(slot * PIECES + i, matrix.compose(position, turn, scale));
      }
    });
    this.shards.visible = any;
    this.shards.instanceMatrix.needsUpdate = any;
  }

  private resize(): void {
    if (this.measure.width === 0) this.measure.read();
    const { width: w, height: h } = this.measure;
    const { ratio } = quality;
    const size = `${w}x${h}@${ratio}`;
    if (size === this.size || w === 0 || h === 0) return;
    this.size = size;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
  }
}
