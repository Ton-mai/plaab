import * as THREE from 'three';
import { CONFIG } from '../config';
import { GUNS, type GunId } from '../core/guns';
import type { Skin } from '../settings';
import { buildSet } from '../three/set';
import { createStudio } from '../three/studio';
import { Casings } from './casings';
import { buildLaser } from './laser';
import type { GunModel, ReloadCue } from './model';
import { cueTimes, repeat, sample } from './motion';
import { buildPistol } from './pistol';
import { buildRifle } from './rifle';
import { buildShotgun } from './shotgun';
import { SKIN_COLORS } from './skins';
import { buildSmg } from './smg';
import { buildSniper } from './sniper';

/** showcase: โชว์ด้านข้าง ลากหมุนได้  hand: ถือในมือตอนเล่น  splash: หน้าเปิดเกม หลบให้โลโก้ */
export type GunPose = 'showcase' | 'hand' | 'splash';

const BUILDERS: Readonly<Record<GunId, () => GunModel>> = {
  pistol: buildPistol, smg: buildSmg, rifle: buildRifle, shotgun: buildShotgun, sniper: buildSniper, laser: buildLaser,
};

/** โมเดลกับค่าที่คำนวณไว้ครั้งเดียวตอนสร้าง */
interface Loaded {
  id: GunId;
  model: GunModel;
  /** จุดกลางและขนาดตอนโชว์ ให้ทุกกระบอกเต็มแท่นพอดี */
  centre: THREE.Vector3;
  scale: number;
  /** หลังยิงกี่ ms ปลอกจึงกระเด็น และลูกเลื่อนหยุดขยับเมื่อไร */
  ejectMs: number;
  cycleMs: number;
}

const REST = [0, 0, 0, 0, 0, 0];
/** ช่วงที่ซองเก่าพ้นจอแล้วกลับมาเป็นซองใหม่ (สัดส่วนของเวลารีโหลด) */
const SWAP_AT = 0.31;

function load(id: GunId): Loaded {
  const model = BUILDERS[id]();
  model.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const hidden = new Set<THREE.Object3D>([model.left.group, model.right.group, model.flash]);
  for (const part of model.root.children) if (!hidden.has(part) && !(part instanceof THREE.Sprite)) box.expandByObject(part);
  const size = box.getSize(new THREE.Vector3());
  let [ejectMs, cycleMs] = [Infinity, 0];
  for (let ms = 0; ms < 2000; ms += 5) {
    const back = model.cycle(ms);
    if (back > 0) cycleMs = ms + 5;
    if (back > 0.9 && ms < ejectMs) ejectMs = ms;
  }
  return { id, model, centre: box.getCenter(new THREE.Vector3()), scale: Math.min(5.4 / size.x, 2.3 / size.y, 1.3), ejectMs, cycleMs };
}

/**
 * มีปืนและ WebGL context เดียวทั้งแอป ย้าย canvas ไปตามหน้าจอ
 * ในเกมวาดเฉพาะตอนที่มีอะไรขยับ เพื่อเหลือ GPU ให้การตรวจจับ
 */
export class GunView {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
  /** ห่อปืนไว้ หมุนรอบจุดกลางได้ตอนโชว์ */
  private readonly rig = new THREE.Group();
  private readonly casings = new Casings();
  private readonly loaded = new Map<GunId, Loaded>();
  private gun!: Loaded;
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
  private charge = 0;
  private shownCharge = '';
  private reloading: { at: number; ms: number; laps: number; empty: boolean } | null = null;
  private casingDue = Infinity;
  private size = '';

  /** คืน null ถ้าเครื่องไม่มี WebGL เกมยังเล่นได้โดยไม่มีภาพปืน */
  static create(gun: GunId, skin: Skin): GunView | null {
    try {
      return new GunView(gun, skin);
    } catch (error) {
      console.warn('แสดงปืนไม่ได้', error);
      return null;
    }
  }

  private constructor(gun: GunId, private skin: Skin) {
    const studio = createStudio({ shadows: true });
    this.renderer = studio.renderer;
    this.scene = studio.scene;
    this.canvas = this.renderer.domElement;

    this.scene.add(this.rig, this.set.room, this.set.podium, ...this.casings.meshes);
    this.scene.fog = new THREE.Fog('#cfd5da', 1, 100);
    this.setGun(gun);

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
    this.reloading = null;
    this.charge = GUNS[this.gun.id].magazine;
    this.casingDue = Infinity;
    this.casings.clear();
    this.set.room.visible = this.set.podium.visible = pose !== 'hand';
    this.dress();
    parent.append(this.canvas);
    // เตรียมวัสดุของไฟแลบและปลอกกระสุนไว้ก่อน นัดแรกจะได้ไม่สะดุด
    if (pose === 'hand') this.renderer.compile(this.scene, this.camera);
    this.resizer.observe(this.canvas);
    this.wake();
  }

