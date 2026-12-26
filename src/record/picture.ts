import * as THREE from 'three';
import { CONFIG } from '../config';
import { coverBox } from '../core/clip';
import type { GunView } from '../gun/view';
import type { Hud } from '../ui/hud';
import { Measure } from '../ui/measure';
import { Overlay } from '../ui/overlay';
import type { Box, Compositor } from './compositor';
import { HudPicture } from './hud-picture';

/** ย่อจอทั้งจอลงในคลิป: พิกัดบนจอ x scale + x */
export interface View {
  scale: number;
  x: number;
  y: number;
}

const ARM = new Path2D('M0-40v19');
const BRACKET = new Path2D('M-30-19V-24L-24-30H-19');
const HIT = new Path2D('M0-26v13');
const EDGE = 'rgb(21 24 27 / 0.7)';
const HOT = '#ff5314';
/** ผืนของเป้าเล็งกว้างกี่พิกเซลบนจอ พอดีตอนเป้าขยายสุด */
const MARK_SIZE = 104;

/** ขึ้นเร็วแล้วค่อยลง เหมือนจังหวะกระตุกใน Hud.recoil */
const jolt = (t: number) => (t < 0 || t >= 1 ? 0 : t < 0.2 ? t / 0.2 : (1 - t) / 0.8);

/** ผืน 2D ที่ส่งให้การ์ดจอเมื่อเปลี่ยน วาดด้วยซีพียูล้วน เพราะ Safari ต้องอ่านพิกเซลกลับมาส่งอยู่ดี */
class Sheet {
  readonly canvas = document.createElement('canvas');
  readonly texture = new THREE.CanvasTexture(this.canvas);
  private size = '';

  constructor() {
    this.texture.flipY = false;
    this.texture.premultiplyAlpha = true;
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
  }

  changed(): void {
    const { width, height } = this.canvas;
    const size = `${width}x${height}`;
    // ที่ในการ์ดจอจองขนาดไว้ตายตัว เปลี่ยนขนาดต้องจองใหม่
    if (size !== this.size) this.texture.dispose();
    this.size = size;
    this.texture.needsUpdate = true;
  }
}

/** ประกอบภาพหนึ่งเฟรมของคลิปจากกล้อง โดรน เอฟเฟกต์ ปืน และป้ายบนจอ */
export class Picture {
  private readonly video: THREE.VideoTexture;
  private readonly effects = new Sheet();
  private readonly mark = new Sheet();
  private readonly labels = new Sheet();
  private readonly overlay: Overlay;
  private readonly hudPicture: HudPicture;
  private readonly measure: Measure;
  private blank = true;
  private markShown = '';

  constructor(
    private readonly compositor: Compositor,
    private readonly hud: Hud,
    private readonly gun: GunView | null,
    /** วาดหลอดเลือดและเอฟเฟกต์ของเฟรมนี้ลงผืนที่ให้ */
    private readonly paint: (overlay: Overlay, now: number) => void,
    private readonly size: { width: number; height: number },
  ) {
    compositor.resize(size.width, size.height);
    this.measure = new Measure(hud.root);
    this.measure.read();
    this.video = new THREE.VideoTexture(hud.video);
    this.video.flipY = false;
    this.overlay = new Overlay(this.effects.canvas, { like: hud.canvas, ratio: this.view.scale * CONFIG.clip.effectsShare });
    this.mark.canvas.width = this.mark.canvas.height = Math.ceil(MARK_SIZE * this.view.scale);
    this.hudPicture = new HudPicture(hud.root, this.labels.canvas, size);
  }

  /** รอให้การ์ดจอพร้อมก่อนเริ่มอัด */
  warmUp(): Promise<void> {
    return this.compositor.warmUp([this.hud.scene, this.gun?.shot].filter((shot) => !!shot));
  }

  end(): void {
    for (const texture of [this.video, this.effects.texture, this.mark.texture, this.labels.texture]) texture.dispose();
    this.overlay.end();
    this.hudPicture.end();
    this.measure.end();
  }

  /** หมุนจอระหว่างอัด ภาพจะย่ออยู่กลางคลิปแทนที่จะเบี้ยว */
  private get view(): View {
    const { size, measure } = this;
    const [w, h] = [Math.max(1, measure.width), Math.max(1, measure.height)];
    const scale = Math.min(size.width / w, size.height / h);
    return { scale, x: (size.width - w * scale) / 2, y: (size.height - h * scale) / 2 };
  }

