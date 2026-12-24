import { CONFIG } from '../config';
import { centerCrop, contains, union, type Rect, type Size } from './geometry';
import type { Hitbox } from './hitbox';

export interface Known {
  box: Hitbox;
  /** ไม่เห็นมานานเท่านี้ */
  ageMs: number;
}

export interface Look {
  frame: Size;
  /** 1 คือไม่ได้กดเล็ง */
  zoom: number;
  people: readonly Known[];
  /** เป้าทับใครอยู่แล้ว */
  onTarget: boolean;
  /** ตรวจจับห่างกันเกินกว่าจะแบ่งรอบไปหาคนใหม่ */
  slow: boolean;
}

/**
 * เลือกว่าจะตรวจส่วนไหนของภาพ
 * โมเดลย่อทุกภาพเหลือ 224 พิกเซล คนไกลในภาพเต็มจึงเล็กจนมองไม่เห็น
 * สลับดูทั้งภาพ กับส่องเฉพาะคนที่รู้จักแล้ว หรือกลางจอถ้ายังไม่มีใครตรงเป้า
 */
export class Scanner {
  private pass = 0;
  private scans = 0;

  constructor(private readonly cfg: typeof CONFIG.scan = CONFIG.scan) {}

  next({ frame, zoom, people, onTarget, slow }: Look): Rect {
    const view = centerCrop(frame, zoom);
    const turn = this.pass++ % 3;
    if (turn === 0) return view;
    const focus = this.focus(people, view);
    if (focus && (turn === 1 || onTarget || slow)) return focus;
    // คนเต็มห้องจนส่องรวมไม่ได้ ยังต้องส่องกลางจอ คนที่เล็งอยู่อาจตัวเล็กอยู่ข้างหลัง
    return slow || (onTarget && people.length < 2) ? view : this.centre(view);
  }

  /** กรอบที่ครอบทุกคนที่รู้จัก null ถ้ากว้างจนดูทั้งภาพดีกว่า */
  private focus(people: readonly Known[], view: Rect): Rect | null {
    let all: Rect | null = null;
    for (const { box, ageMs } of people) {
      if (!contains(view, box.center)) continue;
      const pad = box.size * this.cfg.padBody + view.width * (this.cfg.pad + (this.cfg.padPerSecond * ageMs) / 1000);
      const whole = box.head && box.body ? union(box.head, box.body) : (box.body ?? box.head);
      if (!whole) continue;
      const roomy = { x: whole.x - pad, y: whole.y - pad, width: whole.width + pad * 2, height: whole.height + pad * 2 };
      all = all ? union(all, roomy) : roomy;
    }
    if (!all) return null;
    const x = Math.max(view.x, all.x);
    const y = Math.max(view.y, all.y);
    const rect = {
      x,
      y,
      width: Math.min(view.x + view.width, all.x + all.width) - x,
      height: Math.min(view.y + view.height, all.y + all.height) - y,
    };
    return Math.max(rect.width, rect.height) < view.width * this.cfg.focusBelow ? rect : null;
  }

  /** สี่เหลี่ยมจัตุรัสกลางจอ สลับกว้างกับแคบ */
  private centre(view: Rect): Rect {
    const { squares } = this.cfg;
    const side = view.height * squares[this.scans++ % squares.length]!;
    return { x: view.x + (view.width - side) / 2, y: view.y + (view.height - side) / 2, width: side, height: side };
  }
}
