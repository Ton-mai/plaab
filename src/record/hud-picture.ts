import type { View } from './picture';

/** ป้ายบนจอที่ลงในคลิป เรียงจากล่างขึ้นบน ปุ่มกดไม่ลง คลิปจะได้ไม่รก */
const PARTS = ['self', 'clock', 'squad', 'score', 'ammo', 'notice', 'message', 'banner'] as const;
type Part = (typeof PARTS)[number];

/** มุมเอียงเดียวกับ skewX(-17deg) ใน style.css */
const SLANT = Math.tan((17 * Math.PI) / 180);
const ACCENT = '#f04a0a';
const WHITE = 'rgb(255 255 255 / 0.94)';
/** ป้ายเปลี่ยนแล้วหลอดเลือดยังเลื่อนต่ออีกเท่านี้ */
const SETTLE_MS = 900;
const REPAINT_MS = 100;

/**
 * เบราว์เซอร์ไม่ให้เว็บถ่ายหน้าจอตัวเองบนมือถือ จึงวาดป้ายตามตำแหน่งและตัวหนังสือจริงบนจอ
 * วาดเก็บไว้และวาดใหม่เฉพาะตอนที่ป้ายเปลี่ยน
 */
export class HudPicture {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly parts: Readonly<Record<Part, HTMLElement>>;
  private readonly watcher = new MutationObserver(() => (this.changed = true));
  private changed = true;
  private restlessUntil = 0;
  private paintedAt = -Infinity;

  constructor(root: HTMLElement, private readonly canvas: HTMLCanvasElement, size: { width: number; height: number }) {
    Object.assign(canvas, size);
    this.ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    this.parts = Object.fromEntries(PARTS.map((name) => [name, root.querySelector<HTMLElement>(`.${name}`)!])) as Record<Part, HTMLElement>;
    for (const el of Object.values(this.parts)) this.watcher.observe(el, { subtree: true, childList: true, characterData: true, attributes: true });
    this.watcher.observe(root, { attributes: true, attributeFilter: ['class'] });
  }

  end(): void {
    this.watcher.disconnect();
  }

  /** คืน true ถ้าวาดใหม่ */
  refresh(now: number, view: View): boolean {
    if (this.changed) this.restlessUntil = now + SETTLE_MS;
    this.changed = false;
    if (this.paintedAt >= this.restlessUntil || now - this.paintedAt < REPAINT_MS) return false;
    this.paintedAt = now;
    const { ctx, parts } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    for (const name of PARTS) {
      const el = parts[name];
      if (el.hidden) continue;
      ctx.save();
      this[name](el);
      ctx.restore();
    }
    return true;
  }

  // ---- ป้ายแต่ละอัน ----

  private self(el: HTMLElement): void {
    const box = this.plate(el, WHITE);
    if (el.classList.contains('safe')) this.fill({ x: box.x, y: box.bottom - 4, width: box.width, height: 4 }, ACCENT);
    this.count(el.querySelector('.self-count')!, 14);
    this.write(el.querySelector('.self-life span')!);
    const bar = el.querySelector('.self-bar')!;
    this.slant(bar.getBoundingClientRect(), '#c4cad0');
    this.slant(bar.querySelector('b')!.getBoundingClientRect(), ACCENT);
    this.slant(bar.querySelector('i')!.getBoundingClientRect(), el.classList.contains('low') ? '#ff6a2b' : '#23282d');
  }

  private clock(el: HTMLElement): void {
    this.plate(el, '#15181b');
    const time = el.querySelector('time')!;
    this.fill(el.querySelector('.ours')!.getBoundingClientRect(), ACCENT);
    this.fill(time.getBoundingClientRect(), getComputedStyle(time).backgroundColor);
    this.write(time);
    for (const text of el.querySelectorAll('p > *')) this.write(text, true);
  }

  private squad(el: HTMLElement): void {
    for (const row of el.querySelectorAll('li')) {
      const { ctx } = this;
      ctx.save();
      const out = row.classList.contains('out');
      if (out) ctx.globalAlpha = 0.6;
      const { x, y, width, height } = this.plate(row, 'rgb(21 24 27 / 0.76)');
      this.fill({ x, y, width: 7, height }, row.style.getPropertyValue('--seat'));
      this.fill({ x: x + 7, y: y + height - 3, width: (width - 7) * Number(row.style.getPropertyValue('--hp')), height: 3 }, '#fff');
      for (const text of row.children) this.write(text, text.tagName === 'SPAN');
      const name = row.querySelector('span')!.getBoundingClientRect();
      if (row.classList.contains('ally')) this.ally(row);
      if (out) this.fill({ x: name.x, y: name.y + name.height * 0.56, width: name.width, height: 1.5 }, '#fff');
      ctx.restore();
    }
  }

  /** ป้ายต่อท้ายชื่อมาจาก CSS ไม่มีข้อความให้อ่านตำแหน่ง */
  private ally(row: Element): void {
    const name = row.querySelector('span')!;
    const { content, color, fontSize, fontFamily } = getComputedStyle(name, '::after');
    const range = document.createRange();
    range.selectNodeContents(name);
    const { right, y, height } = range.getBoundingClientRect();
    this.ctx.font = `500 ${fontSize} ${fontFamily}`;
    this.ctx.fillStyle = color;
    this.ctx.fillText(content.replaceAll('"', ''), right, y + height * 0.74);
  }