  unmount(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.resizer.disconnect();
    this.canvas.remove();
  }

  /** สร้างโมเดลครั้งแรกที่เลือก ใช้เวลาราวครึ่งวินาทีบนเครื่องช้า */
  setGun(id: GunId): void {
    if (this.gun?.id === id) return;
    if (!this.loaded.has(id)) this.loaded.set(id, load(id));
    this.gun = this.loaded.get(id)!;
    this.rig.clear();
    this.rig.add(this.gun.model.root);
    this.charge = GUNS[id].magazine;
    this.shownCharge = '';
    this.gun.model.setSkin(SKIN_COLORS[this.skin]);
    this.casings.use(this.gun.model.port);
    this.dress();
    this.wake();
  }

  setSkin(skin: Skin): void {
    this.skin = skin;
    this.gun.model.setSkin(SKIN_COLORS[skin]);
    this.wake();
  }

  /** พานท้ายอยู่หลังกล้องตอนถือ ส่วนมือไม่ต้องมีตอนโชว์ */
  private dress(): void {
    const { stock, flash, left, right } = this.gun.model;
    const held = this.pose === 'hand';
    stock.visible = !held;
    left.group.visible = right.group.visible = held;
    flash.visible = false;
    this.act(0, null);
  }

  /** กระสุนที่เหลือจริง ระหว่างรีโหลดซองใหม่จะโผล่มาเต็มเอง */
  setCharge(ammo: number): void {
    if (ammo === this.charge) return;
    this.charge = ammo;
    this.wake();
  }

  setAiming(on: boolean): void {
    this.aiming = on;
    this.wake();
  }

  fire(): void {
    this.firedAt = performance.now();
    this.casingDue = this.gun.model.port ? this.firedAt + this.gun.ejectMs : Infinity;
    const { flash } = this.gun.model;
    flash.rotation.x = Math.random() * Math.PI;
    flash.scale.setScalar(0.85 + Math.random() * 0.35);
    this.wake();
  }

