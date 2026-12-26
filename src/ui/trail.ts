import { CONFIG } from '../config';
import type { Point } from '../core/geometry';
import type { EffectId } from '../core/looks';
import { EFFECT_LOOKS, glowOf, zigzag } from '../fx/effects';

/** กระสุนถึงเป้าหลังยิงเท่านี้ เท่ากันทุกเอฟเฟกต์ */
const FLIGHT_MS = CONFIG.fx.beamMs * 0.59;
const clamp = (value: number) => Math.max(0, Math.min(1, value));

/** ทางกระสุนหนึ่งนัด จากปากกระบอกเข้าเป้า ใกล้หนา ไกลเรียว */
export class Trail {
  /** ปืนสะบัดหลังกระสุนออกไปแล้ว ร่องรอยที่ลอยค้างต้องไม่สะบัดตาม */
  private from: Point | null = null;
  private readonly bits: { along: number; aside: number; size: number; drift: number; turn: number }[];
  private readonly bolts: [number, number][][];

  constructor(
    private readonly effect: EffectId,
    /** ปืนเลเซอร์เป็นลำแสงเต็มเส้นทันที */
    private readonly beam: boolean,
    private readonly bornAt: number,
    detail = 1,
  ) {
    const count = { spark: 0, flame: 10, volt: 0, frost: 12, plasma: 4 }[effect];
    this.bits = Array.from({ length: Math.ceil(count * detail) }, (_, i) => ({
      along: (i + 0.3 + Math.random() * 0.5) / Math.ceil(count * detail), aside: Math.random() * 2 - 1, size: 0.6 + Math.random() * 0.7, drift: Math.random(), turn: Math.random() * 3,
    }));
    this.bolts = effect === 'volt' ? Array.from({ length: 6 }, () => zigzag(11, 1)) : [];
  }

  done(now: number): boolean {
    return now - this.bornAt >= EFFECT_LOOKS[this.effect].trailMs;
  }

