import { CONFIG } from '../src/config';
import { turnBetween } from '../src/core/geometry';
import { Recognizer, type Glimpse, type Sense, type Sighting } from '../src/core/recognizer';

/** สนามจำลอง: คนเดิน หัน และเล็งกันในห้อง เซนเซอร์มีความคลาดเคลื่อนแบบของจริง มุมในตัวเลือกเป็นองศา */
export interface ArenaOptions {
  players: number;
  seconds: number;
  seed: number;
  /** เข็มไหลต่อนาที */
  driftPerMinute: number;
  /** เข็มทิศเพี้ยนกี่องศา null คือไม่มี */
  compassError: number | null;
  /** อ่านทิศอกจากภาพเพี้ยน และกลับหน้าหลังบ่อยแค่ไหน */
  poseError: number;
  poseFlip: number;
  /** ถือเครื่องเบี้ยวจากอก */
  gripError: number;
  detect: number;
  /** มีคนนอกเดินอยู่ในห้องกี่คน */
  strangers: number;
  /** แต่ละรอบตรวจดูคนละส่วนของภาพแบบ Scanner: ทั้งภาพ เฉพาะคนที่รู้จัก แล้วกลางจอ คนไกลเห็นเฉพาะตอนส่อง */
  scan: boolean;
  use: { facing: boolean; mutual: boolean; walking: boolean; told: boolean; hands: boolean };
  /** นัดที่ยังไม่รู้ว่าใคร รอหลักฐานต่อได้กี่วินาที */
  wait: number;
  cfg?: Partial<Record<keyof typeof CONFIG.recognition, number>>;
}

export const TYPICAL: ArenaOptions = {
  players: 3, seconds: 120, seed: 1, driftPerMinute: 1.5, compassError: 20, poseError: 25, poseFlip: 0.06, gripError: 12, detect: 0.88, strangers: 0, wait: CONFIG.room.claimWaitMs / 1000, scan: false,
  use: { facing: true, mutual: true, walking: true, told: true, hands: true },
};

export interface Tally { right: number; unsure: number; wrong: number; strangerHit: number; strangerMissed: number }

const RAD = Math.PI / 180;
const STEP = 0.125;
const HALF_FOV = 33 * RAD;
/** ครึ่งมุมของจัตุรัสกลางจอ และระยะที่ภาพเต็มยังเห็นคน (เมตร) */
const CENTRE_FOV = 18 * RAD;
const FULL_RANGE = 4.5;

interface Body { x: number; z: number; yaw: number; goal: [number, number]; walk: boolean; until: number; mode: 'aim' | 'run' | 'down'; target: number; grip: number; offset: number; north: number | null; drift: number; poseErr: number; flipUntil: number; blindUntil: number; height: number; phone: number; idle: boolean; stepErr: boolean; stepUntil: number }

