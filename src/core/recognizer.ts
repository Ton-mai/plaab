import { CONFIG } from '../config';
import { turnBetween } from './geometry';
import type { Origin } from './tracker';

/** สิ่งที่เซนเซอร์ของเครื่องหนึ่งบอกได้ ณ ตอนนี้ มุมเป็นเรเดียน บวกคือซ้าย อ้างทิศกลางเดียวกันทุกเครื่อง */
export interface Sense {
  /** ทิศที่กล้องหัน null คือก้มเครื่องอยู่หรือไม่มีเซนเซอร์ */
  yaw: number | null;
  /** คนที่กล้องเครื่องนั้นเห็น */
  sees: readonly { bearing: number; range: number }[];
  /** ครึ่งหนึ่งของมุมกว้างที่ตรวจจับอยู่ */
  halfFov: number;
  /** ตัวเครื่องสั่นตามการก้าว 0 ยืนนิ่ง 1 กำลังเดิน null ไม่มีเซนเซอร์ */
  walking: number | null;
}

/** คนหนึ่งคนในภาพของเครื่องเรา */
export interface Sighting {
  trackId: number;
  /** ทิศและระยะ (เมตร) จากเราไปหาคนนั้น */
  bearing: number;
  range: number;
  /** ทิศที่อกหันไป null คือดูไม่ออก */
  facing: number | null;
  /** ขากำลังก้าวไหม 0-1 null คือไม่เห็นขา */
  walking: number | null;
  /** อาจเป็นร่องรอยไหนในเฟรมก่อน ไม่ใส่คือร่องรอยเดิมแน่ */
  origins?: readonly Origin[];
}

interface Memory {
  /** หลักฐานสะสมต่อผู้เล่น เป็น log ของอัตราส่วนความน่าจะเป็นเทียบกับคนนอก */
  scores: number[];
  seenAt: number;
  since: number;
  /** จุดเริ่มวัดการหมุนตัวรอบนี้ */
  turn: { at: number; facing: number; yaws: (number | null)[] } | null;
}

export interface Verdict {
  /** null คือยังไม่รู้ */
  id: number | null;
  /** ความน่าจะเป็นของผู้เล่นแต่ละคนตามลำดับ ที่เหลือคือคนนอก */
  odds: number[];
}

/**
 * บอกว่าคนในภาพคือผู้เล่นคนไหน โดยจับคู่สิ่งที่กล้องเห็นกับเซนเซอร์ในเครื่องของแต่ละคน
 * - อกหันทางเดียวกับที่เครื่องเพื่อนหันไหม และหมุนตัวพร้อมกับที่ไจโรของเพื่อนหมุนไหม
 * - กล้องของเพื่อนเห็นเราในทิศตรงข้ามพอดีไหม
 * - ก้าวเดินพร้อมกับที่เครื่องเพื่อนสั่นไหม
 */
export class Recognizer {
  private readonly memory = new Map<number, Memory>();
  /** ทิศกลางของแต่ละคนเพี้ยนจากเรากี่เรเดียน ปรับเองทุกครั้งที่มองเห็นกัน */
  private readonly trims: number[];
  private verdicts = new Map<number, Verdict>();
  /** น้ำหนักของคนนอกเทียบกับผู้เล่นหนึ่งคน และเวลาที่เห็นคนนอกเทียบกับเห็นคนทั้งหมด */
  private stranger: number;
  private outsiders = { seen: 0, all: 0, at: 0 };

  constructor(
    private readonly ids: readonly number[],
    private readonly cfg: typeof CONFIG.recognition = CONFIG.recognition,
  ) {
    this.trims = ids.map(() => 0);
    this.stranger = cfg.stranger;
  }

  /** @param raw เซนเซอร์ของผู้เล่นตามลำดับ ids null คือไม่มีข้อมูลสด */
  observe(sightings: readonly Sighting[], raw: readonly (Sense | null)[], now: number): void {
    const { longestStepMs } = this.cfg;
    const senses = raw.map((sense, i) => sense && this.trimmed(sense, i));
    // คำนวณจากความจำของเฟรมก่อนให้ครบทุกคนก่อนค่อยเขียนทับ
    const updated = sightings.map((s): [number, Memory] => {
      const old = this.memory.get(s.trackId);
      const m: Memory = { scores: this.inherit(s, now), seenAt: now, since: old?.since ?? now, turn: old?.turn ?? null };
      const step = old ? Math.min(longestStepMs, now - old.seenAt) : 100;
      const turned = this.turned(m, s, senses, now);
      m.scores = m.scores.map((score, i) => {
        const sense = senses[i];
        return score + (sense ? this.evidence(s, sense, step) : 0) + (turned?.[i] ?? 0);
      });
      return [s.trackId, m];
    });
    for (const [trackId, m] of updated) this.memory.set(trackId, m);
    this.decide(sightings.map((s) => s.trackId), now);
    this.countOutsiders(sightings, now);
    this.align(sightings, senses, now);
  }

