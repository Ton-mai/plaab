import * as THREE from 'three';
import { CONFIG } from '../config';
import type { Skin } from '../settings';
import { buildSet } from '../three/set';
import { createStudio } from '../three/studio';
import { buildGun, type GunModel } from './model';
import { SKIN_COLORS } from './skins';

/** showcase: โชว์ด้านข้าง ลากหมุนได้  hand: ถือในมือตอนเล่น  splash: หน้าเปิดเกม หลบให้โลโก้ */
export type GunPose = 'showcase' | 'hand' | 'splash';

interface Placement {
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: number;
}

const place = (x: number, y: number, z: number, pitch: number, yaw: number, roll: number, scale: number): Placement => ({
  position: new THREE.Vector3(x, y, z),
  rotation: new THREE.Euler(roll, yaw, pitch, 'YZX'),
  scale,
});

// ในมือ: ปืนอยู่ขวาล่าง ปากกระบอกชี้เข้าหากลางจอ
const HIP = place(0.92, -0.74, -2.3, 0.16, 1.9, 0.02, 0.7);
const AIMED = place(0.06, -0.86, -2.3, 0.13, 1.59, 0, 0.62);

/**
 * มีปืนและ WebGL context เดียวทั้งแอป ย้าย canvas ไปตามหน้าจอ
 * ในเกมวาดเฉพาะตอนที่มีอะไรขยับ เพื่อเหลือ GPU ให้การตรวจจับ
 */
export class GunView {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
  private readonly gun: GunModel;
  private readonly set = buildSet();
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly resizer = new ResizeObserver(() => this.wake());

  private pose: GunPose = 'showcase';
  private raf = 0;
  private aiming = false;
  private aim = 0;
  private firedAt = -Infinity;
  private yaw = 0;
  private dragX: number | null = null;
  private charge = -1;
  private size = '';

  /** คืน null ถ้าเครื่องไม่มี WebGL เกมยังเล่นได้โดยไม่มีภาพปืน */
  static create(): GunView | null {
    try {
      return new GunView();
    } catch (error) {
      console.warn('แสดงปืนไม่ได้', error);
      return null;
    }
  }

