import { CONFIG } from '../config';
import type { Point, Rect } from '../core/geometry';
import { BONES, type Pose } from '../core/pose';
import type { SkillId } from '../core/skills';
import { quality } from '../quality';
import { Impact } from './impact';
import { Measure } from './measure';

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
  /** บอกแทนตัวเลขเลือด เช่น ทีมเรา */
  note?: string | undefined;
  /** สกิลที่เขากำลังใช้ */
  power?: SkillId | undefined;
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
  private readonly pen: CanvasRenderingContext2D;
  /** มีอะไรค้างอยู่บนจอ ถ้าว่างอยู่แล้วไม่ต้องลบซ้ำ เบราว์เซอร์จะได้ไม่ประกอบภาพใหม่ */
  private drawn = false;
  private readonly measure: Measure;
  width = 0;
  height = 0;
  /** หลอดเลือดและชื่อไม่ขึ้นไปสูงกว่านี้ จะได้ไม่จมอยู่หลังแถบบนจอ */
  headroom = 40;
  private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  /** @param copy ผืนของคลิป ใช้พิกัดเดียวกับผืนบนจอ แต่ความละเอียดของตัวเอง */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly copy: { like: HTMLElement; ratio: number } | null = null,
  ) {
    this.pen = canvas.getContext('2d', { willReadFrequently: copy !== null })!;
    this.measure = new Measure(copy?.like ?? canvas);
    this.measure.read();
  }

  end(): void {
    this.measure.end();
  }

  /** ไม่มีอะไรบนผืนนี้ */
  get blank(): boolean {
    return !this.drawn;
  }

  private get ctx(): CanvasRenderingContext2D {
    this.drawn = true;
    return this.pen;
  }

  /** ปรับขนาดเมื่อจอหมุนหรือความละเอียดเปลี่ยน */
  resize(): void {
    const { width, height } = this.measure;
    const { ratio } = this.copy ?? quality;
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.width = width;
    this.height = height;
    this.pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  /** วาดเอฟเฟกต์ตอนยิงทุกแบบหนึ่งครั้งใต้หน้าโหลด การ์ดจอเตรียมวิธีวาดไว้ก่อน นัดแรกจะได้ไม่สะดุด */
  async rehearse(): Promise<void> {
    const frame = () => new Promise((done) => requestAnimationFrame(done));
    this.resize();
    const { centre } = this;
    const from = { x: centre.x * 1.4, y: centre.y * 1.6 };
    const now = performance.now();
    for (const kind of ['body', 'head', 'wall', 'laser'] as const) for (const age of [0.08, 0.3, 0.6]) this.impact(new Impact(centre, kind, now - age * CONFIG.fx.impactMs, 1), now);
    this.muzzleLight(from, 1);
    this.tracer(from, centre, 0.4);
    this.beam(from, centre, 1);
    this.label('-19', centre.x, centre.y, 'left', 34);
    // เฟรมแรกส่งคำสั่งวาด เฟรมถัดไปแปลว่าวาดเสร็จแล้ว
    await frame();
    await frame();
    this.clear();
  }

  clear(): void {
    if (this.drawn) this.pen.clearRect(0, 0, this.width, this.height);
    this.drawn = false;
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
      this.label('?', top.x + top.width / 2, Math.max(this.headroom, top.y - 12), 'center', 22);
      return;
    }
    const out = t.reviving !== null;
    if (t.power === 'shield') this.shield(t.body ?? top);
    if (t.power === 'surge') this.chevrons(top.x + top.width / 2, top.y - 58);
    this.health(
      top.x + top.width / 2,
      top.y - 22,
      (t.body ?? top).width,
      t.reviving ?? t.hp / CONFIG.damage.maxHp,
      [t.name, t.note ?? (out ? 'ออก' : String(t.hp))].filter(Boolean).join('  '),
    );
  }

  /** โล่ครอบตัวคน แผ่นมุมตัดทรงเดียวกับไอคอน ให้รู้ว่ายิงตอนนี้ไม่เข้า */
  private shield(body: Rect): void {
    const { ctx } = this;
    const [cx, half] = [body.x + body.width / 2, body.width * 0.5 + 14];
    const [top, bottom] = [body.y - 6, body.y + body.height];
    const height = bottom - top;
    const plate = new Path2D();
    for (const [x, y] of [[0, 0], [1, 0.1], [1, 0.62], [0.55, 0.9], [0, 1], [-0.55, 0.9], [-1, 0.62], [-1, 0.1]] as const) plate.lineTo(cx + x * half, top + y * height);
    plate.closePath();
    const fill = ctx.createLinearGradient(0, top, 0, bottom);
    fill.addColorStop(0, 'rgb(255 255 255 / 0.34)');
    fill.addColorStop(1, 'rgb(255 255 255 / 0.08)');
    ctx.fillStyle = fill;
    ctx.fill(plate);
    ctx.lineJoin = 'round';
    for (const [color, width] of [['rgb(21 24 27 / 0.7)', 7], [COLORS.white, 3]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke(plate);
    }
  }

  /** ลูกศรซ้อนชี้ขึ้น: คนนี้ยิงแรงขึ้นอยู่ */
  private chevrons(x: number, y: number): void {
    const { ctx } = this;
    const path = new Path2D();
    for (const down of [0, 11]) {
      path.moveTo(x - 13, y + down + 9);
      path.lineTo(x, y + down);
      path.lineTo(x + 13, y + down + 9);
    }
    ctx.lineJoin = ctx.lineCap = 'round';
    for (const [color, width] of [[COLORS.ink, 9], [COLORS.accent, 4.5]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke(path);
    }
  }

  /**
   * เรดาร์: ศัตรูอยู่ทางไหน อยู่ในจอชี้ลงตรงตำแหน่ง อยู่นอกจอเป็นลูกศรรอบเป้า
   * @param turn ต้องหันซ้ายอีกกี่เรเดียนจึงเจอ
   * @param focalPx โฟกัสเป็นพิกเซลจอ
   */
  blip(turn: number, focalPx: number, name: string, wanted: boolean): void {
    const { ctx, centre } = this;
    const color = wanted ? COLORS.accent : COLORS.white;
    const x = centre.x - Math.tan(turn) * focalPx;
    let [px, py, angle] = [x, this.height * 0.3, Math.PI / 2];
    if (Math.abs(turn) > 1.4 || x < 40 || x > this.width - 40) {
      // ใกล้เป้าพอที่จะไม่ไปอยู่ใต้ปุ่มสกิล
      [px, py] = [centre.x - Math.sin(turn) * this.width * 0.15, centre.y - Math.cos(turn) * this.height * 0.27];
      angle = Math.atan2(py - centre.y, px - centre.x);
    }
    const arrow = new Path2D('M15 0L-9 -13L-3 0L-9 13Z');
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(angle);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 7;
    ctx.stroke(arrow);
    ctx.fillStyle = color;
    ctx.fill(arrow);
    ctx.restore();
    // ชื่ออยู่ฝั่งก้นลูกศร
    this.label(name, px - Math.cos(angle) * 34, py - Math.sin(angle) * 22 + 6, 'center', 16, color);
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
    const y = Math.max(this.headroom, top);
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

  /** ลูกศรรอบเป้า ชี้ไปหาเป้าหมายที่อยู่นอกจอ มุมวัดตามเข็มจากทางขวา ใส่รูปแล้วรูปอยู่หลังลูกศร คืนตำแหน่งของลูกศร */
  pointer(angle: number, color: string = COLORS.accent, image?: HTMLImageElement): Point {
    const { ctx } = this;
    const radius = Math.min(this.width, this.height) * 0.33;
    if (image) this.sprite(image, { x: this.centre.x + Math.cos(angle) * (radius - 38), y: this.centre.y + Math.sin(angle) * (radius - 38) }, 62, 0);
    ctx.save();
    ctx.translate(this.centre.x + Math.cos(angle) * radius, this.centre.y + Math.sin(angle) * radius);
    ctx.rotate(angle);
    const arrow = new Path2D('M-9 -15L9 0L-9 15L-3 0Z');
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 7;
    ctx.stroke(arrow);
    ctx.fillStyle = color;
    ctx.fill(arrow);
    ctx.restore();
    return { x: this.centre.x + Math.cos(angle) * radius, y: this.centre.y + Math.sin(angle) * radius };
  }

  /** โดรนกำลังชาร์จจะยิงเรา: เข็มรอบนอกหุบเข้าหาตา หุบสนิทเมื่อไรยิงเมื่อนั้น */
  charge(at: Point, core: number, progress: number): void {
    const { ctx } = this;
    const radius = core * (1.25 + 2.4 * (1 - progress));
    const ring = new Path2D();
    for (let i = 0; i < 4; i++) {
      const start = (i * Math.PI) / 2 + 0.22 + (1 - progress) * 1.6;
      ring.moveTo(at.x + Math.cos(start) * radius, at.y + Math.sin(start) * radius);
      ring.arc(at.x, at.y, radius, start, start + Math.PI / 2 - 0.44);
    }
    ctx.lineCap = 'butt';
    for (const [color, width] of [[COLORS.ink, 8], [progress > 0.72 ? COLORS.white : COLORS.accent, 4.5]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke(ring);
    }
  }

  /** ลำแสงของโดรนพุ่งเข้าหาเรา ใกล้เข้ามายิ่งใหญ่ */
  bolt(tail: Point, head: Point, size: number): void {
    const { ctx } = this;
    const radius = clamp(size, 4, 60);
    const angle = Math.atan2(head.y - tail.y, head.x - tail.x);
    const [nx, ny] = [-Math.sin(angle), Math.cos(angle)];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [width, tint, alpha] of [[2.4, '255 83 20', 0.5], [1.3, '255 130 60', 0.8], [0.6, '255 246 235', 1]] as const) {
      const r = radius * width;
      ctx.fillStyle = `rgb(${tint} / ${alpha})`;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(head.x + nx * r, head.y + ny * r);
      ctx.arc(head.x, head.y, r, angle + Math.PI / 2, angle - Math.PI / 2, true);
      ctx.fill();
    }
    ctx.restore();
  }

  /** ภาพนิ่งวางกลางจุดนั้น roll คือเอียงตามเข็มกี่เรเดียน */
  sprite(image: HTMLImageElement, at: Point, width: number, roll: number): void {
    if (!image.complete || image.naturalWidth === 0) return;
    const { ctx } = this;
    const height = (width * image.naturalHeight) / image.naturalWidth;
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.rotate(roll);
    ctx.drawImage(image, -width / 2, -height / 2, width, height);
    ctx.restore();
  }

  /**
   * โดนยิงจากทางไหน: แถบโค้งใกล้ขอบจอ ข้างหน้าอยู่บน ข้างหลังอยู่ล่าง
   * @param turn ต้องหันไปทางซ้ายอีกกี่เรเดียนจึงจะเจอคนยิง
   */
  threat(turn: number, strength: number): void {
    const { ctx } = this;
    const [x, y] = [this.width * 0.28, this.height * 0.31];
    const half = 0.6;
    /** จุดบนวงรีรอบเป้า เลื่อนออกนอกวงกี่พิกเซล */
    const edge = (angle: number, out: number) => {
      const [dx, dy] = [-Math.sin(angle) * x, -Math.cos(angle) * y];
      const k = 1 + out / Math.hypot(dx, dy);
      return [this.centre.x + dx * k, this.centre.y + dy * k] as const;
    };
    const band = new Path2D();
    const steps = 20;
    // หนาตรงกลาง เรียวไปหาปลาย
    for (let i = 0; i <= steps; i++) band.lineTo(...edge(turn - half + (2 * half * i) / steps, 0));
    for (let i = steps; i >= 0; i--) {
      const along = (2 * i) / steps - 1;
      band.lineTo(...edge(turn + half * along, -13 * (1 - along * along)));
    }
    band.closePath();
    // หัวลูกศรชี้ออกไปหาคนยิง
    const tip = new Path2D();
    const [cx, cy] = edge(turn, 9);
    const away = Math.atan2(cy - this.centre.y, cx - this.centre.x);
    for (const [along, aside] of [[0, -14], [17, 0], [0, 14]] as const) {
      tip.lineTo(cx + Math.cos(away) * along - Math.sin(away) * aside, cy + Math.sin(away) * along + Math.cos(away) * aside);
    }
    tip.closePath();
    ctx.globalAlpha = strength;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.ink;
    ctx.lineWidth = 6;
    ctx.fillStyle = COLORS.accent;
    for (const path of [band, tip]) {
      ctx.stroke(path);
      ctx.fill(path);
    }
    ctx.globalAlpha = 1;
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

  /** กระสุนส่องแสงพุ่งจากปากกระบอกเข้าเป้า ใกล้หนา ไกลเรียว progress 0-1 */
  tracer(from: Point, to: Point, progress: number): void {
    const { ctx } = this;
    const [tail, head] = [clamp(progress * 1.7 - 0.45, 0, 1), clamp(progress * 1.7, 0, 1)];
    if (tail >= 1) return;
    const along = (k: number) => ({ x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k });
    const [a, b] = [along(tail), along(head)];
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const [nx, ny] = [-(to.y - from.y) / length, (to.x - from.x) / length];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [near, tint, alpha] of [[5.5, '255 110 30', 0.4], [1.9, '255 238 205', 0.95]] as const) {
      const [wa, wb] = [near * (1 - tail * 0.85), near * (1 - head * 0.85)];
      const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      g.addColorStop(0, `rgb(${tint} / 0)`);
      g.addColorStop(1, `rgb(${tint} / ${alpha})`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(a.x + nx * wa, a.y + ny * wa);
      ctx.lineTo(b.x + nx * wb, b.y + ny * wb);
      ctx.lineTo(b.x - nx * wb, b.y - ny * wb);
      ctx.lineTo(a.x - nx * wa, a.y - ny * wa);
      ctx.fill();
    }
    ctx.restore();
  }

  /** แสงไฟแลบส่องภาพรอบปากกระบอก วงเล็กและจาง เพราะไฟกะพริบถี่เต็มจอเป็นอันตรายกับบางคน */
  muzzleLight(at: Point, strength: number): void {
    if (this.reducedMotion.matches) return;
    const { ctx } = this;
    const radius = this.height * 0.4;
    const g = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, radius);
    for (const [at, alpha] of [[0, 0.4], [0.25, 0.23], [0.5, 0.1], [0.75, 0.025], [1, 0]] as const) g.addColorStop(at, `rgb(255 184 104 / ${alpha * strength})`);
    ctx.fillStyle = g;
    ctx.fillRect(at.x - radius, at.y - radius, radius * 2, radius * 2);
  }

  impact(impact: Impact, now: number): void {
    impact.draw(this.ctx, now);
  }

  popup(p: Popup, now: number): void {
    const age = (now - p.bornAt) / CONFIG.fx.popupMs;
    if (age >= 1) return;
    this.ctx.globalAlpha = age < 0.6 ? 1 : (1 - age) / 0.4;
    this.label(p.text, p.at.x + 34, p.at.y - 26 - 34 * (1 - (1 - age) ** 3), 'left', 34, p.color);
    this.ctx.globalAlpha = 1;
  }

  /** ดาเมจรวมของนัดที่โดนต่อกัน อยู่กับที่ข้างเป้า เด้งนิดหนึ่งทุกครั้งที่เพิ่ม */
  tally(total: number, ageMs: number): void {
    const { streakMs } = CONFIG.fx;
    if (ageMs >= streakMs) return;
    const { x, y } = this.centre;
    const bump = this.reducedMotion.matches ? 0 : Math.max(0, 1 - ageMs / 120);
    this.ctx.globalAlpha = Math.min(1, (3 * (streakMs - ageMs)) / streakMs);
    this.label('รวม', x - 62, y - 30, 'right', 15);
    this.label(String(total), x - 62, y, 'right', 30 + 6 * bump, COLORS.accent);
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

  label(text: string, x: number, y: number, align: CanvasTextAlign, size: number, color: string = COLORS.white): void {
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
