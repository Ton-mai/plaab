import { CONFIG } from '../config';

/** สัดส่วนของแต่ละสีบนเสื้อ รวมกันได้ 1 */
export type Look = Float32Array;

/** สีแบ่ง 12 เฉด เฉดละอ่อนและสด ตามด้วยดำ เทา ขาว */
const HUES = 12;
const GREYS = [0.12, 0.5, 0.88] as const;
export const BINS = HUES * 2 + GREYS.length;

/** h 0-360, s และ v 0-1 */
export function rgbToHsv(r: number, g: number, b: number): [h: number, s: number, v: number] {
  const max = Math.max(r, g, b);
  const range = max - Math.min(r, g, b);
  if (range === 0) return [0, 0, max / 255];
  let h: number;
  if (max === r) h = ((g - b) / range + 6) % 6;
  else if (max === g) h = (b - r) / range + 2;
  else h = (r - g) / range + 4;
  return [h * 60, range / max, max / 255];
}

/**
 * สร้าง histogram แบบ HSV จากพิกเซล RGBA คืน null ถ้าส่วนที่อยู่ในภาพน้อยเกินไป
 * ความสว่างไม่มีผลกับสีสด (เสื้อแดงในเงากับกลางแดดอยู่ช่องเดียวกัน) ใช้แยกแค่ดำ เทา ขาว
 * ทุกพิกเซลกระจายลงช่องข้างเคียง สีเพี้ยนเล็กน้อยจึงไม่กระโดดข้ามช่อง
 */
export function readLook(rgba: ArrayLike<number>, cfg: typeof CONFIG.identity = CONFIG.identity): Look | null {
  const look = new Float32Array(BINS);
  let count = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3]! < 200) continue;
    count += 1;
    const [h, s, v] = rgbToHsv(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!);
    const colour = ramp(s, cfg.colourSaturation) * ramp(v, cfg.colourValue);

    if (colour > 0) {
      const at = h / (360 / HUES);
      const low = Math.floor(at);
      const part = at - low;
      const vivid = ramp(s, [0.4, 0.75]);
      // เกลี่ย 1-2-1 รอบเฉด
      const spread = [(1 - part) / 4, (2 - part) / 4, (1 + part) / 4, part / 4];
      spread.forEach((w, k) => {
        const hue = (low + k - 1 + HUES) % HUES;
        look[hue]! += colour * w * (1 - vivid);
        look[HUES + hue]! += colour * w * vivid;
      });
    }
    if (colour < 1) {
      const [dark, middle, light] = GREYS;
      const upper = v >= middle;
      const part = upper ? ramp(v, [middle, light]) : ramp(v, [dark, middle]);
      const base = HUES * 2 + (upper ? 1 : 0);
      look[base]! += (1 - colour) * (1 - part);
      look[base + 1]! += (1 - colour) * part;
    }
  }
  if (count === 0 || count < (rgba.length / 4) * cfg.minCoverage) return null;
  return look.map((v) => v / count);
}

/** ความเหมือนแบบ Bhattacharyya 0 คือคนละสี 1 คือเหมือนกัน */
export function lookSimilarity(a: Look, b: Look): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.sqrt(a[i]! * b[i]!);
  return Math.min(1, sum);
}

/** ค่อย ๆ ปรับสีที่จำไว้เข้าหาเฟรมใหม่ */
export function blendLooks(from: Look | null, to: Look | null, weight: number): Look | null {
  if (!from || !to) return to ?? from;
  return from.map((v, i) => v + (to[i]! - v) * weight);
}

// ---- ส่งข้าม worker เป็นตัวเลขล้วน คนที่อ่านสีไม่ได้เป็นศูนย์ทั้งแถว ----

export function encodeLooks(looks: readonly (Look | null)[]): Float32Array<ArrayBuffer> {
  const data = new Float32Array(looks.length * BINS);
  looks.forEach((look, i) => look && data.set(look, i * BINS));
  return data;
}

export function decodeLooks(data: Float32Array): (Look | null)[] {
  return Array.from({ length: data.length / BINS }, (_, i) => {
    const look = data.slice(i * BINS, (i + 1) * BINS);
    return look.some((v) => v > 0) ? look : null;
  });
}

function ramp(value: number, [from, to]: readonly [number, number]): number {
  return Math.max(0, Math.min(1, (value - from) / (to - from)));
}