  /** เล่นท่ารีโหลด คืนเวลา (ms) ของเสียงแต่ละจังหวะ missing คือจำนวนนัดที่ขาด */
  reload(ms: number, missing: number): [delayMs: number, cue: ReloadCue][] {
    const laps = Math.max(2, missing);
    this.reloading = { at: performance.now(), ms, laps, empty: this.charge === 0 };
    this.wake();
    return cueTimes(this.gun.model.reload, laps, ms);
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
    const p = this.gun.model.muzzle.getWorldPosition(new THREE.Vector3()).project(this.camera);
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

  /** จอตั้งหน้าเลือกปืน: ชื่อปืนกับปุ่มสูงคงที่จากขอบล่าง จอยิ่งเตี้ยยิ่งต้องเลื่อนภาพขึ้นให้ปืนกับแท่นพ้นตัวหนังสือ */
  private lift(): void {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const up = this.pose === 'showcase' && w <= h * 1.2 ? Math.round(Math.max(0, 470 - h / 2)) : 0;
    if (h === 0 || up === (this.camera.view?.offsetY ?? 0)) return;
    this.camera.setViewOffset(w, h, 0, up, w, h);
  }

  /** จัดท่าตามเวลา คืน true ถ้ายังต้องวาดต่อ */
  private arrange(now: number): boolean {
    this.lift();
    if (this.pose === 'hand') return this.hold(now);
    this.display(now);
    return true;
  }

  /** โชว์บนแท่น */
  private display(now: number): void {
    const { rig } = this;
    const { model, centre, scale } = this.gun;
    const still = this.reducedMotion.matches;
    const splash = this.pose === 'splash';
    if (this.dragX === null) this.yaw *= 0.94;
    const sway = still ? 0 : Math.sin(now / 1900) * 0.12;
    rig.rotation.set(0.1, (splash ? -0.5 : -0.3) + sway + this.yaw, 0.06, 'YXZ');
    rig.position.set(0.1, -0.2 + (still ? 0 : Math.sin(now / 1300) * 0.035), 0);
    rig.scale.setScalar(scale);
    model.root.position.copy(centre).negate();
    model.root.rotation.set(0, 0, 0);
    model.root.scale.setScalar(1);
    this.set.podium.rotation.y = rig.rotation.y;
    // ถอยกล้องให้เห็นทั้งกระบอกไม่ว่าจอจะกว้างหรือแคบ แล้วเลื่อนให้พ้นตัวหนังสือ
    const { aspect, fov } = this.camera;
    const half = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const wide = aspect > 1.2;
    const share = wide ? (splash ? 0.56 : 0.7) : 0.96;
    const distance = Math.max(2.15 / half, (splash ? 4 : 3.65) / (half * aspect * share));
    this.camera.position.set(wide ? -(1 - share) * half * aspect * distance : 0, wide ? (splash ? 0.12 : -0.4) : splash ? -1.6 : -0.9, distance);
    this.camera.rotation.set(-0.045, 0, 0);
    Object.assign(this.scene.fog!, { near: distance + 1, far: distance + 15 });
  }

  /** ถือในมือ: เล็ง ถีบ รีโหลด และคัดปลอก */
  private hold(now: number): boolean {
    const { model, id, cycleMs } = this.gun;
    const { root, flash, hip, aimed } = model;
    this.camera.rotation.set(0, 0, 0);
    this.camera.position.set(0, 0, 0);
    Object.assign(this.scene.fog!, { near: 50, far: 100 });
    this.rig.position.set(0, 0, 0);
    this.rig.rotation.set(0, 0, 0);
    this.rig.scale.setScalar(1);

    if (this.reloading && now - this.reloading.at >= this.reloading.ms) {
      this.reloading = null;
      this.charge = GUNS[id].magazine;
    }
    const sinceShot = now - this.firedAt;
    const tilt = this.act(sinceShot, this.reloading && (now - this.reloading.at) / this.reloading.ms);

    // ลดปืนลงจากระดับสายตาตอนรีโหลด
    const goal = this.aiming && !this.reloading ? 1 : 0;
    this.aim = Math.abs(goal - this.aim) < 0.01 ? goal : this.aim + (goal - this.aim) * 0.24;
    const mix = (from: number, to: number) => THREE.MathUtils.lerp(from, to, this.aim);
    // ยึดปืนกับขอบขวาเมื่อสัดส่วนจอต่างกัน
    const edge = (this.camera.aspect - 2.16) * 0.55;
    root.position.set(mix(hip.at[0] + tilt[0]! + edge, aimed.at[0]), mix(hip.at[1] + tilt[1]!, aimed.at[1]), mix(hip.at[2] + tilt[2]!, aimed.at[2]));
    root.quaternion.slerpQuaternions(
      new THREE.Quaternion().setFromEuler(new THREE.Euler(hip.roll + tilt[5]!, hip.yaw + tilt[4]!, hip.pitch + tilt[3]!, 'YZX')),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(aimed.roll, aimed.yaw, aimed.pitch, 'YZX')),
      this.aim,
    );
    root.scale.setScalar(mix(hip.scale, aimed.scale));

    const { kick } = GUNS[id];
    const t = sinceShot / (CONFIG.fx.recoilMs * Math.max(1, kick) ** 0.8);
    flash.visible = sinceShot < CONFIG.fx.flashMs;
    if (t < 1 && !this.reducedMotion.matches) {
      const push = kick * (t < 0.16 ? t / 0.16 : (1 - (t - 0.16) / 0.84) ** 2);
      root.position.z += 0.12 * push;
      root.position.y += 0.02 * push;
      root.rotateZ(mix(0.075, 0.045) * push);
    }

    if (now >= this.casingDue) {
      this.casingDue = Infinity;
      root.updateWorldMatrix(true, false);
      this.casings.eject(root, now);
    }
    const flying = this.casings.update(now);
    return t < 1 || flash.visible || flying || sinceShot < cycleMs || this.reloading !== null || this.aim !== goal;
  }

  /** ขยับชิ้นส่วนตามเวลาหลังยิงและความคืบหน้าการรีโหลด คืนระยะเอียงของทั้งกระบอก */
  private act(sinceShot: number, progress: number | null): number[] {
    const { model, id } = this.gun;
    const { reload, travel, action, mag } = model;
    const t = progress === null ? 0 : reload.loop ? repeat(progress, reload.loop, this.reloading!.laps) : progress;

    let back = Math.max(model.cycle(sinceShot), sample(reload.action, t)[0]!);
    if (model.locksOpen) {
      const pulled = reload.action.find(([, value]) => value === 1)![0];
      if (progress === null ? this.charge === 0 : this.reloading!.empty && t < pulled) back = 1;
    }
    action.position.set(...travel).multiplyScalar(back);

    const [x, y, z, pitch, seen] = progress === null ? reload.mag[0]!.slice(1) : sample(reload.mag, t);
    mag.position.set(x!, y!, z!);
    mag.rotation.z = pitch!;
    mag.visible = seen! > 0.5;

    const tilt = progress === null ? REST : sample(reload.gun, t);
    const hand = progress === null ? [...REST] : sample(reload.hand, t);
    if (model.pumped) hand[0]! += back * travel[0];
    model.left.pose(hand, tilt[5]);

    const { magazine } = GUNS[id];
    const charge = progress !== null && progress > SWAP_AT ? magazine : this.charge;
    if (`${charge}` !== this.shownCharge) {
      this.shownCharge = `${charge}`;
      model.setCharge(charge, magazine);
    }
    return tilt;
  }
}
