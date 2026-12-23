import { CONFIG } from '../config';
import { lookSimilarity, readLook, type Look } from './look';

/** สีเสื้อที่เลือกได้ในห้อง shades คือหน้าตาของสีนั้นในแสงต่าง ๆ สีแรกใช้แสดงบนปุ่ม */
export const SHIRTS = {
  black: { label: 'ดำ', shades: ['#1b1c20', '#34363b'] },
  white: { label: 'ขาว', shades: ['#f4f4f2', '#cbccce'] },
  grey: { label: 'เทา', shades: ['#8a8c8f', '#686a6d'] },
  cream: { label: 'ครีม', shades: ['#dcc49a', '#b89f78'] },
  brown: { label: 'น้ำตาล', shades: ['#7a5033', '#59402f'] },
  red: { label: 'แดง', shades: ['#c81f27', '#8a1a20'] },
  orange: { label: 'ส้ม', shades: ['#f0761a', '#c9641c'] },
  yellow: { label: 'เหลือง', shades: ['#f3cf2b', '#c9a92c'] },
  green: { label: 'เขียว', shades: ['#2f8f46', '#24583a'] },
  sky: { label: 'ฟ้า', shades: ['#62b4e6', '#4189b5'] },
  blue: { label: 'น้ำเงิน', shades: ['#24479e', '#22305c'] },
  purple: { label: 'ม่วง', shades: ['#7a44a6', '#57386f'] },
  pink: { label: 'ชมพู', shades: ['#f08fb2', '#d9578f'] },
} as const;

export type Shirt = keyof typeof SHIRTS;

export const isShirt = (value: unknown): value is Shirt => typeof value === 'string' && Object.hasOwn(SHIRTS, value);

const cache = new Map<Shirt, Look[]>();

export function shirtLooks(shirt: Shirt): Look[] {
  let looks = cache.get(shirt);
  if (!looks) {
    looks = SHIRTS[shirt].shades.map((hex) => {
      const n = parseInt(hex.slice(1), 16);
      return readLook([n >> 16, (n >> 8) & 255, n & 255, 255])!;
    });
    cache.set(shirt, looks);
  }
  return looks;
}

/** สองสีนี้กล้องแยกไม่ค่อยออก */
export function tooSimilar(a: Shirt, b: Shirt, limit: number = CONFIG.identity.tooSimilar): boolean {
  return shirtLooks(a).some((x) => shirtLooks(b).some((y) => lookSimilarity(x, y) >= limit));
}