  forget(trackIds: readonly number[]): void {
    for (const id of trackIds) {
      this.memory.delete(id);
      this.verdicts.delete(id);
    }
  }

  verdict(trackId: number, now: number): Verdict {
    const m = this.memory.get(trackId);
    const v = this.verdicts.get(trackId);
    return m && v && now - m.seenAt <= this.cfg.staleMs ? v : { id: null, odds: this.ids.map(() => 0) };
  }

  /** ความจำที่คนในภาพได้มา เฉลี่ยตามโอกาสที่จะเป็นร่องรอยแต่ละอันในเฟรมก่อน */
  private inherit(s: Sighting, now: number): number[] {
    const { rememberMs } = this.cfg;
    const { stranger } = this;
    const shares = new Array<number>(this.ids.length).fill(0);
    let outsider = 0;
    let unknown = 1;
    const add = (scores: readonly number[], weight: number) => {
      const total = scores.reduce((sum, x) => sum + Math.exp(x), stranger);
      scores.forEach((x, i) => (shares[i]! += (weight * Math.exp(x)) / total));
      outsider += (weight * stranger) / total;
    };
    for (const { trackId, weight } of s.origins ?? [{ trackId: s.trackId, weight: 1 }]) {
      const m = this.memory.get(trackId);
      if (!m) continue;
      add(m.scores.map((x) => x * Math.exp(-(now - m.seenAt) / rememberMs)), weight);
      unknown -= weight;
    }
    if (unknown > 1e-6) add(this.ids.map(() => 0), unknown);
    return shares.map((share) => Math.log((share * stranger) / outsider));
  }

  /** หมุนตัวไปกี่องศา เทียบกับที่ไจโรของแต่ละคนหมุนไปในช่วงเดียวกัน */
  private turned(m: Memory, s: Sighting, senses: readonly (Sense | null)[], now: number): number[] | null {
    const { turnMs, turnError, turnUsual, turnMistake } = this.cfg;
    if (s.facing === null) {
      m.turn = null;
      return null;
    }
    const start = m.turn;
    if (start && now - start.at < turnMs) return null;
    m.turn = { at: now, facing: s.facing, yaws: senses.map((o) => o?.yaw ?? null) };
    if (!start || now - start.at > turnMs * 2) return null;
    const seen = turnBetween(s.facing, start.facing);
    return senses.map((o, i) => {
      const before = start.yaws[i] ?? null;
      if (!o || o.yaw === null || before === null) return 0;
      const chance = bell(seen, turnUsual * RAD);
      return Math.log(turnMistake + (1 - turnMistake) * (bell(turnBetween(seen, turnBetween(o.yaw, before)), turnError * RAD) / chance));
    });
  }

  private trimmed(sense: Sense, i: number): Sense {
    const trim = this.trims[i]!;
    return { ...sense, yaw: sense.yaw === null ? null : sense.yaw + trim, sees: sense.sees.map((o) => ({ ...o, bearing: o.bearing + trim })) };
  }

  /** รู้แน่แล้วว่าเป็นใคร และเขาก็เห็นเรา: สองทิศต้องตรงข้ามกันพอดี ส่วนต่างคือเข็มที่ไหล */
  private align(sightings: readonly Sighting[], senses: readonly (Sense | null)[], now: number): void {
    const { alignSure, alignWithin, alignGain } = this.cfg;
    for (const s of sightings) {
      const { id, odds } = this.verdict(s.trackId, now);
      const i = id === null ? -1 : this.ids.indexOf(id);
      if (i < 0 || odds[i]! < alignSure) continue;
      const gaps = (senses[i]?.sees ?? [])
        .filter((o) => Math.abs(Math.log(o.range / s.range)) < this.cfg.alignRange)
        .map((o) => turnBetween(s.bearing + Math.PI, o.bearing))
        .filter((gap) => Math.abs(gap) < alignWithin * RAD);
      // เขาเห็นหลายคนในทิศใกล้กัน ไม่รู้ว่าคนไหนคือเรา
      if (gaps.length === 1) this.trims[i]! += gaps[0]! * alignGain;
    }
  }