  private score(el: HTMLElement): void {
    this.plate(el, 'rgb(21 24 27 / 0.72)');
    for (const text of el.children) this.write(text);
  }

  private ammo(el: HTMLElement): void {
    const box = this.plate(el, WHITE);
    this.fill({ x: box.right - 26, y: box.y, width: 26, height: 3 }, ACCENT);
    this.count(el.querySelector('.ammo-count')!, 15);
    for (const round of el.querySelectorAll('.rounds i')) this.slant(round.getBoundingClientRect(), round.classList.contains('lit') ? '#f7601f' : '#c4cad0');
  }

  private notice(el: HTMLElement): void {
    this.toast(el);
  }

  private message(el: HTMLElement): void {
    this.ctx.globalAlpha = Number(getComputedStyle(el).opacity);
    if (this.ctx.globalAlpha > 0) this.toast(el);
  }

  private banner(el: HTMLElement): void {
    const box = this.plate(el, 'rgb(255 255 255 / 0.95)');
    this.fill({ x: box.x + box.width / 2 - 40, y: box.y, width: 80, height: 4 }, ACCENT);
    for (const text of el.children) this.write(text);
  }

  // ---- ชิ้นส่วน ----

  private toast(el: HTMLElement): void {
    const box = this.plate(el, WHITE);
    this.fill({ x: box.right - 18, y: box.y, width: 18, height: 3 }, ACCENT);
    this.write(el);
  }

  /** แผ่นมุมตัดตาม clip-path ใน style.css ของที่วาดต่อจากนี้จะไม่ล้นออกนอกแผ่น */
  private plate(el: Element, color: string): DOMRect {
    const box = el.getBoundingClientRect();
    const cut = Number(/polygon\(([\d.]+)px/.exec(getComputedStyle(el).clipPath)?.[1] ?? 0);
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(box.x + cut, box.y);
    ctx.lineTo(box.right, box.y);
    ctx.lineTo(box.right, box.bottom - cut);
    ctx.lineTo(box.right - cut, box.bottom);
    ctx.lineTo(box.x, box.bottom);
    ctx.lineTo(box.x, box.y + cut);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.clip();
    return box;
  }

  /** ช่องตัวเลขสีเข้มท้ายเฉียง พร้อมไอคอน */
  private count(el: Element, lean: number): void {
    const { ctx } = this;
    const { x, y, right, bottom } = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    ctx.fillStyle = css.backgroundColor;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(right, y);
    ctx.lineTo(css.clipPath === 'none' ? right : right - lean, bottom);
    ctx.lineTo(x, bottom);
    ctx.fill();
    this.icon(el.querySelector('svg')!);
    this.write(el.querySelector('strong')!);
  }

  private fill({ x, y, width, height }: { x: number; y: number; width: number; height: number }, color: string): void {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(x, y, width, height);
  }

  /** ขีดหรือแถบเอียง box คือกรอบหลังเอียงแล้ว */
  private slant({ x, y, right, bottom, width, height }: DOMRect, color: string): void {
    const lean = height * SLANT;
    if (width <= lean) return;
    const { ctx } = this;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x + lean, y);
    ctx.lineTo(right, y);
    ctx.lineTo(right - lean, bottom);
    ctx.lineTo(x, bottom);
    ctx.fill();
  }

  private icon(svg: SVGElement): void {
    const { x, y, width } = svg.getBoundingClientRect();
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(width / 24, width / 24);
    ctx.fillStyle = ctx.strokeStyle = getComputedStyle(svg).color;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    for (const path of svg.querySelectorAll('path')) {
      const shape = new Path2D(path.getAttribute('d')!);
      ctx.fill(shape);
      ctx.stroke(shape);
    }
    ctx.restore();
  }

  /** ตัวหนังสือตรงตำแหน่งเดียวกับบนจอ trim: ชื่อยาวเกินช่องให้ตัด */
  private write(el: Element, trim = false): void {
    const node = el.firstChild;
    if (!(node instanceof Text) || node.data === '') return;
    const { ctx } = this;
    const css = getComputedStyle(el);
    ctx.save();
    if (trim) {
      const { x, y, width, height } = el.getBoundingClientRect();
      ctx.beginPath();
      ctx.rect(x, y, width, height);
      ctx.clip();
    }
    ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    ctx.fillStyle = css.color;
    for (const [text, box] of linesOf(node)) {
      const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ctx.measureText(text);
      ctx.fillText(text, box.x, box.y + (box.height - up - down) / 2 + up);
    }
    ctx.restore();
  }
}

/** ข้อความแต่ละบรรทัดตามที่เบราว์เซอร์ตัดจริง */
function linesOf(node: Text): [text: string, box: DOMRect][] {
  const range = document.createRange();
  range.selectNodeContents(node);
  if (range.getClientRects().length <= 1) return [[node.data, range.getBoundingClientRect()]];
  const lines: [string, DOMRect][] = [];
  for (let i = 0; i < node.length; i++) {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const box = range.getBoundingClientRect();
    const line = lines.at(-1);
    if (line && Math.abs(line[1].y - box.y) < 2) line[0] += node.data[i];
    else lines.push([node.data[i]!, box]);
  }
  return lines;
}