  /** ปืนที่ยิงเร็ว ๆ มีหลายเส้นซ้อนกัน เส้นใหม่ทำให้เส้นเก่าจางเร็วขึ้น */
  draw(ctx: CanvasRenderingContext2D, muzzle: Point, to: Point, now: number): void {
    const ms = now - this.bornAt;
    const { trailMs, outer, core } = EFFECT_LOOKS[this.effect];
    if (ms < 0 || ms >= trailMs) return;
    if (!this.from || ms < FLIGHT_MS) this.from = muzzle;
    const { from } = this;
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const length = Math.hypot(dx, dy) || 1;
    const [nx, ny] = [-dy / length, dx / length];
    /** จุดบนทางกระสุน เลื่อนออกข้างกี่พิกเซล */
    const at = (along: number, aside = 0): Point => ({ x: from.x + dx * along + nx * aside, y: from.y + dy * along + ny * aside });
    const head = this.beam ? 1 : clamp(ms / FLIGHT_MS);
    const left = 1 - ms / trailMs;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (this.beam) this.drawBeam(ctx, from, to, clamp(1 - ms / Math.max(CONFIG.fx.beamMs, trailMs * 0.55)));
    else {
      const tail = clamp(ms / FLIGHT_MS - 0.45);
      const wide = { spark: 1, flame: 1.5, volt: 0.55, frost: 0.9, plasma: 1.3 }[this.effect];
      if (tail < 1) {
        const [a, b] = [at(tail), at(head)];
        for (const [near, tint, alpha] of [[5.5, outer, 0.4], [1.9, core, 0.95]] as const) {
          const [wa, wb] = [near * wide * (1 - tail * 0.85), near * wide * (1 - head * 0.85)];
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
      }
    }

    const glow = (tint: string, p: Point, r: number, alpha: number) => {
      ctx.globalAlpha = clamp(alpha);
      ctx.drawImage(glowOf(tint), p.x - r, p.y - r, r * 2, r * 2);
    };
    if (this.effect === 'flame') {
      for (const { along, aside, size, drift } of this.bits) {
        if (along > head) continue;
        // ลอยขึ้นและดับจากปลายมาหาปืน
        const age = clamp((ms - along * FLIGHT_MS) / (trailMs * (0.45 + drift * 0.5)));
        const p = at(along, aside * 5 * (1 - along * 0.7));
        const r = (15 - along * 9) * size * (0.5 + age * 0.9);
        glow(outer, { x: p.x, y: p.y - 26 * age * age * size }, r, 0.8 * (1 - age));
        glow(core, { x: p.x, y: p.y - 26 * age * age * size }, r * 0.45, 0.9 * (1 - age * 1.7));
      }
    }
    if (this.effect === 'volt') {
      // เปลี่ยนรูปทุกไม่กี่เฟรม ดูเป็นไฟกระพริบวิ่ง
      const phase = Math.floor(ms / 32);
      for (const [strand, amp] of [[phase, 11], [phase + 3, 19]] as const) {
        const path = new Path2D();
        for (const [along, aside] of this.bolts[strand % this.bolts.length]!) {
          if (along > head) break;
          const p = at(along, aside * amp * (1 - along * 0.6));
          path.lineTo(p.x, p.y);
        }
        ctx.lineJoin = 'round';
        for (const [tint, width, alpha] of [[outer, 7, 0.45], [core, 1.8, 1]] as const) {
          ctx.globalAlpha = alpha * left * (amp > 11 ? 0.6 : 1);
          ctx.strokeStyle = `rgb(${tint})`;
          ctx.lineWidth = width;
          ctx.stroke(path);
        }
      }
    }
    if (this.effect === 'frost') {
      for (const { along, aside, size, drift, turn } of this.bits) {
        if (along > head) continue;
        const age = clamp((ms - along * FLIGHT_MS) / (trailMs * (0.6 + drift * 0.35)));
        const p = at(along, aside * (4 + 12 * age) * (1 - along * 0.6));
        const r = (8.5 - along * 5) * size * (1 - age * 0.4);
        const y = p.y + 20 * age * age;
        // เกล็ดน้ำแข็งพลิกรับแสง
        const thin = 0.2 + 0.5 * Math.abs(Math.cos(turn + age * 6));
        ctx.globalAlpha = (1 - age) ** 0.7;
        ctx.fillStyle = `rgb(${drift > 0.5 ? core : outer})`;
        ctx.beginPath();
        ctx.moveTo(p.x, y - r);
        ctx.lineTo(p.x + r * thin, y);
        ctx.lineTo(p.x, y + r);
        ctx.lineTo(p.x - r * thin, y);
        ctx.fill();
      }
      if (ms < trailMs * 0.5) glow(outer, at(head), 14, 0.5 * left);
    }
    if (this.effect === 'plasma') {
      if (head < 1) {
        glow(outer, at(head), 30 - head * 14, 0.9);
        glow(core, at(head), 13 - head * 5, 1);
      }
      // วงคลื่นตั้งฉากกับทางกระสุน ขยายแล้วหาย
      const lean = Math.atan2(dy, dx);
      for (const { along } of this.bits) {
        if (along > head) continue;
        const age = clamp((ms - along * FLIGHT_MS) / (trailMs * 0.75));
        const [p, r] = [at(along), (7 + 25 * Math.sqrt(age)) * (1 - along * 0.62)];
        ctx.globalAlpha = 0.85 * (1 - age);
        ctx.strokeStyle = `rgb(${outer})`;
        ctx.lineWidth = 4 * (1 - age) + 0.6;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, r * 0.42, r, lean, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawBeam(ctx: CanvasRenderingContext2D, from: Point, to: Point, strength: number): void {
    const { outer, core } = EFFECT_LOOKS[this.effect];
    ctx.lineCap = 'round';
    ctx.globalCompositeOperation = 'source-over';
    // ลำแสงปกติเป็นสีส้มของเกม
    const color = this.effect === 'spark' ? '255 83 20' : outer;
    for (const [tint, width, alpha] of [[color, 16, 0.35], [color, 7, 0.9], [this.effect === 'spark' ? '255 255 255' : core, 2.5, 1]] as const) {
      ctx.globalAlpha = alpha * strength;
      ctx.strokeStyle = `rgb(${tint})`;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'lighter';
  }
}
