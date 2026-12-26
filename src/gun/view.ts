import * as THREE from 'three';
import { CONFIG } from '../config';
import { GUNS, type GunId } from '../core/guns';
import { quality } from '../quality';
import type { EffectId, Skin } from '../core/looks';
import { EFFECT_LOOKS } from '../fx/effects';
import { buildSet } from '../three/set';
import { createStudio, type Shot } from '../three/studio';
import { Measure } from '../ui/measure';
import { Casings } from './casings';
import { buildLaser } from './laser';
import { colorOf } from './flash';
import type { GunModel, ReloadCue } from './model';
import { cueTimes, repeat, sample } from './motion';
import { buildPistol } from './pistol';
import { buildRifle } from './rifle';
import { buildShotgun } from './shotgun';
import { SKIN_COLORS } from './skins';
import { buildSmg } from './smg';
import { Smoke } from './smoke';
import { buildSniper } from './sniper';

/** showcase: โชว์ด้านข้าง ลากหมุนได้  locker: เหมือนกันแต่หลบให้แผ่นเลือกและยิงให้ดูได้  hand: ถือในมือตอนเล่น  splash: หน้าเปิดเกม หลบให้โลโก้ */
export type GunPose = 'showcase' | 'locker' | 'hand' | 'splash';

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
/** หยิบปืนกระบอกใหม่ขึ้นมาจากใต้จอ */
const RAISE_MS = 340;
/** ช่วงที่ซองเก่าพ้นจอแล้วกลับมาเป็นซองใหม่ (สัดส่วนของเวลารีโหลด) */
const SWAP_AT = 0.31;

