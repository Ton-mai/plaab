import { CONFIG } from '../config';
import type { Point } from '../core/geometry';

/** กระสุนลงที่ไหน คนจริงอยู่ในภาพ จึงมีแค่ประกายกับฝุ่น ไม่มีเลือด */
export type ImpactKind = 'body' | 'head' | 'wall' | 'laser';

interface Look {
  sparks: number;
  dust: number;
  /** สีฝุ่น r g b */
  tint: string;
  dustAlpha: number;
  size: number;
}

const LOOKS: Readonly<Record<ImpactKind, Look>> = {
  body: { sparks: 9, dust: 5, tint: '222 214 204', dustAlpha: 0.42, size: 1 },
  head: { sparks: 16, dust: 3, tint: '226 226 226', dustAlpha: 0.3, size: 1.1 },
  wall: { sparks: 6, dust: 7, tint: '176 168 156', dustAlpha: 0.5, size: 0.85 },
  laser: { sparks: 13, dust: 3, tint: '196 188 184', dustAlpha: 0.32, size: 1 },
};

const puffs = new Map<string, HTMLCanvasElement>();

/** ก้อนฝุ่นวาดเก็บไว้ครั้งเดียวต่อสี ถูกกว่าไล่สีใหม่ทุกเฟรม */
function puffOf(tint: string): HTMLCanvasElement {
  let puff = puffs.get(tint);
  if (!puff) {
    puff = document.createElement('canvas');
    puff.width = puff.height = 64;
    const ctx = puff.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, `rgb(${tint})`);
    g.addColorStop(1, `rgb(${tint} / 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    puffs.set(tint, puff);
  }
  return puff;
}

/** ประกายและฝุ่นหนึ่งจุด สุ่มรูปร่างครั้งเดียวตอนเกิด */
export class Impact {
  private readonly look: Look;
  private readonly sparks: { angle: number; speed: number; life: number; width: number }[];
  private readonly dust: { x: number; y: number; r: number; rise: number }[];

  constructor(
    private readonly at: Point,
    kind: ImpactKind,
    /** เริ่มเมื่อกระสุนไปถึง */
    private readonly bornAt: number,
    /** ซูมแล้วจุดโดนใหญ่ขึ้นตาม */
    private readonly scale: number,
    /** สัดส่วนประกาย เครื่องช้าใช้น้อยลง */
    detail = 1,
  ) {
    this.look = LOOKS[kind];
    this.sparks = Array.from({ length: Math.ceil(this.look.sparks * detail) }, () => ({
      // กระเด็นขึ้นมากกว่าลง
      angle: -Math.PI / 2 + (Math.random() - 0.5) * 4.6,
      speed: 90 + Math.random() ** 2 * 330,
      life: 0.35 + Math.random() * 0.5,
      width: 1 + Math.random() * 1.3,
    }));
    this.dust = Array.from({ length: Math.ceil(this.look.dust * detail) }, () => ({ x: (Math.random() - 0.5) * 26, y: (Math.random() - 0.6) * 20, r: 11 + Math.random() * 13, rise: 10 + Math.random() * 26 }));
  }

  done(now: number): boolean {
    return now - this.bornAt >= CONFIG.fx.impactMs;
  }

  draw(ctx: CanvasRenderingContext2D, now: number): void {
    const age = (now - this.bornAt) / CONFIG.fx.impactMs;
    if (age < 0 || age >= 1) return;
    const { look, at } = this;
    const size = this.scale * look.size;
    const t = (age * CONFIG.fx.impactMs) / 1000;
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.scale(size, size);

    const puff = puffOf(look.tint);
    ctx.globalAlpha = look.dustAlpha * (1 - age) ** 1.4;
    for (const { x, y, r, rise } of this.dust) {
      const spread = 1 - (1 - age) ** 3;
      const [cx, cy, radius] = [x * (0.4 + spread * 1.5), y * (0.4 + spread * 1.3) - rise * age, r * (0.45 + spread * 1.25)];
      ctx.drawImage(puff, cx - radius, cy - radius, radius * 2, radius * 2);
    }
    ctx.globalAlpha = 1;

    ctx.globalCompositeOperation = 'lighter';
    if (age < 0.22) {
      const heat = 1 - age / 0.22;
      const radius = 15 + 12 * heat;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
      g.addColorStop(0, `rgb(255 246 222 / ${heat})`);
      g.addColorStop(0.3, `rgb(255 176 84 / ${heat * 0.75})`);
      g.addColorStop(1, 'rgb(255 96 20 / 0)');
      ctx.fillStyle = g;
      ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    }
    ctx.lineCap = 'round';
    for (const { angle, speed, life, width } of this.sparks) {
      const left = 1 - age / life;
      if (left <= 0) continue;
      // พุ่งเร็วแล้วช้าลงเพราะอากาศ และตกตามแรงโน้มถ่วง
      const point = (at: number) => {
        const far = (speed * (1 - Math.exp(-5 * at))) / 5;
        return [Math.cos(angle) * far, Math.sin(angle) * far + 260 * at * at] as const;
      };
      ctx.strokeStyle = left > 0.55 ? `rgb(255 236 190 / ${left})` : `rgb(255 140 48 / ${left * 1.5})`;
      ctx.lineWidth = width * (0.4 + left * 0.6);
      ctx.beginPath();
      ctx.moveTo(...point(Math.max(0, t - 0.028)));
      ctx.lineTo(...point(t));
      ctx.stroke();
    }
    ctx.restore();
  }
}
