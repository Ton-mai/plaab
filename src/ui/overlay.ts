import { CONFIG } from '../config';
import type { Point, Rect } from '../core/geometry';
import { BONES, type Pose } from '../core/pose';

export const COLORS = {
  ink: '#15181b',
  white: '#ffffff',
  accent: '#ff5314',
} as const;

export interface OverlayTarget {
  id: number;
  head: Rect | null;
  body: Rect | null;
  hp: number;
  /** ชื่อผู้เล่นในห้อง */
  name?: string | undefined;
  /** เห็นคน แต่ยังไม่รู้ว่าเป็นใคร ไม่มีหลอดเลือด */
  unsure?: boolean;
  /** เป้ากำลังทับคนนี้ */
  aimed: boolean;
  /** 0-1 เวลาที่เหลือก่อนกลับมาเล่น มีค่าเฉพาะตอนเลือดหมด */
  reviving: number | null;
}

export interface Popup {
  text: string;
  color: string;
  at: Point;
  bornAt: number;
}

const FONT = '"Anuphan Variable", sans-serif';

/** หลอดเลือดแบ่งช่องได้มากสุดเท่านี้ ถี่กว่านี้ช่องเล็กจนมองไม่ออก */
const MAX_NOTCHES = 10;
/** เลือดต่อหนึ่งช่องในหลอด */
const NOTCH_HP = 25;

/** วาดกรอบ หลอดเลือด ลำแสง และตัวเลขดาเมจทับวิดีโอ */
export class Overlay {
  private readonly ctx: CanvasRenderingContext2D;
  width = 0;
  height = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** ปรับขนาดเมื่อจอหมุน จำกัดความละเอียดไว้ที่ 2 เท่าเพื่อประหยัด GPU */
  resize(): void {
    const { clientWidth, clientHeight } = this.canvas;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const [w, h] = [Math.round(clientWidth * ratio), Math.round(clientHeight * ratio)];
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.width = clientWidth;
    this.height = clientHeight;
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  clear(): void {
    this.ctx.clearRect(0, 0, this.width, this.height);
  }

  /** กลางจอ ตรงกับเป้าเล็ง เพราะ stage ล้นออกเท่ากันทุกด้าน */
  get centre(): Point {
    return { x: this.width / 2, y: this.height / 2 };
  }

  /** หลอดเลือดเหนือหัว */
  target(t: OverlayTarget): void {
    const top = t.head ?? t.body;
    if (!top) return;
    if (t.unsure) {
      this.label('?', top.x + top.width / 2, Math.max(40, top.y - 12), 'center', 22);
      return;
    }
    const out = t.reviving !== null;
    this.health(
      top.x + top.width / 2,
      top.y - 22,
      (t.body ?? top).width,
      t.reviving ?? t.hp / CONFIG.damage.maxHp,
      [t.name, out ? 'ออก' : String(t.hp)].filter(Boolean).join('  '),
    );
  }

  /** กรอบที่ใช้ตัดสินยิงโดนและหมายเลขคน เฉพาะโหมด debug */
  hitboxes(t: Pick<OverlayTarget, 'id' | 'head' | 'body' | 'aimed'> & { name?: string }): void {
    const color = t.aimed ? COLORS.accent : COLORS.white;
    if (t.body) {
      this.corners(t.body, color);
      this.label(`${t.name ?? 'คน'} ${t.id}`, t.body.x + 8, t.body.y + 22, 'left', 14);
    }
    if (t.head) this.corners(t.head, color);
  }

  /** หลอดเลือดตัดเฉียง แบ่งเป็นช่องถ้าไม่ถี่เกินไป ขาวตอนปกติ ส้มเมื่อใกล้หมด */
  health(centreX: number, top: number, targetWidth: number, ratio: number, text: string, maxHp: number = CONFIG.damage.maxHp): void {
    const { ctx } = this;
    const [height, lean, gap] = [9, 4, 2];
    const width = Math.min(150, Math.max(64, targetWidth));
    const x = clamp(centreX - width / 2, 20, this.width - width - 20);
    const y = Math.max(40, top);
    const bar = (from: number, to: number, fill: string, grow = 0) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(from - grow, y + height + grow);
      ctx.lineTo(from + lean - grow, y - grow);
      ctx.lineTo(to + lean + grow, y - grow);
      ctx.lineTo(to + grow, y + height + grow);
      ctx.fill();
    };
    bar(x, x + width, 'rgb(21 24 27 / 0.75)', 3.5);
    const count = Math.min(MAX_NOTCHES, Math.round(maxHp / NOTCH_HP));
    const size = (width + gap) / count;
    const color = ratio > 0.34 ? COLORS.white : COLORS.accent;
    for (let i = 0; i < count; i++) {
      const start = x + i * size;
      bar(start, start + size - gap, 'rgb(255 255 255 / 0.2)');
      const part = clamp(ratio * count - i, 0, 1);
      if (part > 0) bar(start, start + (size - gap) * part, color);
    }
    this.label(text, x + width / 2 + lean / 2, y - 8, 'center', 15);
  }

