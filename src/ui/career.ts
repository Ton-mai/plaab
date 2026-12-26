import { CONFIG } from '../config';
import { levelOf, rankOf, share, skinLevel, type Career } from '../core/career';
import { settings, SKINS, type Skin } from '../settings';
import { ICONS } from './art';
import { gunPicture } from './gun-strip';
import { insignia, number, xpBar } from './rank';
import { on, screen } from './screens';

/** หน้าสถิติของเครื่องนี้ */
export function careerScreen(career: Career, onBack: () => void): HTMLElement {
  const { level, rank, into, need } = levelOf(career.xp);
  const { rounds, wins, kills, outs, shots, hits, heads, damage, runs, bestScore, bestWave, drones } = career;
  const skins = Object.keys(CONFIG.career.skins) as Skin[];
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
         <ul class="unlocks">${skins
           .map((skin) => `<li class="${level >= skinLevel(skin) ? 'got' : ''}"><img src="${gunPicture(settings.gun, skin)}" alt="" /><b>${SKINS[skin]}</b><span>${level >= skinLevel(skin) ? 'ได้แล้ว' : `เลเวล ${skinLevel(skin)}`}</span></li>`)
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
