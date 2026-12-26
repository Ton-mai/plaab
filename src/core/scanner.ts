import { CONFIG } from '../config';
import { centerCrop, contains, overlap, type Rect, type Size } from './geometry';

/** find: หาว่าคนอยู่ตรงไหน เร็วและเห็นแม้โผล่มาแค่บางส่วน pose: ดูท่าทางของคนที่หาเจอแล้ว */
export type Job = 'find' | 'pose';

export interface Known {
  box: Rect;
  /** ดูท่าทางครั้งล่าสุดผ่านมานานเท่านี้ */
  lookAgeMs: number;
}

export interface Scene {
  frame: Size;
  /** 1 คือไม่ได้กดเล็ง */
  zoom: number;
  people: readonly Known[];
  /** เป้าทับใครอยู่แล้ว */
  onTarget: boolean;
  /** ตรวจจับห่างกันเกินกว่าจะแบ่งรอบไปหาคนใหม่ */
  slow: boolean;
  /** ดูท่าทางคนเดิมซ้ำทุกเท่านี้ */
  lookEveryMs: number;
}

export interface Plan {
  job: Job;
  region: Rect;
}

/**
 * เลือกว่ารอบนี้จะใช้โมเดลไหน กับส่วนไหนของภาพ
 * หาคนสลับกับดูท่าทางทีละคน ภาพที่ตัดมาพอดีตัวอ่านท่าได้แม่นกว่าทั้งภาพมาก
 */
export class Scanner {
  private finds = 0;
  /** หาคนไปแล้วตั้งแต่ดูท่าทางครั้งก่อน */
  private found = false;

  constructor(private readonly cfg: typeof CONFIG.scan = CONFIG.scan) {}

  next(scene: Scene): Plan {
    const view = centerCrop(scene.frame, scene.zoom);
    const subject = this.subject(scene, view);
    if (subject && this.found) {
      this.found = false;
      return { job: 'pose', region: subject };
    }
    this.found = true;
    return { job: 'find', region: this.where(scene, view) };
  }

  /** ใครควรถูกดูท่าทาง: คนที่ไม่ได้ดูนานสุด โดยคนที่อยู่กลางจอสำคัญกว่า */
  private subject({ people, lookEveryMs, slow }: Scene, view: Rect): Rect | null {
    const centre = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
    let best: { box: Rect; worth: number } | null = null;
    for (const { box, lookAgeMs } of people) {
      if (lookAgeMs < lookEveryMs || !contains(view, { x: box.x + box.width / 2, y: box.y + Math.min(box.height, view.height) / 2 })) continue;
      const aside = Math.abs(box.x + box.width / 2 - centre.x) / view.width;
      const worth = Math.min(lookAgeMs, this.cfg.oldLookMs) * (1 - aside);
      if (!best || worth > best.worth) best = { box, worth };
    }
    if (!best) return null;
    // เครื่องช้ากว่าจะวนครบทุกคนก็ลืมคนแรกแล้ว ดูพร้อมกันได้หลักฐานเร็วกว่า
    const { x, y, width, height } = slow ? people.map((p) => p.box).reduce(around) : best.box;
    const pad = Math.max(width, height) * this.cfg.lookPad;
    return overlap({ x: x - pad, y: y - pad, width: width + pad * 2, height: height + pad * 2 }, view);
  }

  /** ทั้งภาพสลับกับกลางจอ คนไกลในภาพเต็มเล็กจนโมเดลมองไม่เห็น */
  private where({ onTarget, people, slow }: Scene, view: Rect): Rect {
    const { squares, bigTarget } = this.cfg;
    const turn = this.finds++;
    // คนที่เล็งอยู่ตัวใหญ่พอแล้ว ดูทั้งภาพจะได้เห็นคนข้าง ๆ ด้วย
    const big = onTarget && people.some((p) => p.box.height > view.height * bigTarget);
    if (turn % 2 === 0 || slow || big) return view;
    const side = view.height * squares[((turn - 1) / 2) % squares.length]!;
    return { x: view.x + (view.width - side) / 2, y: view.y + (view.height - side) / 2, width: side, height: side };
  }
}

/** กรอบเล็กสุดที่ครอบทั้งสอง */
function around(a: Rect, b: Rect): Rect {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}