function load(id: GunId): Loaded {
  const model = BUILDERS[id]();
  model.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const hidden = new Set<THREE.Object3D>([model.left.group, model.right.group, model.flash.group]);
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
  /** ให้คลิปที่กำลังอัดวาดซ้ำ */
  readonly shot: Shot;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly fitShadow: () => void;
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.05, 50);
  /** ห่อปืนไว้ หมุนรอบจุดกลางได้ตอนโชว์ */
  private readonly rig = new THREE.Group();
  private readonly casings = new Casings();
  private readonly smoke = new Smoke();
  /** แสงไฟแลบส่องตัวปืนและมือ อยู่ในฉากตลอดแล้วปรับความสว่าง เพราะเปิดปิดไฟทำให้ทุกวัสดุคอมไพล์ใหม่ เกมจะค้างตอนยิงนัดแรก */
  private readonly glare = new THREE.PointLight('#ffb066', 0, 9, 1.6);
  private readonly loaded = new Map<GunId, Loaded>();
  private gun!: Loaded;
  private readonly set = buildSet();
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly measure: Measure;

  private pose: GunPose = 'showcase';
  private raf = 0;
  private lastStamp = 0;
  private aiming = false;
  private aim = 0;
  private firedAt = -Infinity;
  private raisedAt = -Infinity;
  /** ปืนสะบัดไม่เหมือนกันทุกนัด */
  private sway = 0;
  private yaw = 0;
  private dragX: number | null = null;
  private charge = 0;
  private shownCharge = '';
  private reloading: { at: number; ms: number; laps: number; empty: boolean } | null = null;
  private casingDue = Infinity;
  /** ยิงแล้ว ยังไม่ได้ปล่อยควันของนัดนี้ */
  private smoking = false;
  private size = '';

  /** คืน null ถ้าเครื่องไม่มี WebGL เกมยังเล่นได้โดยไม่มีภาพปืน */
  static create(gun: GunId, skin: Skin, effect: EffectId): GunView | null {
    try {
      return new GunView(gun, skin, effect);
    } catch (error) {
      console.warn('แสดงปืนไม่ได้', error);
      return null;
    }
  }

  private constructor(gun: GunId, private skin: Skin, private effect: EffectId) {
    const studio = createStudio(() => this.restored(), { shadows: true });
    this.renderer = studio.renderer;
    this.scene = studio.scene;
    this.fitShadow = studio.fitShadow;
    this.canvas = this.renderer.domElement;
    this.measure = new Measure(this.canvas, () => this.wake());

    this.scene.add(this.rig, this.set.room, this.set.podium, ...this.casings.meshes, ...this.smoke.sprites, this.glare);
    this.scene.fog = new THREE.Fog('#cfd5da', 1, 100);
    this.shot = { scene: this.scene, camera: this.camera, props: [this.rig, ...this.casings.meshes, ...this.smoke.sprites] };
    this.setGun(gun);

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.pose !== 'showcase' && this.pose !== 'locker') return;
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
    this.firedAt = this.raisedAt = -Infinity;
    this.canvas.className = `gun gun-${pose}`;
    this.reloading = null;
    this.charge = GUNS[this.gun.id].magazine;
    this.smoking = false;
    this.casingDue = Infinity;
    this.casings.clear();
    this.smoke.clear();
    this.set.room.visible = this.set.podium.visible = pose !== 'hand';
    this.dress();
    parent.append(this.canvas);
    this.measure.read();
    // เตรียมวัสดุของไฟแลบและปลอกกระสุนไว้ก่อน นัดแรกจะได้ไม่สะดุด
    if (pose === 'hand') this.warmUp();
    this.wake();
    // หน้าใหม่อาจยังไม่ได้ใส่ลงเว็บตอนนี้ ขนาดจะเป็นศูนย์และภาพจะค้างที่ท่าเดิม
    requestAnimationFrame(() => {
      if (!this.canvas.isConnected) return;
      this.measure.read();
      this.wake();
    });
  }

  /** วาดไฟ ควัน และปลอกหนึ่งครั้งในที่ที่มองไม่เห็น การ์ดจอจะได้มีทั้งวัสดุและภาพพร้อมก่อนนัดแรก */
  private warmUp(): void {
    this.renderer.compile(this.scene, this.camera);
    this.arrange(performance.now());
    const { flash } = this.gun.model;
    const parts = [...this.smoke.sprites, ...this.casings.meshes];
    flash.warm(true);
    // ต้องอยู่หน้ากล้องจริง ชิ้นที่อยู่นอกภาพจะถูกข้าม
    for (const part of parts) {
      part.visible = true;
      part.position.set(0, 0, -2);
    }
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(16, 16, false);
    this.renderer.render(this.scene, this.camera);
    this.renderer.clear();
    this.size = '';
    flash.warm(false);
    for (const part of parts) part.visible = false;
  }

  /** การ์ดจอเพิ่งกลับมา */
  private restored(): void {
    this.size = '';
    if (this.pose === 'hand' && this.canvas.isConnected) this.warmUp();
    this.wake();
  }

  unmount(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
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
    this.reloading = null;
    this.firedAt = -Infinity;
    this.casingDue = Infinity;
    this.raisedAt = performance.now();
    this.gun.model.setSkin(SKIN_COLORS[this.skin]);
    this.setEffect(this.effect);
    this.casings.use(this.gun.model.port);
    this.dress();
    this.wake();
  }

  /** สร้างปืนทุกกระบอกและให้การ์ดจอเตรียมไว้ก่อน เปลี่ยนปืนกลางเกมจะได้ไม่สะดุด ต้องอยู่ในมือแล้ว */
  async prepare(ids: readonly GunId[]): Promise<void> {
    const { id } = this.gun;
    for (const other of ids) {
      if (other === id) continue;
      this.setGun(other);
      this.warmUp();
      await new Promise((done) => setTimeout(done));
    }
    this.setGun(id);
  }

  setSkin(skin: Skin): void {
    this.skin = skin;
    this.gun.model.setSkin(SKIN_COLORS[skin]);
    this.wake();
  }

  setEffect(effect: EffectId): void {
    this.effect = effect;
    const { light, smoke } = EFFECT_LOOKS[effect];
    this.gun.model.flash.dress(effect);
    this.glare.color.set(colorOf(light));
    for (const { material } of this.smoke.sprites) material.color.set(colorOf(smoke));
    this.wake();
  }

  /** พานท้ายอยู่หลังกล้องตอนถือ ส่วนมือไม่ต้องมีตอนโชว์ */
  private dress(): void {
    const { stock, flash, left, right } = this.gun.model;
    const held = this.pose === 'hand';
    stock.visible = !held;
    left.group.visible = right.group.visible = held;
    flash.burn(1);
    this.glare.intensity = 0;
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
    this.gun.model.flash.ignite();
    this.sway = Math.random() * 2 - 1;
    this.smoking = this.gun.model.port !== null;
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
    return { x: ((p.x + 1) / 2) * this.measure.width, y: ((1 - p.y) / 2) * this.measure.height };
  }

  private wake(): void {
    if (this.raf === 0 && this.canvas.isConnected) this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (stamp: number): void => {
    this.raf = 0;
    if (!this.canvas.isConnected) return;
    const idle = this.pose !== 'hand' && stamp - this.firedAt > 1000 && this.dragX === null && Math.abs(this.yaw) < 0.01;
    if (stamp - this.lastStamp < (idle ? CONFIG.pacing.showcaseFrameMs : CONFIG.pacing.minFrameMs)) {
      this.raf = requestAnimationFrame(this.frame);
      return;
    }
    this.lastStamp = stamp;
    const now = performance.now();
    this.resize();
    const moving = this.arrange(now);
    this.renderer.render(this.scene, this.camera);
    if (moving) this.raf = requestAnimationFrame(this.frame);
  };

  private resize(): void {
    const { width: w, height: h } = this.measure;
    const { ratio } = quality;
    const size = `${w}x${h}@${ratio}`;
    if (size === this.size || w === 0 || h === 0) return;
    this.size = size;
    this.fitShadow();
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** จอตั้ง: ชื่อปืน ปุ่ม และแผ่นเลือกอยู่ข้างล่าง เลื่อนภาพขึ้นให้ปืนกับแท่นพ้น */
  private lift(): void {
    const { width: w, height: h } = this.measure;
    // ชื่อปืนกับปุ่มสูงคงที่จากขอบล่าง จอยิ่งเตี้ยยิ่งต้องเลื่อนมาก
    const raise = this.pose === 'showcase' ? Math.max(0, 470 - h / 2) : this.pose === 'locker' ? h * 0.2 : 0;
    const up = w <= h * 1.2 ? Math.round(raise) : 0;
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
    const locker = this.pose === 'locker';
    if (locker) {
      const sinceShot = now - this.firedAt;
      const push = still ? 0 : GUNS[this.gun.id].kick * Math.max(0, 1 - sinceShot / 260) ** 2 * Math.min(1, sinceShot / 25);
      rig.position.x -= 0.16 * push;
      rig.rotation.z += 0.035 * push;
      this.act(sinceShot, null);
      rig.updateWorldMatrix(true, true);
      this.blast(now, 1, 0.4);
      this.smoke.update(now);
    }
    // ถอยกล้องให้เห็นทั้งกระบอกไม่ว่าจอจะกว้างหรือแคบ แล้วเลื่อนให้พ้นตัวหนังสือ
    const { aspect, fov } = this.camera;
    const half = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const wide = aspect > 1.2;
    const share = wide ? (splash ? 0.56 : locker ? 0.45 : 0.7) : locker ? 0.8 : 0.96;
    const distance = Math.max(2.15 / half, (splash ? 4 : 3.65) / (half * aspect * share));
    // หน้าแต่งปืนชิดซ้าย หน้าอื่นชิดขวา
    const side = locker ? 0.93 : -1;
    const height = wide ? (splash ? 0.12 : locker ? 0.1 : -0.4) : splash ? -1.6 : -0.9;
    this.camera.position.set(wide || locker ? side * (1 - share) * half * aspect * distance : 0, height, distance);
    this.camera.rotation.set(-0.045, 0, 0);
    Object.assign(this.scene.fog!, { near: distance + 1, far: distance + 15 });
  }

  /** ถือในมือ: เล็ง ถีบ รีโหลด และคัดปลอก */
  private hold(now: number): boolean {
    const { model, id, cycleMs } = this.gun;
    const { root, hip, aimed } = model;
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
    const raise = this.reducedMotion.matches ? 1 : Math.min(1, (now - this.raisedAt) / RAISE_MS);
    if (raise < 1) {
      root.position.y -= 1.1 * (1 - raise) ** 2;
      root.rotateZ(-0.5 * (1 - raise) ** 2);
    }

    const { kick } = GUNS[id];
    const t = sinceShot / (CONFIG.fx.recoilMs * Math.max(1, kick) ** 0.8);
    if (t < 1 && !this.reducedMotion.matches) {
      // ถีบแรงทันที แล้วกลับเลยจุดเดิมไปนิดก่อนนิ่ง
      const back = (t - 0.12) / 0.88;
      const push = kick * (t < 0.12 ? t / 0.12 : (1 - back) ** 2 * Math.cos(back * 3.6));
      root.position.z += 0.15 * push;
      root.position.y += 0.02 * push;
      root.position.x += 0.012 * push * this.sway;
      root.rotateZ(mix(0.085, 0.045) * push);
      root.rotateY(0.02 * push * this.sway);
      root.rotateX(0.035 * push * this.sway);
    }
    // ตอนเล็งไฟเล็กลงและควันบางลง ไม่บังเป้า
    const heat = this.blast(now, mix(1, 0.55), mix(0.5, 0.22));

    if (now >= this.casingDue) {
      this.casingDue = Infinity;
      root.updateWorldMatrix(true, false);
      this.casings.eject(root, now);
    }
    const flying = this.casings.update(now);
    const drifting = this.smoke.update(now);
    return t < 1 || raise < 1 || heat > 0 || flying || drifting || sinceShot < cycleMs || this.reloading !== null || this.aim !== goal;
  }

  /** ไฟและควันปากกระบอก คืนความสว่าง */
  private blast(now: number, small: number, thick: number): number {
    const { model, id } = this.gun;
    const { flash, muzzle, root } = model;
    const heat = flash.burn((now - this.firedAt) / EFFECT_LOOKS[this.effect].flashMs, small);
    this.glare.intensity = heat * (0.5 + flash.size) * 26;
    if (heat > 0 || this.smoking) muzzle.getWorldPosition(this.glare.position);
    if (this.smoking) {
      this.smoking = false;
      const forward = new THREE.Vector3(1, 0, 0).transformDirection(root.matrixWorld);
      const puffs = GUNS[id].auto ? 1 : Math.ceil(3 * quality.detail);
      for (let i = 0; i < puffs; i++) this.smoke.puff(this.glare.position, forward, (0.35 + flash.size * 0.6) * small * (0.8 + Math.random() * 0.5), thick, now + i * 25);
    }
    return heat;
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
