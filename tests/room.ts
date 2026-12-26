import { expect } from 'vitest';
import { CONFIG } from '../src/config';
import { GUNS } from '../src/core/guns';
import { Match } from '../src/core/match';
import type { Rules, Team } from '../src/core/rules';
import type { SkillId } from '../src/core/skills';

export const MINUTE = 60_000;
let shot = 0;
/** เลขนัดไม่ซ้ำ */
export const shotId = () => ++shot;

/** ทุกคนถือสไนเปอร์ ยิงหัวสองนัดออก */
export function game(count: number, rules: Rules, teams: Team[] = [], skill?: SkillId) {
  const match = new Match();
  match.setRules(rules);
  const ids = Array.from({ length: count }, (_, i) => {
    const joined = match.join(`t${i}`, `คน${i}`, 0) as { id: number };
    match.setCompass(joined.id, true);
    match.setGun(joined.id, 'sniper');
    if (skill) match.setSkill(joined.id, skill);
    if (teams[i] !== undefined) match.setTeam(joined.id, teams[i]);
    return joined.id;
  });
  expect(match.start(0)).toBe(true);
  for (const id of ids) match.ready(id, 'loading', 0);
  match.tick(CONFIG.room.countdownMs);
  const view = (id: number, now: number) => match.snapshot(now).players.find((p) => p.id === id)!;
  /** ยิงหัวจนเลือดหมด คืนเวลานัดสุดท้าย */
  const knockOut = (by: number, target: number, from: number) => {
    let now = from;
    while (view(target, now).hp > 0) {
      const { cooldownMs, reloadMs } = GUNS[view(by, now).gun];
      now += cooldownMs;
      match.fire(by, shotId(), target, 'head', now);
      match.reload(by, now);
      now += reloadMs;
      if (now > from + MINUTE) throw new Error('ยิงไม่ลง');
    }
    return now;
  };
  return { match, ids, view, knockOut, t: CONFIG.room.countdownMs };
}