  /** เรียนรู้ว่าแถวนี้มีคนนอกบ่อยแค่ไหน ถ้าไม่มีเลยก็เชื่อง่ายขึ้น ถ้ามีก็ระวังขึ้น */
  private countOutsiders(sightings: readonly Sighting[], now: number): void {
    const { stranger, strangerMin, strangerMax, strangerTrustMs, strangerForgetMs, longestStepMs } = this.cfg;
    const n = this.ids.length;
    const o = this.outsiders;
    if (n === 0) return;
    const step = Math.min(longestStepMs, now - o.at);
    const keep = Math.exp(-(now - o.at) / strangerForgetMs);
    o.at = now;
    o.seen *= keep;
    o.all *= keep;
    for (const s of sightings) {
      const { odds } = this.verdicts.get(s.trackId)!;
      o.seen += step * (1 - odds.reduce((sum, x) => sum + x, 0));
      o.all += step;
    }
    const share = (strangerTrustMs * (stranger / (stranger + n)) + o.seen) / (strangerTrustMs + o.all);
    this.stranger = Math.max(strangerMin, Math.min(strangerMax, (n * share) / (1 - share)));
  }

  private evidence(s: Sighting, peer: Sense, stepMs: number): number {
    const { facingSpanMs, mutualSpanMs, walkingSpanMs } = this.cfg;
    return (
      Math.log(this.facingRatio(s, peer)) * (stepMs / facingSpanMs) +
      Math.log(this.mutualRatio(s, peer)) * (stepMs / mutualSpanMs) +
      Math.log(this.walkingRatio(s, peer)) * (stepMs / walkingSpanMs)
    );
  }

  /** อกของคนในภาพหันทางเดียวกับเครื่องของเพื่อนไหม */
  private facingRatio(s: Sighting, peer: Sense): number {
    if (s.facing === null || peer.yaw === null) return 1;
    const { facingError, facingMistake } = this.cfg;
    return facingMistake + (1 - facingMistake) * bell(turnBetween(s.facing, peer.yaw), facingError * RAD) * 2 * Math.PI;
  }

  /** ถ้าเป็นคนนี้จริง กล้องของเขาต้องเห็นเราในทิศตรงข้ามพอดี ที่ระยะเท่ากัน */
  private mutualRatio(s: Sighting, peer: Sense): number {
    if (peer.yaw === null) return 1;
    const { mutualError, rangeError, seesMe, fovEdge } = this.cfg;
    const back = s.bearing + Math.PI;
    const inside = 1 / (1 + Math.exp((Math.abs(turnBetween(back, peer.yaw)) - peer.halfFov) / (fovEdge * RAD)));
    let match = 0;
    for (const other of peer.sees) {
      const near = bell(turnBetween(other.bearing, back), mutualError * RAD) * 2 * peer.halfFov;
      const level = bell(Math.log(other.range / s.range), rangeError) * RANGE_SPREAD;
      match = Math.max(match, near * level);
    }
    return inside * (1 - seesMe + seesMe * match) + (1 - inside);
  }

  private walkingRatio(s: Sighting, peer: Sense): number {
    if (s.walking === null || peer.walking === null) return 1;
    const agree = s.walking * peer.walking + (1 - s.walking) * (1 - peer.walking);
    const { walkingMistake } = this.cfg;
    return 2 * (walkingMistake + (1 - 2 * walkingMistake) * agree);
  }

  /** ชั่งทุกแบบที่เป็นไปได้พร้อมกัน เพราะคนหนึ่งอยู่ได้ที่เดียว */
  private decide(trackIds: readonly number[], now: number): void {
    const { sure, minWatchMs } = this.cfg;
    const { stranger } = this;
    const n = this.ids.length;
    const odds = trackIds.map(() => new Array<number>(n).fill(0));
    let total = 0;
    const taken = new Array<number>(trackIds.length).fill(-1);
    const visit = (k: number, weight: number): void => {
      if (k === trackIds.length) {
        total += weight;
        taken.forEach((i, t) => i >= 0 && (odds[t]![i]! += weight));
        return;
      }
      taken[k] = -1;
      visit(k + 1, weight * stranger);
      const { scores } = this.memory.get(trackIds[k]!)!;
      for (let i = 0; i < n; i++) {
        if (taken.indexOf(i) !== -1 && taken.indexOf(i) < k) continue;
        taken[k] = i;
        visit(k + 1, weight * Math.exp(scores[i]!));
      }
      taken[k] = -1;
    };
    visit(0, 1);
    trackIds.forEach((trackId, t) => {
      const mine = odds[t]!.map((o) => o / total);
      const best = mine.indexOf(Math.max(...mine));
      const known = mine[best]! >= sure && now - this.memory.get(trackId)!.since >= minWatchMs;
      this.verdicts.set(trackId, { id: known ? this.ids[best]! : null, odds: mine });
    });
  }
}

const RAD = Math.PI / 180;
/** ระยะของคนในห้องกระจายกว้างราวนี้ในหน่วย log ใช้เทียบว่าระยะตรงกันโดยบังเอิญแค่ไหน */
const RANGE_SPREAD = 1.5;

function bell(x: number, sigma: number): number {
  return Math.exp(-0.5 * (x / sigma) ** 2) / (sigma * Math.sqrt(2 * Math.PI));
}