export function play(o: ArenaOptions): Tally {
  let state = o.seed * 7919 + 13;
  const random = () => ((state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const total = o.players + o.strangers;
  const bodies: Body[] = Array.from({ length: total }, (_, i) => ({
    x: random() * 5, z: random() * 7, yaw: random() * 6.28, goal: [random() * 5, random() * 7], walk: true, until: 0, mode: 'aim', target: (i + 1) % o.players,
    grip: 0, offset: random() * 2 * Math.PI, north: null, drift: ((normal() * o.driftPerMinute) / 60) * RAD, poseErr: 0, flipUntil: 0, blindUntil: 0, height: Math.exp(normal() * 0.08), phone: 0, idle: i >= o.players && random() < 0.85, stepErr: false, stepUntil: 0,
  }));
  for (const b of bodies) if (o.compassError !== null) b.north = normal() * o.compassError * RAD - b.offset;
  const eyes = Array.from({ length: o.players }, (_, me) => {
    const ids = bodies.map((_, i) => i).filter((i) => i !== me && i < o.players);
    return { ids, recognizer: new Recognizer(ids, { ...CONFIG.recognition, ...o.cfg } as typeof CONFIG.recognition, new Map(), me), tracks: new Map<number, number>(), lost: new Map<number, number>(), next: 1, told: [] as { t: number; halfFov: number; sees: Map<number, Glimpse> }[] };
  });
  const tally: Tally = { right: 0, unsure: 0, wrong: 0, strangerHit: 0, strangerMissed: 0 };
  let sent: (Sense | null)[] = [];
  const pending: { me: number; who: number; track: number; until: number }[] = [];

  for (let t = 0, pass = 0; t < o.seconds; t += STEP, pass++) {
    const look = o.scan ? (['full', 'known', 'centre'] as const)[pass % 3]! : 'all';
    const now = t * 1000;
    for (const [i, b] of bodies.entries()) {
      if (t >= b.until) {
        const r = random();
        b.mode = r < 0.62 ? 'aim' : r < 0.85 ? 'run' : 'down';
        b.walk = random() < 0.6;
        b.goal = [random() * 5, random() * 7];
        do b.target = Math.floor(random() * o.players); while (b.target === i);
        b.until = t + 1 + random() * 2.5;
      }
      if (b.walk) {
        const [dx, dz] = [b.goal[0] - b.x, b.goal[1] - b.z];
        const d = Math.hypot(dx, dz);
        if (d > 0.2) { b.x += (dx / d) * 1.2 * STEP; b.z += (dz / d) * 1.2 * STEP; } else b.walk = false;
      }
      const at = bodies[b.target]!;
      const [tx, tz] = b.mode === 'aim' ? [at.x - b.x, at.z - b.z] : [b.goal[0] - b.x, b.goal[1] - b.z];
      const want = Math.atan2(-tx, -tz) + (b.mode === 'aim' ? normal() * 2 * RAD : 0);
      const turn = Math.max(-200 * RAD * STEP, Math.min(200 * RAD * STEP, turnBetween(want, b.phone)));
      b.phone += turn;
      b.grip += -b.grip * (STEP / 2) + normal() * o.gripError * RAD * Math.sqrt((2 * STEP) / 2);
      b.yaw = b.phone - b.grip;
      b.poseErr += -b.poseErr * STEP + normal() * o.poseError * RAD * Math.sqrt(2 * STEP);
      if (random() < o.poseFlip * STEP) b.flipUntil = t + 0.8;
    }

    const views = bodies.slice(0, o.players).map((b, me) => {
      const reported = b.phone + b.offset + b.drift * t;
      const seen = b.mode === 'down' ? [] : bodies.flatMap((p, who) => {
        if (who === me) return [];
        const [dx, dz] = [p.x - b.x, p.z - b.z];
        const range = Math.hypot(dx, dz);
        const bearing = Math.atan2(-dx, -dz);
        if (range < 0.7 || Math.abs(turnBetween(bearing, b.phone)) > (look === 'centre' ? CENTRE_FOV : HALF_FOV)) return [];
        if ((look === 'full' && range > FULL_RANGE) || (look === 'known' && !eyes[me]!.tracks.has(who))) return [];
        const hidden = bodies.some((q, k) => k !== me && k !== who && Math.hypot(q.x - b.x, q.z - b.z) < range && Math.abs(turnBetween(Math.atan2(-(q.x - b.x), -(q.z - b.z)), bearing)) < 0.22 / range + 0.02);
        if (hidden || random() > o.detect) return [];
        return [{ who, range, bearing }];
      });
      return { reported, seen };
    });
    const senses = views.map(({ reported, seen }, i): Sense | null => {
      const b = bodies[i]!;
      if (t >= b.stepUntil) { b.stepErr = random() < 0.2; b.stepUntil = t + 0.7; }
      const claim = (who: number) => eyes[i]!.recognizer.verdict(eyes[i]!.tracks.get(who) ?? -1, t * 1000).claim;
      const now = new Map(seen.map((s): [number, Glimpse] => [s.who, { ...(o.use.told && claim(s.who) !== null && { id: claim(s.who)! }), bearing: reported + turnBetween(s.bearing, b.phone) + normal() * 2 * RAD, range: s.range * Math.exp(normal() * 0.12) * bodies[s.who]!.height }]));
      const eye = eyes[i]!;
      eye.told = eye.told.filter((v) => o.scan && b.mode !== 'down' && (t - v.t) * 1000 < CONFIG.recognition.viewSpanMs);
      eye.told.push({ t, halfFov: { all: HALF_FOV, full: HALF_FOV, known: 0, centre: CENTRE_FOV }[look], sees: now });
      return {
        yaw: b.mode === 'down' ? null : reported,
        halfFov: Math.max(...eye.told.map((v) => v.halfFov)),
        zero: 1,
        north: b.north,
        walking: o.use.walking ? (b.walk !== b.stepErr ? 0.85 : 0.15) : null,
        sees: o.use.mutual ? [...new Map(eye.told.flatMap((v) => [...v.sees])).values()] : [],
      };
    });

    eyes.forEach((eye, me) => {
      const { reported, seen } = views[me]!;
      const b = bodies[me]!;
      const visible = new Set(seen.map((s) => s.who));
      for (const [who, track] of eye.tracks) {
        if (visible.has(who)) { eye.lost.delete(who); continue; }
        const since = eye.lost.get(who) ?? t;
        eye.lost.set(who, since);
        if (t - since > 0.6) { eye.recognizer.forget([track]); eye.tracks.delete(who); eye.lost.delete(who); }
      }
      for (const { who } of seen) if (!eye.tracks.has(who)) eye.tracks.set(who, eye.next++);
      // เดินทับกัน ตัวติดตามสลับตัวได้
      const crossing = new Map<number, number>();
      for (const a of seen) for (const c of seen) {
        if (a.who >= c.who || Math.abs(turnBetween(a.bearing, c.bearing)) > 7 * RAD) continue;
        const [ta, tc] = [eye.tracks.get(a.who)!, eye.tracks.get(c.who)!];
        if (random() < 0.06) { eye.tracks.set(a.who, tc); eye.tracks.set(c.who, ta); }
        crossing.set(ta, tc).set(tc, ta);
      }
      const sightings = seen.map((s): Sighting => {
        const p = bodies[s.who]!;
        const trackId = eye.tracks.get(s.who)!;
        const other = crossing.get(trackId);
        return {
          trackId,
          origins: [{ trackId, weight: other ? 0.92 : 0.98 }, ...(other ? [{ trackId: other, weight: 0.06 }] : [])],
          bearing: reported + turnBetween(s.bearing, b.phone) + normal() * 2 * RAD,
          range: s.range * Math.exp(normal() * 0.12) * p.height,
          facing: o.use.facing ? p.yaw + b.offset + b.drift * t + p.poseErr + (t < p.flipUntil ? Math.PI : 0) : null,
          walking: o.use.walking ? (p.walk ? 0.8 : 0.2) + normal() * 0.15 : null,
          hands: o.use.hands ? (p.idle || p.mode === 'down' ? 0.85 : 0.25) + normal() * 0.2 : null,
        };
      });
      for (const s of sightings) if (s.walking !== null) s.walking = Math.max(0, Math.min(1, s.walking));
      if (sent.length) eye.recognizer.observe(sightings, eye.ids.map((id) => sent[id] ?? null), now, { zero: 1, north: b.north });
      if (b.mode !== 'aim' || random() > STEP / 0.4) return;
      const hit = seen.filter((s) => Math.abs(turnBetween(s.bearing, b.phone)) < 0.2 / s.range + 0.01).sort((a, c) => a.range - c.range)[0];
      if (!hit) return;
      pending.push({ me, who: hit.who, track: eye.tracks.get(hit.who)!, until: t + o.wait });
    });
    for (const p of [...pending]) {
      const said = eyes[p.me]!.recognizer.verdict(p.track, now).id;
      if (said === null && t < p.until) continue;
      pending.splice(pending.indexOf(p), 1);
      if (p.who >= o.players) tally[said === null ? 'strangerMissed' : 'strangerHit'] += 1;
      else if (said === null) tally.unsure += 1;
      else tally[said === p.who ? 'right' : 'wrong'] += 1;
    }
    sent = senses;
  }
  return tally;
}

export function playMany(o: Partial<ArenaOptions>, games = 12): { right: number; unsure: number; wrong: number; strangerHit: number; shots: number } {
  const sum: Tally = { right: 0, unsure: 0, wrong: 0, strangerHit: 0, strangerMissed: 0 };
  for (let seed = 1; seed <= games; seed++) {
    const t = play({ ...TYPICAL, ...o, seed });
    for (const k of Object.keys(sum) as (keyof Tally)[]) sum[k] += t[k];
  }
  const shots = sum.right + sum.unsure + sum.wrong;
  return { right: sum.right / shots, unsure: sum.unsure / shots, wrong: sum.wrong / shots, strangerHit: sum.strangerHit / Math.max(1, sum.strangerHit + sum.strangerMissed), shots };
}