  private constructor() {
    const studio = createStudio({ shadows: true });
    this.renderer = studio.renderer;
    this.scene = studio.scene;
    this.canvas = this.renderer.domElement;

    this.gun = buildGun();
    this.gun.setSkin(SKIN_COLORS.white);
    this.scene.add(this.gun.root, this.set.room, this.set.podium);
    this.scene.fog = new THREE.Fog('#cfd5da', 1, 100);
    this.setCharge(CONFIG.weapon.magazine);

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.pose !== 'showcase') return;
      this.dragX = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (this.dragX === null) return;
      this.yaw += (e.clientX - this.dragX) * 0.011;
      this.dragX = e.clientX;
    });
    const release = () => (this.dragX = null);
    this.canvas.addEventListener('pointerup', release);
    this.canvas.addEventListener('pointercancel', release);
  }

  mount(parent: Element, pose: GunPose): void {
    this.unmount();
    this.pose = pose;
    this.yaw = 0;
    this.aiming = false;
    this.aim = 0;
    this.firedAt = -Infinity;
    this.canvas.className = `gun gun-${pose}`;
    const onShow = pose !== 'hand';
    this.gun.stock.visible = this.set.room.visible = this.set.podium.visible = onShow;
    this.gun.flash.visible = false;
    parent.append(this.canvas);
    this.resizer.observe(this.canvas);
    this.wake();
  }

  unmount(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.resizer.disconnect();
    this.canvas.remove();
  }

  setSkin(skin: Skin): void {
    this.gun.setSkin(SKIN_COLORS[skin]);
    this.wake();
  }

  setCharge(lit: number): void {
    if (lit === this.charge) return;
    this.charge = lit;
    this.gun.setCharge(lit);
    this.wake();
  }

  setAiming(on: boolean): void {
    this.aiming = on;
    this.wake();
  }

  fire(): void {
    this.firedAt = performance.now();
    this.wake();
  }

  /** ถ่ายภาพนิ่งพื้นใสของโมเดลอื่นด้วยไฟชุดเดียวกัน คืนเป็น data URL */
  photo(subject: THREE.Object3D, eye: [number, number, number], look: [number, number, number]): string {
    const camera = new THREE.PerspectiveCamera(28, 1.5, 0.1, 50);
    camera.position.set(...eye);
    camera.lookAt(...look);
    return this.still(subject, camera, 720, 480, 'image/png');
  }

  /** ห้องโชว์เปล่า ๆ ใช้เป็นพื้นหลังหน้าอื่น */
  backdrop(): string {
    const camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 60);
    camera.position.set(0, 0.6, 7);
    Object.assign(this.scene.fog!, { near: 8, far: 22 });
    return this.still(this.set.room, camera, 1280, 720, 'image/jpeg');
  }

  private still(subject: THREE.Object3D, camera: THREE.Camera, width: number, height: number, type: string): string {
    const shown = this.scene.children.map((child) => [child, child.visible] as const);
    for (const [child] of shown) if (!(child instanceof THREE.Light)) child.visible = false;
    subject.visible = true;
    const parent = subject.parent;
    this.scene.add(subject);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    const { toneMappingExposure } = this.renderer;
    // โมเดลขาวบนการ์ดขาว ลดแสงให้เห็นรอยต่อ
    if (!parent) this.renderer.toneMappingExposure = 0.8;
    this.renderer.render(this.scene, camera);
    this.renderer.toneMappingExposure = toneMappingExposure;
    const url = this.canvas.toDataURL(type, 0.85);
    if (!parent) this.scene.remove(subject);
    for (const [child, visible] of shown) child.visible = visible;
    this.size = '';
    this.wake();
    return url;
  }

  /** ตำแหน่งปากกระบอกบนหน้าจอ */
  muzzle(): { x: number; y: number } {
    this.arrange(performance.now());
    this.scene.updateMatrixWorld();
    const p = this.gun.muzzle.getWorldPosition(new THREE.Vector3()).project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  private wake(): void {
    if (this.raf === 0 && this.canvas.isConnected) this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (): void => {
    this.raf = 0;
    if (!this.canvas.isConnected) return;
    const now = performance.now();
    this.resize();
    const moving = this.arrange(now);
    this.renderer.render(this.scene, this.camera);
    if (moving) this.raf = requestAnimationFrame(this.frame);
  };

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const size = `${w}x${h}@${ratio}`;
    if (size === this.size || w === 0 || h === 0) return;
    this.size = size;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** จัดท่าตามเวลา คืน true ถ้ายังต้องวาดต่อ */
  private arrange(now: number): boolean {
    const { root, flash } = this.gun;
    if (this.pose !== 'hand') {
      const still = this.reducedMotion.matches;
      const splash = this.pose === 'splash';
      if (this.dragX === null) this.yaw *= 0.94;
      const sway = still ? 0 : Math.sin(now / 1900) * 0.12;
      root.rotation.set(0.1, (splash ? -0.5 : -0.3) + sway + this.yaw, 0.06, 'YXZ');
      root.position.set(0.1, still ? 0 : Math.sin(now / 1300) * 0.035, 0);
      root.scale.setScalar(1);
      this.set.podium.rotation.y = root.rotation.y;
      // ถอยกล้องให้เห็นทั้งกระบอกไม่ว่าจอจะกว้างหรือแคบ แล้วเลื่อนให้พ้นตัวหนังสือ
      const { aspect, fov } = this.camera;
      const half = Math.tan(THREE.MathUtils.degToRad(fov / 2));
      const wide = aspect > 1.2;
      const share = wide ? (splash ? 0.56 : 0.7) : 0.96;
      const distance = Math.max(2.15 / half, (splash ? 4 : 3.65) / (half * aspect * share));
      this.camera.position.set(wide ? -(1 - share) * half * aspect * distance : 0, wide ? 0.12 : splash ? -1.6 : -0.3, distance);
      this.camera.rotation.set(-0.045, 0, 0);
      Object.assign(this.scene.fog!, { near: distance + 1, far: distance + 15 });
      return true;
    }

    this.camera.rotation.set(0, 0, 0);
    Object.assign(this.scene.fog!, { near: 50, far: 100 });
    this.camera.position.set(0, 0, 0);
    const goal = this.aiming ? 1 : 0;
    this.aim = Math.abs(goal - this.aim) < 0.01 ? goal : this.aim + (goal - this.aim) * 0.24;
    root.position.lerpVectors(HIP.position, AIMED.position, this.aim);
    // ยึดปืนกับขอบขวาเมื่อสัดส่วนจอต่างกัน
    root.position.x += (this.camera.aspect - 2.16) * 0.55 * (1 - this.aim);
    root.quaternion.slerpQuaternions(
      new THREE.Quaternion().setFromEuler(HIP.rotation),
      new THREE.Quaternion().setFromEuler(AIMED.rotation),
      this.aim,
    );
    root.scale.setScalar(THREE.MathUtils.lerp(HIP.scale, AIMED.scale, this.aim));

    const t = (now - this.firedAt) / CONFIG.fx.recoilMs;
    flash.visible = now - this.firedAt < CONFIG.fx.beamMs;
    if (t < 1 && !this.reducedMotion.matches) {
      const kick = t < 0.2 ? t / 0.2 : (1 - (t - 0.2) / 0.8) ** 2;
      root.position.z += 0.26 * kick;
      root.position.y += 0.05 * kick;
      root.rotateZ(0.13 * kick);
    }
    return t < 1 || flash.visible || this.aim !== goal;
  }
}
