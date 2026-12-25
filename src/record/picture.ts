import { CONFIG } from '../config';
import { coverBox } from '../core/clip';
import type { GunView } from '../gun/view';
import type { Hud } from '../ui/hud';
import { Measure } from '../ui/measure';
import type { Overlay } from '../ui/overlay';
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

/** ขึ้นเร็วแล้วค่อยลง เหมือนจังหวะกระตุกใน Hud.recoil */
const jolt = (t: number) => (t < 0 || t >= 1 ? 0 : t < 0.2 ? t / 0.2 : (1 - t) / 0.8);

/** ประกอบภาพหนึ่งเฟรมของคลิปจากกล้อง โดรน เอฟเฟกต์ ปืน และป้ายบนจอ */
export class Picture {
  readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private readonly gunLayer = document.createElement('canvas');
  private readonly hudPicture: HudPicture;
  private readonly measure: Measure;

  constructor(
    private readonly hud: Hud,
    private readonly overlay: Overlay,
    private readonly gun: GunView | null,
    private readonly size: { width: number; height: number },
  ) {
    Object.assign(this.canvas, size);
    Object.assign(this.gunLayer, size);
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;
    this.hudPicture = new HudPicture(hud.root, size);
    this.measure = new Measure(hud.root);
    this.measure.read();
    gun?.mirror(this.gunLayer.getContext('2d'));
  }

  end(): void {
    this.gun?.mirror(null);
    this.hudPicture.end();
    this.measure.end();
  }

  /** ต้องเรียกในเฟรมเดียวกับที่วาดโดรน ภาพ WebGL จะหายไปหลังขึ้นจอ aim: 0-1 เล็งอยู่แค่ไหน */
  draw(now: number, zoom: number, aim: number): void {
    const { ctx, hud, size, measure } = this;
    const [w, h] = [measure.width, measure.height];
    if (w === 0 || h === 0) return;
    // หมุนจอระหว่างอัด ภาพจะย่ออยู่กลางคลิปแทนที่จะเบี้ยว
    const scale = Math.min(size.width / w, size.height / h);
    const view = { scale, x: (size.width - w * scale) / 2, y: (size.height - h * scale) / 2 };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.setTransform(scale, 0, 0, scale, view.x, view.y);

    const { moments } = hud;
    this.stage(w, h, zoom, jolt((now - moments.kick) / CONFIG.fx.recoilMs) * hud.kickPx);
    if (aim > 0) this.vignette(w, h, aim);
    const pain = (now - moments.hurt) / CONFIG.fx.hurtMs;
    if (pain < 1) this.pain(w, h, 1 - pain ** 1.7);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.gunLayer, view.x, view.y, w * scale, h * scale);
    ctx.setTransform(scale, 0, 0, scale, view.x, view.y);
    this.crosshair(w / 2, h / 2, now);
    this.hudPicture.refresh(now, view);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.hudPicture.canvas, 0, 0);
  }

  /** กล้อง โดรน และเอฟเฟกต์ ล้นขอบจอเท่ากันทุกด้านเหมือน .stage */
  private stage(w: number, h: number, zoom: number, kick: number): void {
    const { ctx, hud, overlay } = this;
    const bleed = CONFIG.fx.stageBleed;
    const frame = { width: w + bleed * 2, height: h + bleed * 2 };
    ctx.save();
    ctx.translate(-bleed, kick - bleed);
    const { video, scene } = hud;
    if (video.videoWidth > 0) {
      const box = coverBox({ width: video.videoWidth, height: video.videoHeight }, frame, zoom);
      ctx.drawImage(video, box.x, box.y, box.width, box.height);
    }
    if (scene) ctx.drawImage(scene, 0, 0, frame.width, frame.height);
    if (!overlay.blank) ctx.drawImage(hud.canvas, 0, 0, frame.width, frame.height);
    if (hud.root.classList.contains('is-out')) {
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = 'rgb(128 128 128 / 0.9)';
      ctx.fillRect(0, 0, frame.width, frame.height);
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = 'rgb(0 0 0 / 0.3)';
      ctx.fillRect(0, 0, frame.width, frame.height);
    }
    ctx.restore();
  }

  private vignette(w: number, h: number, aim: number): void {
    const { ctx } = this;
    const shade = ctx.createRadialGradient(w / 2, h / 2, h * 0.36, w / 2, h / 2, h * 0.64);
    shade.addColorStop(0, 'rgb(10 12 14 / 0)');
    shade.addColorStop(1, `rgb(10 12 14 / ${0.6 * aim})`);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, w, h);
  }

  private pain(w: number, h: number, strength: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.scale(w / 2, h / 2);
    const shade = ctx.createRadialGradient(1, 1, 0, 1, 1, Math.SQRT2);
    shade.addColorStop(0, `rgb(200 20 10 / ${0.35 * strength})`);
    shade.addColorStop(1, `rgb(200 20 10 / ${0.9 * strength})`);
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, 2, 2);
    ctx.restore();
  }

  /** เป้าเล็ง ค่าเดียวกับ crosshair ใน ui/art.ts และ style.css */
  private crosshair(x: number, y: number, now: number): void {
    const { ctx } = this;
    const { moments, aimed } = this.hud;
    const line = aimed ? HOT : '#fff';
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(0.92, 0.92);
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
    const swell = 1 + 0.35 * jolt((now - moments.kick) / CONFIG.fx.recoilMs);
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

    const age = (now - moments.hit) / CONFIG.fx.hitMarkMs;
    if (age < 1) {
      const grow = 1 + 0.3 * Math.max(0, 1 - age / 0.35);
      ctx.globalAlpha = Math.min(1, (1 - age) / 0.65);
      ctx.rotate(Math.PI / 4);
      ctx.scale(grow, grow);
      four(HIT, 6.5, 3.5, moments.zone === 'head' ? HOT : '#fff');
    }
    ctx.restore();
  }
}
