import { CONFIG } from '../config';
import type { Point } from '../core/geometry';
import type { EffectId } from '../core/looks';
import { EFFECT_LOOKS, glowOf, zigzag } from '../fx/effects';

/** กระสุนลงที่ไหน คนจริงอยู่ในภาพ จึงมีแค่ประกายกับฝุ่น ไม่มีเลือด down คือนัดที่เก็บได้ */
export type ImpactKind = 'body' | 'head' | 'wall' | 'laser' | 'down';
export const IMPACT_KINDS: readonly ImpactKind[] = ['body', 'head', 'wall', 'laser', 'down'];

interface Look {
  sparks: number;
  dust: number;
  /** สีฝุ่น r g b */
  tint: string;
  dustAlpha: number;
  size: number;
  /** อยู่นานกี่เท่า */
  slow: number;
}

const LOOKS: Readonly<Record<ImpactKind, Look>> = {
  body: { sparks: 9, dust: 5, tint: '222 214 204', dustAlpha: 0.42, size: 1, slow: 1 },
  head: { sparks: 16, dust: 3, tint: '226 226 226', dustAlpha: 0.3, size: 1.1, slow: 1 },
  wall: { sparks: 6, dust: 7, tint: '176 168 156', dustAlpha: 0.5, size: 0.85, slow: 1 },
  laser: { sparks: 13, dust: 3, tint: '196 188 184', dustAlpha: 0.32, size: 1, slow: 1 },
  down: { sparks: 26, dust: 7, tint: '226 222 216', dustAlpha: 0.38, size: 1.75, slow: 1.7 },
};

/** นิสัยของเศษที่กระเด็น: แรงดึงลง (ลบคือลอยขึ้น) อยู่นานกี่เท่า และจำนวนเทียบกับประกายไฟ */
const BITS: Readonly<Record<EffectId, { fall: number; slow: number; many: number }>> = {
  spark: { fall: 260, slow: 1, many: 1 },
  flame: { fall: -110, slow: 1.35, many: 0.9 },
  volt: { fall: 40, slow: 1.05, many: 0.6 },
  frost: { fall: 430, slow: 1.4, many: 0.8 },
  plasma: { fall: 60, slow: 1.2, many: 0.65 },
};

/** ประกาย ฝุ่น และของเฉพาะเอฟเฟกต์หนึ่งจุด สุ่มรูปร่างครั้งเดียวตอนเกิด */
export class Impact {
  private readonly look: Look;
  private readonly ms: number;
  private readonly sparks: { angle: number; speed: number; life: number; width: number }[];
  private readonly dust: { x: number; y: number; r: number; rise: number }[];
  /** สายฟ้าแตกแขนงหลายชุด สลับกันเหมือนกระพริบ */
  private readonly arcs: { angle: number; long: number; path: [number, number][] }[][] = [];

  constructor(
    private readonly at: Point,
    kind: ImpactKind,
    /** เริ่มเมื่อกระสุนไปถึง */
    private readonly bornAt: number,
    /** ซูมแล้วจุดโดนใหญ่ขึ้นตาม */
    private readonly scale: number,
    private readonly effect: EffectId = 'spark',
    /** สัดส่วนประกาย เครื่องช้าใช้น้อยลง */
    detail = 1,
  ) {
    this.look = LOOKS[kind];
    const { slow, many } = BITS[effect];
    this.ms = CONFIG.fx.impactMs * slow * this.look.slow;
    this.sparks = Array.from({ length: Math.ceil(this.look.sparks * many * detail) }, () => ({
      // กระเด็นขึ้นมากกว่าลง
      angle: -Math.PI / 2 + (Math.random() - 0.5) * 4.6,
      speed: 90 + Math.random() ** 2 * 330,
      life: 0.35 + Math.random() * 0.5,
      width: 1 + Math.random() * 1.3,
    }));
    this.dust = Array.from({ length: Math.ceil(this.look.dust * detail) }, () => ({ x: (Math.random() - 0.5) * 26, y: (Math.random() - 0.6) * 20, r: 11 + Math.random() * 13, rise: 10 + Math.random() * 26 }));
    if (effect === 'volt') {
      const branches = kind === 'down' ? 9 : 5;
      this.arcs = Array.from({ length: 3 }, () => {
        const turn = Math.random() * 7;
        return Array.from({ length: branches }, (_, i) => ({ angle: turn + ((i + Math.random() * 0.7) / branches) * Math.PI * 2, long: 34 + Math.random() * 38, path: zigzag(6, 0.2) }));
      });
    }
  }