  /** ลูกศรรอบเป้า ชี้ไปหาเป้าหมายที่อยู่นอกจอ มุมวัดตามเข็มจากทางขวา */
  pointer(angle: number): void {
    const { ctx } = this;
    const radius = Math.min(this.width, this.height) * 0.33;
    ctx.save();
    ctx.translate(this.centre.x + Math.cos(angle) * radius, this.centre.y + Math.sin(angle) * radius);
    ctx.rotate(angle);
    const arrow = new Path2D('M-9 -15L9 0L-9 15L-3 0Z');
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 7;
    ctx.stroke(arrow);
    ctx.fillStyle = COLORS.accent;
    ctx.fill(arrow);
    ctx.restore();
  }

  private corners(r: Rect, color: string): void {
    const { ctx } = this;
    const arm = Math.min(18, r.width / 3, r.height / 3);
    const path = new Path2D();
    for (const [cx, cy, sx, sy] of [
      [r.x, r.y, 1, 1],
      [r.x + r.width, r.y, -1, 1],
      [r.x, r.y + r.height, 1, -1],
      [r.x + r.width, r.y + r.height, -1, -1],
    ] as const) {
      path.moveTo(cx + arm * sx, cy);
      path.lineTo(cx, cy);
      path.lineTo(cx, cy + arm * sy);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 6;
    ctx.stroke(path);
    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.stroke(path);
  }

  beam(from: Point, to: Point, strength: number): void {
    const { ctx } = this;
    ctx.lineCap = 'round';
    for (const [color, width, alpha] of [
      [COLORS.accent, 16, 0.35],
      [COLORS.accent, 7, 0.9],
      [COLORS.white, 2.5, 1],
    ] as const) {
      ctx.globalAlpha = alpha * strength;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** แนวกระสุนพุ่งจากปากกระบอกเข้าเป้า progress 0-1 */
  tracer(from: Point, to: Point, progress: number): void {
    const { ctx } = this;
    const along = (k: number) => [from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k] as const;
    const [tail, head] = [clamp(progress * 1.5 - 0.5, 0, 1), clamp(progress * 1.5, 0, 1)];
    ctx.lineCap = 'round';
    for (const [color, width, alpha] of [
      [COLORS.accent, 6, 0.45],
      ['#ffe2b8', 2.2, 1],
    ] as const) {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(...along(tail));
      ctx.lineTo(...along(head));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  popup(p: Popup, now: number): void {
    const age = (now - p.bornAt) / CONFIG.fx.popupMs;
    if (age >= 1) return;
    this.ctx.globalAlpha = age < 0.6 ? 1 : (1 - age) / 0.4;
    this.label(p.text, p.at.x + 34, p.at.y - 26 - 34 * (1 - (1 - age) ** 3), 'left', 34, p.color);
    this.ctx.globalAlpha = 1;
  }

  /** จุดและเส้นร่างกาย สำหรับ debug จุดจางคือความมั่นใจต่ำกว่าเกณฑ์ */
  skeleton(pose: Pose): void {
    const { ctx } = this;
    const min = CONFIG.hitbox.minVisibility;
    ctx.lineWidth = 2;
    ctx.strokeStyle = COLORS.white;
    ctx.beginPath();
    for (const [a, b] of BONES) {
      const [p, q] = [pose[a]!, pose[b]!];
      if (p.visibility < min || q.visibility < min) continue;
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
    ctx.fillStyle = COLORS.accent;
    for (const p of pose) {
      ctx.globalAlpha = p.visibility >= min ? 1 : 0.3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private label(text: string, x: number, y: number, align: CanvasTextAlign, size: number, color: string = COLORS.white): void {
    const { ctx } = this;
    ctx.font = `700 ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = Math.max(3, size / 7);
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
