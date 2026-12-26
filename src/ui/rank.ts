import { CONFIG } from '../config';
import { levelOf, newLooks, type Career } from '../core/career';
import { lookName } from '../core/looks';
import { lookPicture } from './look-picture';

export const number = (n: number) => n.toLocaleString('en-US');

/** เครื่องหมายยศ: ขีดเดียว บั้งหนึ่งถึงสาม แล้วเพิ่มหมุดด้านล่าง */
export function insignia(level: number): string {
  const step = CONFIG.career.ranks.findLastIndex(([from]) => level >= from);
  const [chevrons, studs] = [Math.min(3, step), Math.max(0, step - 3)];
  const top = 12 - chevrons * 2.4 - (studs ? 2.4 : 0);
  const marks = chevrons === 0
    ? '<path d="M7 12h10"/>'
    : Array.from({ length: chevrons }, (_, i) => `<path d="M6 ${top + i * 4.6 + 4.6}l6-4.4 6 4.4"/>`).join('');
  const pins = Array.from({ length: studs }, (_, i) => `<path class="stud" d="M${12 + (i - (studs - 1) / 2) * 4.4} ${top + chevrons * 4.6 + 1.2}l1.700 1.900-1.700 1.900-1.700-1.900z"/>`).join('');
  return `<svg class="insignia" viewBox="0 0 24 24" aria-hidden="true"><path class="plate" d="M5 1h14l4 4v13l-6 5H7l-6-5V5z"/>${marks}${pins}</svg>`;
}

/** แถบค่าประสบการณ์ เลื่อนจาก from ไป to (0-1) */
export const xpBar = (from: number, to: number) => `<span class="xp-bar" style="--from:${from};--to:${to}"><i></i></span>`;

/** ปุ่มเลเวลบนหน้าแรก */
export function levelChip(career: Career): string {
  const { level, rank, into, need } = levelOf(career.xp);
  return `${insignia(level)}<span><b>${rank}</b><small>เลเวล ${level}</small></span>${xpBar(into / need, into / need)}`;
}

/** แถบค่าประสบการณ์ที่เพิ่งได้ บนหน้าสรุปผล */
export function progressStrip(before: Career, after: Career): string {
  const [old, now] = [levelOf(before.xp), levelOf(after.xp)];
  const up = now.level > old.level;
  const gifts = newLooks(old.level, now.level);
  const promoted = now.rank !== old.rank;
  const news = [
    up ? `ขึ้นเลเวล ${now.level}${promoted ? ` ยศ${now.rank}` : ''}` : `เลเวล ${now.level} ${now.rank}`,
    ...(gifts.length ? [`ได้${gifts.map((look) => `${look.kind === 'skin' ? 'สกิน' : 'เอฟเฟกต์'}${lookName(look)}`).join(', ')}`] : []),
  ];
  return `<div class="progress${up ? ' up' : ''}">
    ${insignia(now.level)}
    <p><b>${news[0]}</b>${news[1] ? `<span>${news[1]}</span>` : ''}</p>
    ${gifts[0] ? `<img class="${gifts[0].kind}" src="${lookPicture(gifts[0])}" alt="" />` : ''}
    ${xpBar(up ? 0 : old.into / old.need, now.into / now.need)}
    <strong>+${number(after.xp - before.xp)}<small>XP</small></strong>
  </div>`;
}
