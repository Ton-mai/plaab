import { CONFIG } from '../config';
import { levelOf, rankOf, share, type Career } from '../core/career';
import { lookLevel, lookName, REWARDS } from '../core/looks';
import { ICONS } from './art';
import { lookPicture } from './look-picture';
import { insignia, number, xpBar } from './rank';
import { on, screen } from './screens';

/** หน้าสถิติของเครื่องนี้ */
export function careerScreen(career: Career, onBack: () => void): HTMLElement {
  const { level, rank, into, need } = levelOf(career.xp);
  const { rounds, wins, kills, outs, shots, hits, heads, damage, runs, bestScore, bestWave, drones } = career;
  // ของที่จะได้ต่อไป ได้ครบแล้วโชว์ชิ้นท้าย ๆ
  const ahead = REWARDS.filter((look) => lookLevel(look) > level).slice(0, 4);
  const shown = ahead.length === 4 ? ahead : REWARDS.slice(-4);
  const next = CONFIG.career.ranks.find(([from]) => from > level);
  const stat = (label: string, value: string, note = '') => `<div><dt>${label}</dt><dd>${value}${note ? `<small>${note}</small>` : ''}</dd></div>`;
  const group = (title: string, stats: string[]) => `<section><h2>${title}</h2><dl>${stats.join('')}</dl></section>`;
  const el = screen(
    'career',
    `<header class="modes-head">
       <button class="round-button" data-id="back" type="button" aria-label="กลับ">${ICONS.back}</button>
       <h1>สถิติของคุณ</h1>
     </header>
     <div class="career">
       <section class="panel rank-card">
         ${insignia(level)}
         <p class="rank"><strong>${rank}</strong><span>เลเวล ${level}</span></p>
         <div class="rank-xp">${xpBar(into / need, into / need)}
           <p><b>${level === CONFIG.career.maxLevel ? 'เลเวลสูงสุดแล้ว' : `อีก ${number(need - into)} XP ถึงเลเวล ${level + 1}`}</b>${next ? `<span>เลเวล ${next[0]} ได้ยศ${rankOf(next[0])}</span>` : ''}</p></div>
         <ul class="unlocks">${shown
           .map((look) => `<li class="${look.kind}${level >= lookLevel(look) ? ' got' : ''}"><img src="${lookPicture(look)}" alt="" /><b>${lookName(look)}</b><span>${level >= lookLevel(look) ? 'ได้แล้ว' : `เลเวล ${lookLevel(look)}`}</span></li>`)
           .join('')}</ul>
       </section>
       <div class="panel records">
         ${group('ห้องเพื่อน', [stat('เล่น', number(rounds), 'เกม'), stat('ชนะ', number(wins), rounds ? share(wins, rounds) : ''), stat('เก็บได้', number(kills)), stat('โดนเก็บ', number(outs))])}
         ${group('โดรนบุก', [stat('แต้มสูงสุด', number(bestScore)), stat('ผ่านด่าน', number(bestWave)), stat('ยิงตก', number(drones), 'ลำ'), stat('เล่น', number(runs), 'ครั้ง')])}
         ${group('ฝีมือยิง', [stat('แม่น', share(hits, shots)), stat('เข้าหัวหรือตา', share(heads, hits)), stat('ยิงไป', number(shots), 'นัด'), stat('ดาเมจรวม', number(damage))])}
       </div>
     </div>`,
  );
  on(el, 'back', onBack);
  return el;
}
