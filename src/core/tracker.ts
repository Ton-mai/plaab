import { CONFIG } from '../config';
import { distance } from './geometry';
import { buildHitbox, type Hitbox } from './hitbox';
import { blendLooks, lookSimilarity, type Look } from './look';
import type { Pose } from './pose';

export interface Track {
  id: number;
  pose: Pose;
  box: Hitbox;
  /** เวลาที่ถ่ายเฟรมล่าสุดที่เห็นคนนี้ */
  seenAt: number;
  /** สีเสื้อเฉลี่ย และของเฟรมล่าสุด null ถ้าไม่ได้อ่านหรืออ่านไม่ได้ */
  look: Look | null;
  freshLook: Look | null;
}

/**
 * จับคู่คนในเฟรมใหม่กับคนเดิมจากตำแหน่ง
 * ถ้ามีสีเสื้อมาด้วยจะช่วยกันสลับตัวตอนเดินสวนกัน
 */
export class Tracker {
  private list: Track[] = [];
  private nextId = 1;

  constructor(private readonly cfg: typeof CONFIG.tracking = CONFIG.tracking) {}

  get tracks(): readonly Track[] {
    return this.list;
  }

  /** คืน id ของคนที่เพิ่งถูกลืม */
  update(poses: readonly Pose[], capturedAt: number, looks: readonly (Look | null)[] = []): number[] {
    const found: { pose: Pose; box: Hitbox; look: Look | null }[] = [];
    for (const [i, pose] of poses.entries()) {
      const box = buildHitbox(pose);
      // ตัวตรวจจับอาจคืนคนเดียวกันมาสองครั้ง เก็บแค่ครั้งแรก
      if (box && !found.some((f) => this.isSamePerson(f.box, box))) found.push({ pose, box, look: looks[i] ?? null });
    }

    // จับคู่จากคู่ที่ใกล้ที่สุดก่อน ระยะวัดเป็นเท่าของขนาดตัว
    const pairs: { track: Track; index: number; cost: number }[] = [];
    for (const track of this.list) {
      found.forEach(({ box, look }, index) => {
        const same = track.look && look ? lookSimilarity(track.look, look) : 1;
        if (same < this.cfg.minSameLook) return;
        const cost = distance(track.box.center, box.center) / Math.max(track.box.size, box.size) + (1 - same) * this.cfg.lookWeight;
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
      track.freshLook = found[index]!.look;
      track.look = blendLooks(track.look, track.freshLook, this.cfg.lookSmoothing);
    }

    found.forEach(({ pose, box, look }, index) => {
      if (!usedFound.has(index)) {
        this.list.push({ id: this.nextId++, pose, box, seenAt: capturedAt, look, freshLook: look });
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
