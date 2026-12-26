import type { PlayerView, Snapshot } from '../core/match';
import { byScore } from '../core/rules';
import { TICKS } from './art';
import { SEATS, TEAMS } from './pictures';
import { on, screen } from './screens';

/** ผลของเกมในมุมของเรา */
export function verdict({ winners, rules, players }: Pick<Snapshot, 'winners' | 'rules' | 'players'>, me: number): string {
  if (!winners) return 'จบเกม';
  if (winners.length === 0) return 'เสมอ';
  if (winners.includes(me)) return rules.teams ? 'ทีมคุณชนะ!' : 'คุณชนะ!';
  const winner = players.find((p) => p.id === winners[0]);
  return `${winner ? (rules.teams ? TEAMS[winner.team].name : winner.name) : 'ผู้เล่น'} ชนะ`;
}

const cell = (text: string, tag: 'td' | 'th' = 'td') => Object.assign(document.createElement(tag), { textContent: text });

/** สรุปหลังจบเกม ค้างไว้จนกดกลับ หรือเจ้าของห้องเริ่มรอบใหม่ */
export function resultScreen(state: Snapshot, me: number, onLobby: () => void): HTMLElement {
  const { rules, teamKills, players } = state;
  const el = screen(
    'results',
    `<header class="results-head">
       <h1>${TICKS}<span></span></h1>
       ${rules.teams ? `<p class="team-score"><b>${TEAMS[0].name}</b><strong>${teamKills[0]}</strong><i>ต่อ</i><strong>${teamKills[1]}</strong><b>${TEAMS[1].name}</b></p>` : ''}
       <button class="main-button" data-id="lobby" type="button">กลับห้องรอ</button>
     </header>
     <section class="panel">
       <table>
         <thead><tr><th scope="col">ผู้เล่น</th>${rules.mode === 'bounty' ? '<th scope="col">แต้ม</th>' : ''}<th scope="col">เก็บได้</th><th scope="col">โดนเก็บ</th><th scope="col">ดาเมจ</th><th scope="col">แม่น</th><th scope="col">โดนหัว</th></tr></thead>
         <tbody></tbody>
       </table>
     </section>`,
  );
  el.querySelector('h1 span')!.textContent = verdict(state, me);
  on(el, 'lobby', onLobby);

  const name = (id: number) => players.find((p) => p.id === id)?.name ?? 'คนที่ออกไป';
  const row = (player: PlayerView) => {
    const { kills, outs, points, damage, shots, hits, heads, took } = player.score;
    const tr = document.createElement('tr');
    tr.classList.toggle('me', player.id === me);
    tr.style.setProperty('--seat', SEATS[rules.teams ? TEAMS[player.team].seat : players.indexOf(player) % SEATS.length]!.color);
    const who = cell('', 'th');
    who.scope = 'row';
    // ชื่อมาจากเครื่องอื่น ใส่เป็นข้อความเท่านั้น
    who.append(Object.assign(document.createElement('b'), { textContent: player.id === me ? `${player.name} (คุณ)` : player.name }));
    who.append(Object.assign(document.createElement('span'), { textContent: took.length ? `เก็บ ${took.map(([id, count]) => `${name(id)} ${count}`).join(', ')}` : 'ไม่ได้เก็บใคร' }));
    // ยังไม่ได้ยิงเลย ไม่มีความแม่น
    if (rules.mode === 'bounty') tr.append(cell(String(points)));
    tr.prepend(who);
    tr.append(cell(String(kills)), cell(String(outs)), cell(String(damage)), cell(shots ? `${Math.round((hits / shots) * 100)}%` : '-'), cell(String(heads)));
    return tr;
  };
  const winners = new Set(state.winners ?? []);
  el.querySelector('tbody')!.append(...[...players].sort((a, b) => Number(winners.has(b.id)) - Number(winners.has(a.id)) || byScore(a, b)).map(row));
  return el;
}