  /** aim: 0-1 เล็งอยู่แค่ไหน fresh: กล้องมีภาพใหม่ ไม่ใหม่ก็ไม่ต้องส่งภาพเดิมให้การ์ดจอซ้ำ */
  draw(now: number, zoom: number, aim: number, fresh = true): void {
    const { compositor, hud, measure, size, view } = this;
    const [w, h] = [measure.width, measure.height];
    if (w === 0 || h === 0) return;
    const { moments } = hud;
    /** กรอบบนจอไปเป็นกรอบในคลิป */
    const box = (x: number, y: number, width: number, height: number): Box => ({ x: view.x + x * view.scale, y: view.y + y * view.scale, width: width * view.scale, height: height * view.scale });
    const screen = box(0, 0, w, h);
    compositor.begin(screen);

    // กล้อง โดรน และเอฟเฟกต์ ล้นขอบจอเท่ากันทุกด้านเหมือน .stage
    const bleed = CONFIG.fx.stageBleed;
    const stage = { width: w + bleed * 2, height: h + bleed * 2 };
    const kick = jolt((now - moments.kick) / CONFIG.fx.recoilMs) * hud.kickPx;
    compositor.within(box(-bleed, kick - bleed, stage.width, stage.height));
    const gone = hud.root.classList.contains('is-out');
    const { videoWidth, videoHeight } = hud.video;
    if (videoWidth > 0) {
      if (fresh) this.video.needsUpdate = true;
      const at = coverBox({ width: videoWidth, height: videoHeight }, stage, zoom);
      compositor.video(this.video, { x: at.x / stage.width, y: at.y / stage.height, width: at.width / stage.width, height: at.height / stage.height }, gone);
    }
    if (hud.scene) compositor.film(hud.scene);
    this.paint(this.overlay, now);
    if (!this.overlay.blank || !this.blank) this.effects.changed();
    this.blank = this.overlay.blank;
    if (!this.blank) compositor.ink(this.effects.texture, gone);

    compositor.within(screen);
    const pain = (now - moments.hurt) / CONFIG.fx.hurtMs;
    compositor.shade({ width: w, height: h }, aim, pain < 1 ? 1 - pain ** 1.7 : 0);
    if (this.gun) compositor.film(this.gun.shot);

    this.crosshair(now, view.scale);
    compositor.within(box((w - MARK_SIZE) / 2, (h - MARK_SIZE) / 2, MARK_SIZE, MARK_SIZE));
    compositor.ink(this.mark.texture);
    if (this.hudPicture.refresh(now, view)) this.labels.changed();
    compositor.within({ x: 0, y: 0, ...size });
    compositor.ink(this.labels.texture);
  }

  /** เป้าเล็ง ค่าเดียวกับ crosshair ใน ui/art.ts และ style.css */
  private crosshair(now: number, scale: number): void {
    const { moments, aimed } = this.hud;
    const kick = jolt((now - moments.kick) / CONFIG.fx.recoilMs);
    const age = Math.min(1, (now - moments.hit) / CONFIG.fx.hitMarkMs);
    const key = [aimed, kick, age].join();
    if (key === this.markShown) return;
    this.markShown = key;
    const { canvas } = this.mark;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const line = aimed ? HOT : '#fff';
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.scale(scale * 0.92, scale * 0.92);
    ctx.save();
    ctx.lineCap = 'round';
    const four = (path: Path2D, thick: number, thin: number, color: string, down = 0) => {
      for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.rotate((i * Math.PI) / 2);
        ctx.translate(0, down);
        ctx.lineWidth = thick;
        ctx.strokeStyle = EDGE;
        ctx.stroke(path);
        ctx.lineWidth = thin;
        ctx.strokeStyle = color;
        ctx.stroke(path);
        ctx.restore();
      }
    };
    ctx.save();
    const swell = 1 + 0.35 * kick;
    ctx.scale(swell, swell);
    four(BRACKET, 4.5, 1.8, line);
    four(ARM, 6.5, 3, line, aimed ? 8 : 0);
    ctx.beginPath();
    ctx.arc(0, 0, aimed === 'head' ? 5 : 2.6, 0, 7);
    ctx.fillStyle = aimed === 'head' ? HOT : '#fff';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = EDGE;
    ctx.stroke();
    ctx.restore();

    if (age < 1) {
      const grow = 1 + 0.3 * Math.max(0, 1 - age / 0.35);
      ctx.globalAlpha = Math.min(1, (1 - age) / 0.65);
      ctx.rotate(Math.PI / 4);
      ctx.scale(grow, grow);
      four(HIT, 6.5, 3.5, moments.zone === 'head' ? HOT : '#fff');
    }
    ctx.restore();
    this.mark.changed();
  }
}
