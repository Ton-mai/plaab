import type { EffectId, Look } from '../core/looks';
import { settings } from '../settings';
import { gunPicture } from './gun-strip';
import { Impact } from './impact';

const stills = new Map<EffectId, string>();

/** ภาพนิ่งของจุดที่โดน วาดด้วยโค้ดเดียวกับในเกม วางบนพื้นเข้ม */
export function effectPicture(effect: EffectId): string {
  if (!stills.has(effect)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 144;
    const ctx = canvas.getContext('2d')!;
    new Impact({ x: 72, y: effect === 'flame' ? 92 : 76 }, 'down', 0, 0.85, effect).draw(ctx, 105);
    stills.set(effect, canvas.toDataURL('image/webp', 0.9));
  }
  return stills.get(effect)!;
}

export const lookPicture = (look: Look): string => (look.kind === 'skin' ? gunPicture(settings.gun, look.id) : effectPicture(look.id));