  done(now: number): boolean {
    return now - this.bornAt >= this.ms;
  }

  draw(ctx: CanvasRenderingContext2D, now: number): void {
    const age = (now - this.bornAt) / this.ms;
    if (age < 0 || age >= 1) return;
    const { look, at, effect } = this;
    const { heat, mist, outer, core } = EFFECT_LOOKS[effect];
    const size = this.scale * look.size;
    const t = (age * this.ms) / 1000;
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.scale(size, size);

    const puff = glowOf(mist ?? look.tint);
    ctx.globalAlpha = look.dustAlpha * (1 - age) ** 1.4;
    for (const { x, y, r, rise } of this.dust) {
      const spread = 1 - (1 - age) ** 3;
      const [cx, cy, radius] = [x * (0.4 + spread * 1.5), y * (0.4 + spread * 1.3) - rise * age, r * (0.45 + spread * 1.25)];
      ctx.drawImage(puff, cx - radius, cy - radius, radius * 2, radius * 2);
    }

    ctx.globalCompositeOperation = 'lighter';
    const glow = (tint: string, x: number, y: number, r: number, alpha: number) => {
      if (alpha <= 0) return;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.drawImage(glowOf(tint), x - r, y - r, r * 2, r * 2);
    };
    if (effect === 'flame') {
      // ลูกไฟม้วนขึ้นแล้วกลายเป็นควัน
      for (const { x, y, r, rise } of this.dust) {
        const burn = 1 - age * 1.5;
        const [cx, cy] = [x * (0.35 + age * 1.2), y * 0.5 - (rise + 26) * age * 1.25];
        glow(outer, cx, cy, r * (0.75 + age * 1.1), burn * 0.95);
        glow(core, cx, cy + 3, r * (0.45 + age * 0.4), burn * 1.5 - 0.6);
      }
    }
    if (effect === 'plasma') {
      // วงคลื่นสองชั้น วงนอกบางและเร็วกว่า
      const wave = 1 - (1 - age) ** 2.4;
      glow(outer, 0, 0, 20 + 34 * wave, 0.6 * (1 - age * 1.6));
      for (const [reach, width, tint] of [[60, 5, outer], [36, 7, outer], [60, 1.6, core]] as const) {
        ctx.globalAlpha = (1 - age) ** 1.3;
        ctx.strokeStyle = `rgb(${tint})`;
        ctx.lineWidth = width * (1 - age) + 0.4;
        ctx.beginPath();
        ctx.arc(0, 0, 5 + reach * wave, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (effect === 'volt' && age < 0.8) {
      const shape = this.arcs[Math.floor(age * 9) % this.arcs.length]!;
      const path = new Path2D();
      const grow = 0.45 + Math.min(1, age * 5) * 0.55;
      for (const { angle, long, path: line } of shape) {
        const [c, s] = [Math.cos(angle) * long * grow, Math.sin(angle) * long * grow];
        line.forEach(([along, aside], i) => path[i ? 'lineTo' : 'moveTo'](c * along - s * aside, s * along + c * aside));
      }
      ctx.lineJoin = 'round';
      for (const [tint, width, alpha] of [[outer, 6, 0.5], [core, 1.6, 1]] as const) {
        ctx.globalAlpha = alpha * (1 - age / 0.8) ** 0.7;
        ctx.strokeStyle = `rgb(${tint})`;
        ctx.lineWidth = width;
        ctx.stroke(path);
      }
    }
    if (effect === 'frost' && age < 0.5) {
      // แฉกน้ำแข็งงอกออกจากจุดที่โดนแล้วแตก
      const grow = Math.min(1, age * 9);
      ctx.globalAlpha = 1 - age * 2;
      for (const [i, { angle, speed }] of this.sparks.slice(0, 7).entries()) {
        const [long, a] = [(20 + speed * 0.09) * grow, (i / 7) * Math.PI * 2 + angle * 0.12];
        const [c, s] = [Math.cos(a), Math.sin(a)];
        ctx.fillStyle = `rgb(${i % 2 ? outer : core})`;
        ctx.beginPath();
        ctx.moveTo(c * long, s * long);
        ctx.lineTo(-s * 4.5, c * 4.5);
        ctx.lineTo(s * 4.5, -c * 4.5);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    if (age < 0.22) {
      const flash = 1 - age / 0.22;
      const radius = 15 + 12 * flash;
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
      const [hot, warm, cool] = [heat[4]!, heat[2]!, heat[1]!];
      g.addColorStop(0, `rgb(${hot[1]} ${hot[2]} ${hot[3]} / ${flash})`);
      g.addColorStop(0.3, `rgb(${warm[1]} ${warm[2]} ${warm[3]} / ${flash * 0.75})`);
      g.addColorStop(1, `rgb(${cool[1]} ${cool[2]} ${cool[3]} / 0)`);
      ctx.fillStyle = g;
      ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    }

    const { fall } = BITS[effect];
    // น้ำแข็งเป็นของแข็ง ไม่เรืองแสง
    if (effect === 'frost') ctx.globalCompositeOperation = 'source-over';
    ctx.lineCap = 'round';
    for (const { angle, speed, life, width } of this.sparks) {
      const left = 1 - age / life;
      if (left <= 0) continue;
      // พุ่งเร็วแล้วช้าลงเพราะอากาศ และตกตามแรงโน้มถ่วง
      const point = (at: number) => {
        const far = (speed * (1 - Math.exp(-5 * at))) / 5;
        return [Math.cos(angle) * far, Math.sin(angle) * far + fall * at * at] as const;
      };
      if (effect === 'plasma') {
        const [x, y] = point(t);
        glow(outer, x, y, 7 * width * left + 2, left * 1.4);
        glow(core, x, y, 3 * width * left + 1, left * 1.6);
        continue;
      }
      if (effect === 'frost') {
        const [x, y] = point(t);
        const [r, spin] = [(3 + width * 2.6) * (0.5 + left * 0.5), angle * 3 + t * speed * 0.05];
        ctx.globalAlpha = Math.min(1, left * 2.2);
        for (const [tint, from] of [[outer, 2.2], [core, -2.2]] as const) {
          ctx.fillStyle = `rgb(${tint})`;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(spin) * r, y + Math.sin(spin) * r);
          ctx.lineTo(x + Math.cos(spin + from) * r * 0.62, y + Math.sin(spin + from) * r * 0.62);
          ctx.lineTo(x - Math.cos(spin) * r * 0.7, y - Math.sin(spin) * r * 0.7);
          ctx.fill();
        }
        continue;
      }
      ctx.globalAlpha = 1;
      ctx.strokeStyle = effect === 'spark' ? (left > 0.55 ? `rgb(255 236 190 / ${left})` : `rgb(255 140 48 / ${left * 1.5})`) : `rgb(${left > 0.55 ? core : outer} / ${Math.min(1, left * 1.4)})`;
      ctx.lineWidth = width * (0.4 + left * 0.6);
      ctx.beginPath();
      ctx.moveTo(...point(Math.max(0, t - 0.028)));
      ctx.lineTo(...point(t));
      ctx.stroke();
    }
    ctx.restore();
  }
}
