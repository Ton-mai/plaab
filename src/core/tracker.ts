import { CONFIG } from '../config';
import { afterTurn, distance, type Gaze, type Lens, type Point, type Rect } from './geometry';
import { buildHitbox, type Hitbox } from './hitbox';
import type { Pose } from './pose';

export interface Track {
  id: number;
  pose: Pose;
  box: Hitbox;
  /** เวลาที่ถ่ายเฟรมล่าสุดที่เห็นคนนี้ */
  seenAt: number;
  /** อกหันไปทางไหน เรเดียน 0 คือหันหากล้อง บวกคือหันไปทางขวาของภาพ null คือดูไม่ออก */
  turn: number | null;
  /** กล้องหันไปทางไหนตอนเห็นคนนี้ล่าสุด null คือไม่มีเซนเซอร์ */
  gaze: Gaze | null;
  /**
   * คนนี้อาจเป็นร่องรอยไหนในเฟรมก่อน คนเดินบังกันอาจถูกจับคู่ผิดตัวได้
   * น้ำหนักรวมไม่เกิน 1 ส่วนที่ขาดคือโอกาสที่เป็นคนใหม่
   */
  origins: Origin[];
}

export interface Origin {
  trackId: number;
  weight: number;
}

/** กล้องตอนนี้ */
export interface Camera {
  gaze: Gaze | null;
  lens: Lens;
}

/** ย้ายคนที่เห็นไว้ก่อนหน้า ไปอยู่ตรงที่ควรอยู่ในภาพหลังกล้องหันไป */
export function carried(track: Track, { gaze, lens }: Camera): Pick<Track, 'pose' | 'box' | 'gaze'> {
  const { pose, box } = track;
  if (!gaze || !track.gaze) return { pose, box, gaze: track.gaze };
  const to = afterTurn(box.center, track.gaze, gaze, lens);
  const dx = to.x - box.center.x;
  const dy = to.y - box.center.y;
  const shift = <T extends Point>(p: T): T => ({ ...p, x: p.x + dx, y: p.y + dy });
  const move = (r: Rect | null) => r && shift(r);
  return {
    pose: pose.map(shift),
    box: {
      ...box,
      center: to,
      head: move(box.head),
      body: move(box.body),
      limbs: box.limbs.map(({ a, b, radius }) => ({ a: shift(a), b: shift(b), radius })),
    },
    gaze,
  };
}

/**
 * จับคู่คนในเฟรมใหม่กับคนเดิมจากตำแหน่ง
 * ถ้ารู้ว่ากล้องหันไปเท่าไร จะชดเชยก่อน หันเร็ว ๆ จึงไม่เอาคนใหม่ไปสวมเป็นคนเดิม
 */
export class Tracker {
  private list: Track[] = [];
  private nextId = 1;

  constructor(private readonly cfg: typeof CONFIG.tracking = CONFIG.tracking) {}

  get tracks(): readonly Track[] {
    return this.list;
  }

  /** คืน id ของคนที่เพิ่งถูกลืม */
  update(poses: readonly Pose[], capturedAt: number, turns: readonly number[] = [], camera: Camera | null = null): number[] {
    const gaze = camera?.gaze ?? null;
    if (camera) for (const track of this.list) Object.assign(track, carried(track, camera));
    const found: { pose: Pose; box: Hitbox; turn: number | null }[] = [];
    for (const [i, pose] of poses.entries()) {
      const box = buildHitbox(pose);
      // ตัวตรวจจับอาจคืนคนเดียวกันมาสองครั้ง เก็บแค่ครั้งแรก
      if (box && !found.some((f) => this.isSamePerson(f.box, box))) found.push({ pose, box, turn: Number.isFinite(turns[i]) ? turns[i]! : null });
    }

    const before = this.list.map(({ id, box, seenAt }) => ({ id, box, seenAt }));
    const originsOf = (box: Hitbox) => this.origins(box, before, capturedAt);

    // จับคู่จากคู่ที่ใกล้ที่สุดก่อน ระยะวัดเป็นเท่าของขนาดตัว
    const pairs: { track: Track; index: number; cost: number }[] = [];
    for (const track of this.list) {
      found.forEach(({ box }, index) => {
        const cost = distance(track.box.center, box.center) / Math.max(track.box.size, box.size);
        if (cost <= this.cfg.maxJump) pairs.push({ track, index, cost });
      });
    }
    pairs.sort((a, b) => a.cost - b.cost);

    const usedTracks = new Set<Track>();
    const usedFound = new Set<number>();
    for (const { track, index } of pairs) {
      if (usedTracks.has(track) || usedFound.has(index)) continue;
      usedTracks.add(track);
      usedFound.add(index);
      track.pose = blend(track.pose, found[index]!.pose, this.cfg.smoothing);
      track.box = buildHitbox(track.pose) ?? found[index]!.box;
      track.seenAt = capturedAt;
      track.turn = found[index]!.turn;
      track.gaze = gaze;
      track.origins = originsOf(found[index]!.box);
    }

    found.forEach(({ pose, box, turn }, index) => {
      if (!usedFound.has(index)) {
        this.list.push({ id: this.nextId++, pose, box, seenAt: capturedAt, turn, gaze, origins: originsOf(box) });
      }
    });

    // ร่องรอยเก่าที่ทับกับคนที่เห็นอยู่ตอนนี้คือคนเดียวกัน ทิ้งเลยไม่ต้องรอหมดเวลา
    const current = this.list.filter((t) => t.seenAt === capturedAt);
    const isGhost = (t: Track) => t.seenAt !== capturedAt && current.some((c) => this.isSamePerson(c.box, t.box));
    const isForgotten = (t: Track) => capturedAt - t.seenAt > this.cfg.forgetMs || isGhost(t);
    const forgotten = this.list.filter(isForgotten).map((t) => t.id);
    this.list = this.list.filter((t) => !forgotten.includes(t.id));
    return forgotten;
  }

  /** ชั่งว่ากรอบนี้มาจากร่องรอยไหน ยิ่งไม่เห็นนาน ยิ่งไปได้ไกล และยิ่งไม่แน่ใจ */
  private origins(box: Hitbox, before: readonly Pick<Track, 'id' | 'box' | 'seenAt'>[], now: number): Origin[] {
    const { stepBase, stepPerSecond, newcomer } = this.cfg;
    const likely = before.map((t) => {
      const reach = stepBase + (stepPerSecond * (now - t.seenAt)) / 1000;
      const moved = distance(t.box.center, box.center) / Math.max(t.box.size, box.size) + Math.abs(Math.log(t.box.size / box.size));
      return { trackId: t.id, weight: Math.exp(-0.5 * (moved / reach) ** 2) / reach ** 2 };
    });
    const total = likely.reduce<number>((sum, o) => sum + o.weight, newcomer);
    return likely.map((o) => ({ ...o, weight: o.weight / total })).filter((o) => o.weight > 0.005);
  }

  private isSamePerson(a: Hitbox, b: Hitbox): boolean {
    const big = Math.max(a.size, b.size);
    return (
      distance(a.center, b.center) < big * this.cfg.duplicateDistance &&
      Math.min(a.size, b.size) > big * this.cfg.duplicateSizeRatio
    );
  }
}

function blend(from: Pose, to: Pose, weight: number): Pose {
  return to.map((p, i) => {
    const old = from[i]!;
    return {
      x: old.x + (p.x - old.x) * weight,
      y: old.y + (p.y - old.y) * weight,
      visibility: p.visibility,
    };
  });
}
