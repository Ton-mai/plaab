import type { EffectId } from '../core/looks';

/** ความร้อน 0-1 เป็นสีเปลว */
export type Heat = readonly (readonly [at: number, r: number, g: number, b: number])[];

/** หน้าตาของเอฟเฟกต์ยิง สีเขียนเป็น "r g b" */
export interface EffectLook {
  heat: Heat;
  /** แสงที่ส่องปืนและภาพกล้องตอนไฟแลบ */
  light: string;
  smoke: string;
  /** สีนอกและแกนของทางกระสุน ใช้กับประกายด้วย */
  outer: string;
  core: string;
  /** ละอองตรงจุดที่โดน แทนสีฝุ่นปกติ */
  mist: string | null;
  /** ไฟปากกระบอกและทางกระสุนค้างอยู่นานแค่ไหน */
  flashMs: number;
  trailMs: number;
}

export const EFFECT_LOOKS: Readonly<Record<EffectId, EffectLook>> = {
  spark: {
    heat: [[0, 190, 62, 12], [0.22, 255, 118, 34], [0.45, 255, 186, 88], [0.68, 255, 232, 172], [0.88, 255, 250, 236], [1, 255, 255, 255]],
    light: '255 184 104', smoke: '255 255 255', outer: '255 110 30', core: '255 238 205', mist: null, flashMs: 70, trailMs: 90,
  },
  flame: {
    heat: [[0, 150, 16, 2], [0.2, 232, 52, 6], [0.42, 255, 112, 16], [0.66, 255, 186, 58], [0.88, 255, 240, 184], [1, 255, 255, 242]],
    light: '255 118 40', smoke: '92 84 80', outer: '255 74 8', core: '255 214 120', mist: '74 66 62', flashMs: 130, trailMs: 300,
  },
  volt: {
    heat: [[0, 34, 40, 190], [0.2, 58, 96, 255], [0.42, 112, 164, 255], [0.66, 190, 220, 255], [0.86, 240, 248, 255], [1, 255, 255, 255]],
    light: '120 160 255', smoke: '214 224 255', outer: '64 104 255', core: '226 238 255', mist: '150 172 232', flashMs: 95, trailMs: 190,
  },
  frost: {
    heat: [[0, 84, 150, 186], [0.2, 132, 208, 238], [0.42, 184, 234, 250], [0.66, 224, 247, 255], [0.88, 250, 254, 255], [1, 255, 255, 255]],
    light: '176 230 255', smoke: '206 238 255', outer: '118 206 244', core: '244 253 255', mist: '214 240 252', flashMs: 95, trailMs: 340,
  },
  plasma: {
    heat: [[0, 0, 120, 62], [0.2, 16, 214, 104], [0.42, 72, 255, 146], [0.66, 176, 255, 204], [0.88, 240, 255, 246], [1, 255, 255, 255]],
    light: '110 255 170', smoke: '196 255 222', outer: '22 230 112', core: '224 255 236', mist: '128 224 172', flashMs: 110, trailMs: 230,
  },
};

const glows = new Map<string, HTMLCanvasElement>();

/** ก้อนแสงหรือฝุ่นขอบนุ่ม วาดเก็บไว้ครั้งเดียวต่อสี ถูกกว่าไล่สีใหม่ทุกเฟรม */
export function glowOf(tint: string): HTMLCanvasElement {
  let glow = glows.get(tint);
  if (!glow) {
    glow = document.createElement('canvas');
    glow.width = glow.height = 64;
    const ctx = glow.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, `rgb(${tint})`);
    g.addColorStop(1, `rgb(${tint} / 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    glows.set(tint, glow);
  }
  return glow;
}

/** สายฟ้าหนึ่งเส้นจาก (0,0) ไป (1,0) หักไปมา ปลายสองข้างอยู่กับที่ */
export function zigzag(steps: number, wild: number): [along: number, aside: number][] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    return [i === 0 || i === steps ? t : t + (Math.random() - 0.5) * (0.7 / steps), (Math.random() - 0.5) * 2 * wild * Math.min(1, Math.sin(Math.PI * t) * 1.6)];
  });
}
