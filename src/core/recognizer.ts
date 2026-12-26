import { CONFIG } from '../config';
import { bell, ShiftBelief } from './bearings';
import { turnBetween } from './geometry';
import type { Origin } from './tracker';

/** ทิศศูนย์ของเครื่องหนึ่ง */
export interface Frame {
  /** บวกกับทิศของเครื่องนั้นแล้วนับจากทิศเหนือ null คือไม่มีเข็มทิศ */
  north: number | null;
  /** เปลี่ยนเมื่อไจโรเครื่องนั้นเริ่มนับใหม่ */
  zero: number;
}

/** คนหนึ่งคนที่กล้องเครื่องหนึ่งเห็น ทิศนับจากศูนย์ของเครื่องนั้น ระยะเป็นเมตร */
export interface Glimpse {
  bearing: number;
  range: number;
  id?: number;
}

/** ทิศของเพื่อนแต่ละคนเทียบกับเรา ที่เรียนรู้มาแล้ว */
export type Shifts = Map<number, { zeros: string; belief: ShiftBelief }>;

/** สิ่งที่เซนเซอร์ของเครื่องหนึ่งบอกได้ ณ ตอนนี้ มุมเป็นเรเดียน บวกคือซ้าย นับจากศูนย์ของเครื่องนั้นเอง */
export interface Sense extends Frame {
  /** ทิศที่กล้องหัน null คือก้มเครื่องอยู่หรือไม่มีเซนเซอร์ */
  yaw: number | null;
  /** คนที่กล้องเครื่องนั้นเห็น id มีเมื่อเครื่องนั้นมั่นใจจากหลักฐานของตัวเองว่าเป็นผู้เล่นคนไหน */
  sees: readonly Glimpse[];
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
  /** มืออยู่ต่ำกว่าไหล่กี่ช่วงลำตัว ไม่มีคือไม่เห็นมือ */
  hands?: number | null;
  /** อาจเป็นร่องรอยไหนในเฟรมก่อน ไม่ใส่คือร่องรอยเดิมแน่ */
  origins?: readonly Origin[] | undefined;
  /** false คือรอบนี้ไม่ได้มองไปทางเขา ใส่มาเพื่อกันไม่ให้คนอื่นถูกนับเป็นเขา */
  seen?: boolean;
  /** ท่าทางในรอบนี้แทนช่วงเวลากี่ ms ศูนย์คือรอบนี้ไม่ได้ดูท่าทาง ไม่ใส่คือเท่ากับช่วงระหว่างรอบ */
  lookMs?: number;
}

interface Memory {
  /** หลักฐานสะสมต่อผู้เล่น เป็น log ของอัตราส่วนความน่าจะเป็นเทียบกับคนนอก */
  scores: number[];
  /** เฉพาะหลักฐานที่เครื่องเราเห็นเอง ใช้ตอนบอกเพื่อนต่อ ไม่อย่างนั้นข่าวผิดจะวนกลับมายืนยันตัวเอง */
  own: number[];
  /** ปรับคะแนนล่าสุด และเห็นตัวล่าสุด */
  at: number;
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
  /** รู้จากหลักฐานของเครื่องเราเองว่าเป็นใคร */
  claim: number | null;
}

/**
 * บอกว่าคนในภาพคือผู้เล่นคนไหน โดยจับคู่สิ่งที่กล้องเห็นกับเซนเซอร์ในเครื่องของแต่ละคน
 * - อกหันทางเดียวกับที่เครื่องเพื่อนหันไหม และหมุนตัวพร้อมกับที่ไจโรของเพื่อนหมุนไหม
 * - กล้องของเพื่อนเห็นเราในทิศตรงข้ามพอดีไหม
 * - ก้าวเดินพร้อมกับที่เครื่องเพื่อนสั่นไหม
 * - ยกมือถือเครื่องอยู่ไหม คนเดินผ่านมักห้อยมือ
 * - เครื่องอื่นบอกว่าใครอยู่ตรงไหน เช่น เพื่อนคนที่สองเห็นเราและเห็นเขาอยู่ข้างเรา
 */
export class Recognizer {
  private readonly memory = new Map<number, Memory>();
  private verdicts = new Map<number, Verdict>();
  /** น้ำหนักของคนนอกเทียบกับผู้เล่นหนึ่งคน และเวลาที่เห็นคนนอกเทียบกับเห็นคนทั้งหมด */
  private stranger: number;
  private learnedAt = 0;
  private outsiders = { seen: 0, all: 0, at: 0 };
  /** เห็นผู้เล่นแต่ละคนครั้งล่าสุดทางไหน ใกล้แค่ไหน */
  private readonly places = new Map<number, { bearing: number; range: number; at: number }>();
  /** ข่าวล่าสุดว่าใครอยู่ทางไหน ทั้งที่เห็นเองและที่เครื่องอื่นบอก */
  private readonly news = new Map<number, { bearing: number; at: number }>();

  constructor(
    private readonly ids: readonly number[],
    private readonly cfg: typeof CONFIG.recognition = CONFIG.recognition,
    /** ส่งอันเดิมมาในรอบถัดไป จะได้ไม่ต้องหาทิศใหม่ */
    private readonly shifts: Shifts = new Map(),
    /** เราคือผู้เล่นคนไหน */
    private readonly me: number | null = null,
  ) {
    this.stranger = cfg.stranger;
  }

  /** เครื่องไหนเริ่มนับทิศใหม่ สิ่งที่เรียนรู้มาใช้ไม่ได้แล้ว */
  private beliefOf(id: number, mine: number, theirs: number): ShiftBelief {
    const zeros = `${mine} ${theirs}`;
    const known = this.shifts.get(id);
    if (known?.zeros === zeros) return known.belief;
    const belief = new ShiftBelief(this.cfg);
    this.shifts.set(id, { zeros, belief });
    return belief;
  }

  /** ทิศของเพื่อนคนนี้ต้องบวกเท่าไรจึงตรงกับเรา และแน่แค่ไหน */
  shiftOf(id: number): { shift: number; sure: number } | null {
    return this.shifts.get(id)?.belief.best ?? null;
  }

  /**
   * @param senses เซนเซอร์ของผู้เล่นตามลำดับ ids null คือไม่มีข้อมูลสด
   * @param me ศูนย์และเข็มทิศของเครื่องเรา
   */
  observe(sightings: readonly Sighting[], senses: readonly (Sense | null)[], now: number, me: Frame = { zero: 0, north: null }): void {
    const beliefs = senses.map((sense, i) => {
      const belief = sense && this.beliefOf(this.ids[i]!, me.zero, sense.zero);
      if (belief && sense.north !== null && me.north !== null) belief.hint(sense.north - me.north);
      return belief;
    });
    const spans = sightings.map((s) => this.spanOf(s, now));
    const ratios = sightings.map((s, t) => senses.map((sense, i) => sense && beliefs[i]!.shifts.map((shift) => this.fit(s, sense, shift, spans[t]!))));
    const told = this.gather(senses);
    told.forEach((spots, i) => {
      const [x, y] = [spots.reduce((sum, p) => sum + p.x, 0), spots.reduce((sum, p) => sum + p.y, 0)];
      if (spots.length > 0) this.news.set(this.ids[i]!, { bearing: Math.atan2(y, x), at: now });
    });
    // คำนวณจากความจำของเฟรมก่อนให้ครบทุกคนก่อนค่อยเขียนทับ
    const updated = sightings.map((s, t): [number, Memory] => {
      const old = this.memory.get(s.trackId);
      const m: Memory = { scores: this.inherit(s, now, 'scores'), own: this.inherit(s, now, 'own'), at: now, seenAt: s.seen === false && old ? old.seenAt : now, since: old?.since ?? now, turn: old?.turn ?? null };
      const turned = this.turned(m, s, senses, now);
      senses.forEach((sense, i) => {
        const fits = ratios[t]![i];
        let gain = turned?.[i] ?? 0;
        if (sense && fits) gain += Math.log(beliefs[i]!.expect(fits)) + this.bodily(s, sense, spans[t]!.look);
        m.own[i]! += gain;
        m.scores[i]! += gain + (this.told(s, told[i]!) * spans[t]!.place) / this.cfg.toldSpanMs;
      });
      return [s.trackId, m];
    });
    for (const [trackId, m] of updated) this.memory.set(trackId, m);
    this.decide(sightings.map((s) => s.trackId), now);
    this.rememberPlaces(sightings, now);
    this.countOutsiders(sightings, now);
    this.learnShifts(sightings, beliefs, ratios, now);
  }

  /** หลักฐานรอบนี้แทนเวลานานแค่ไหน แยกตำแหน่งกับท่าทาง เพราะดูท่าทางไม่ได้ทุกรอบ */
  private spanOf(s: Sighting, now: number): Spans {
    const { longestStepMs } = this.cfg;
    const old = this.memory.get(s.trackId);
    const step = s.seen === false ? 0 : old ? Math.min(longestStepMs, now - old.seenAt) : 100;
    return { place: step, look: Math.min(longestStepMs, s.lookMs ?? step) };
  }

  /** คนนี้อาจเป็นใครในภาพก็ได้ หรือไม่อยู่ในภาพ ชั่งตามโอกาสแล้วดูว่ามุมไหนอธิบายสิ่งที่เห็นได้ดี */
  private learnShifts(sightings: readonly Sighting[], beliefs: readonly (ShiftBelief | null)[], ratios: readonly (readonly (number[] | null)[])[], now: number): void {
    const step = Math.min(this.cfg.longestStepMs, now - this.learnedAt);
    this.learnedAt = now;
    beliefs.forEach((belief, i) => {
      if (!belief) return;
      const shares = sightings.map((s) => this.verdicts.get(s.trackId)!.odds[i]!);
      const absent = Math.max(0.02, 1 - shares.reduce((a, b) => a + b, 0));
      belief.learn(belief.shifts.map((_, k) => shares.reduce((sum, share, t) => sum + share * (ratios[t]![i]?.[k] ?? 1), absent)), step);
    });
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
    return m && v && now - m.seenAt <= this.cfg.staleMs ? v : { id: null, odds: this.ids.map(() => 0), claim: null };
  }

  /** ความจำที่คนในภาพได้มา เฉลี่ยตามโอกาสที่จะเป็นร่องรอยแต่ละอันในเฟรมก่อน */
  private inherit(s: Sighting, now: number, kind: 'scores' | 'own'): number[] {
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
      add(m[kind].map((x) => x * Math.exp(-(now - m.at) / rememberMs)), weight);
      unknown -= weight;
    }
    if (unknown > 1e-6) add(this.ids.map((id) => this.placed(s, id, now)), unknown);
    return shares.map((share) => Math.log((share * stranger) / outsider));
  }

  /** คนที่เพิ่งโผล่มาอยู่ตรงที่เพิ่งเห็นเพื่อนไหม ยิ่งนานยิ่งเดินไปได้ไกล จึงบอกอะไรได้น้อยลง */
  private placed(s: Sighting, id: number, now: number): number {
    const place = this.places.get(id);
    if (!place) return 0;
    const { placeError, placeSpeed, placeMistake } = this.cfg;
    const wander = (placeSpeed / Math.max(1, place.range)) * ((now - place.at) / 1000);
    const sigma = Math.hypot(placeError * RAD, wander);
    if (sigma > Math.PI / 2) return 0;
    return Math.log(placeMistake + (1 - placeMistake) * bell(turnBetween(s.bearing, place.bearing), sigma) * 2 * Math.PI);
  }

  /** เห็นเพื่อนคนนี้ครั้งล่าสุดทางไหน null ถ้านานเกินไป */
  placeOf(id: number, now: number): number | null {
    const place = this.places.get(id);
    return place && now - place.at < this.cfg.placeMs ? place.bearing : null;
  }

  /** ผู้เล่นคนนี้อยู่ทางไหน ตามข่าวที่เก่าไม่เกิน maxAgeMs null คือไม่รู้ */
  whereIs(id: number, now: number, maxAgeMs: number): number | null {
    const news = this.news.get(id);
    return news && now - news.at < maxAgeMs ? news.bearing : null;
  }

  private rememberPlaces(sightings: readonly Sighting[], now: number): void {
    for (const { trackId, bearing, range, seen } of sightings) {
      if (seen === false) continue;
      const { id } = this.verdicts.get(trackId)!;
      if (id === null) continue;
      this.places.set(id, { bearing, range, at: now });
      this.news.set(id, { bearing, at: now });
    }
  }

  /** หมุนตัวไปกี่องศา เทียบกับที่ไจโรของแต่ละคนหมุนไปในช่วงเดียวกัน */
  private turned(m: Memory, s: Sighting, senses: readonly (Sense | null)[], now: number): number[] | null {
    const { turnMs, turnError, turnUsual, turnMistake } = this.cfg;
    if (s.lookMs === 0) return null;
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

  /** ถ้าทิศของเพื่อนต้องบวก shift สิ่งที่เห็นเข้ากับการเป็นคนนั้นแค่ไหน */
  private fit(s: Sighting, peer: Sense, shift: number, { place, look }: Spans): number {
    if (peer.yaw === null) return 1;
    const { facingSpanMs, mutualSpanMs } = this.cfg;
    const yaw = peer.yaw + shift;
    return this.facingRatio(s, yaw) ** (look / facingSpanMs) * this.mutualRatio(s, peer, yaw, shift) ** (place / mutualSpanMs);
  }

  /** หลักฐานจากท่าทางที่ไม่ขึ้นกับทิศ */
  private bodily(s: Sighting, peer: Sense, lookMs: number): number {
    const { walkingSpanMs, handsSpanMs } = this.cfg;
    return Math.log(this.walkingRatio(s, peer)) * (lookMs / walkingSpanMs) + Math.log(this.handsRatio(s, peer)) * (lookMs / handsSpanMs);
  }

  /** ตามที่เครื่องอื่นบอก ผู้เล่นแต่ละคนอยู่ตรงไหนเมื่อเทียบกับเรา (เมตร แกน x คือทิศศูนย์ของเรา) */
  private gather(senses: readonly (Sense | null)[]): Spot[][] {
    const spots: Spot[][] = this.ids.map(() => []);
    if (this.me === null) return spots;
    senses.forEach((sense, q) => {
      const known = this.shiftOf(this.ids[q]!);
      const mine = sense?.sees.find((e) => e.id === this.me);
      if (!sense || !mine || !known || known.sure < this.cfg.shiftSure) return;
      const from = offset(mine.bearing + known.shift + Math.PI, mine.range);
      spots[q]!.push(from);
      for (const e of sense.sees) {
        const i = this.ids.indexOf(e.id ?? NaN);
        if (i === -1 || i === q) continue;
        const to = offset(e.bearing + known.shift, e.range);
        spots[i]!.push({ x: from.x + to.x, y: from.y + to.y });
      }
    });
    return spots;
  }

  /** คนที่เห็นอยู่ตรงกับที่เครื่องอื่นบอกว่าผู้เล่นคนนี้อยู่ไหม */
  private told(s: Sighting, spots: readonly Spot[]): number {
    const { toldError, toldSpread, toldRange, toldMistake } = this.cfg;
    const sigma = Math.hypot(toldError * RAD, toldSpread / Math.max(0.5, s.range));
    const total = spots.reduce((sum, { x, y }) => {
      const near = bell(turnBetween(Math.atan2(y, x), s.bearing), sigma) * 2 * Math.PI;
      const level = bell(Math.log(Math.max(0.3, Math.hypot(x, y)) / s.range), toldRange) * RANGE_SPREAD;
      return sum + Math.log(toldMistake + (1 - toldMistake) * near * Math.min(2, level));
    }, 0);
    // หลายเครื่องบอกตรงกันก็หนักขึ้น แต่ไม่เต็มจำนวน เพราะอาจผิดเหมือนกัน
    return spots.length > 1 ? total / Math.sqrt(spots.length) : total;
  }

  /** เครื่องที่ยกขึ้นเล็งอยู่ คนถือต้องยกมือ */
  private handsRatio({ hands }: Sighting, peer: Sense): number {
    if (hands === null || hands === undefined || peer.yaw === null) return 1;
    const { handsUp, handsDown, handsUpRatio, handsDownRatio } = this.cfg;
    const x = Math.max(0, Math.min(1, (hands - handsUp) / (handsDown - handsUp)));
    return handsUpRatio ** (1 - x) * handsDownRatio ** x;
  }

  /** อกของคนในภาพหันทางเดียวกับเครื่องของเพื่อนไหม */
  private facingRatio(s: Sighting, yaw: number): number {
    if (s.facing === null) return 1;
    const { facingError, facingMistake } = this.cfg;
    return facingMistake + (1 - facingMistake) * bell(turnBetween(s.facing, yaw), facingError * RAD) * 2 * Math.PI;
  }

  /** ถ้าเป็นคนนี้จริง กล้องของเขาต้องเห็นเราในทิศตรงข้ามพอดี ที่ระยะเท่ากัน */
  private mutualRatio(s: Sighting, peer: Sense, yaw: number, shift: number): number {
    const { mutualError, rangeError, seesMe, fovEdge, holdOut, closeBlind } = this.cfg;
    const back = s.bearing + Math.PI;
    // กล้องยื่นอยู่หน้าตัว ยืนใกล้กันทิศจากกล้องสองตัวจึงไม่ตรงข้ามกันพอดี
    const askew = holdOut / Math.max(0.5, s.range);
    const inside = 1 / (1 + Math.exp((Math.abs(turnBetween(back, yaw)) - peer.halfFov) / Math.hypot(fovEdge * RAD, askew)));
    let match = 0;
    for (const other of peer.sees) {
      const near = bell(turnBetween(other.bearing + shift, back), Math.hypot(mutualError * RAD, askew)) * 2 * peer.halfFov;
      const level = bell(Math.log(other.range / s.range), Math.hypot(rangeError, askew)) * RANGE_SPREAD;
      match = Math.max(match, near * level);
    }
    // ยืนชิดกันมาก กล้องเขาเห็นเราแค่บางส่วน หาไม่เจอไม่ได้แปลว่าไม่ใช่
    const likely = seesMe * Math.min(1, Math.max(0.2, (s.range - closeBlind[0]) / (closeBlind[1] - closeBlind[0])));
    return inside * (1 - likely + likely * match) + (1 - inside);
  }

  private walkingRatio(s: Sighting, peer: Sense): number {
    if (s.walking === null || peer.walking === null) return 1;
    const agree = s.walking * peer.walking + (1 - s.walking) * (1 - peer.walking);
    const { walkingMistake } = this.cfg;
    return 2 * (walkingMistake + (1 - 2 * walkingMistake) * agree);
  }

  private decide(trackIds: readonly number[], now: number): void {
    const { sure, sureAlone, minWatchMs, shiftSure } = this.cfg;
    const enough = this.ids.length === 1 ? sureAlone : sure;
    const all = this.weigh(trackIds, 'scores');
    const own = this.weigh(trackIds, 'own');
    const name = (odds: readonly number[], trackId: number): number | null => {
      const best = odds.indexOf(Math.max(...odds));
      const id = this.ids[best]!;
      // มีคู่แข่งคนเดียว ไม่ต้องรู้ทิศก็บอกได้ว่าไม่ใช่คนอื่น
      const oriented = (this.shiftOf(id)?.sure ?? 0) >= shiftSure;
      return odds[best]! >= enough && oriented && now - this.memory.get(trackId)!.since >= minWatchMs ? id : null;
    };
    trackIds.forEach((trackId, t) => this.verdicts.set(trackId, { id: name(all[t]!, trackId), odds: all[t]!, claim: name(own[t]!, trackId) }));
  }

  /** ชั่งทุกแบบที่เป็นไปได้พร้อมกัน เพราะคนหนึ่งอยู่ได้ที่เดียว */
  private weigh(trackIds: readonly number[], kind: 'scores' | 'own'): number[][] {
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
      const scores = this.memory.get(trackIds[k]!)![kind];
      for (let i = 0; i < n; i++) {
        if (taken.indexOf(i) !== -1 && taken.indexOf(i) < k) continue;
        taken[k] = i;
        visit(k + 1, weight * Math.exp(scores[i]!));
      }
      taken[k] = -1;
    };
    visit(0, 1);
    return odds.map((mine) => mine.map((o) => o / total));
  }
}

interface Spans {
  place: number;
  look: number;
}

interface Spot {
  x: number;
  y: number;
}

const offset = (bearing: number, range: number): Spot => ({ x: range * Math.cos(bearing), y: range * Math.sin(bearing) });

const RAD = Math.PI / 180;
/** ระยะของคนในห้องกระจายกว้างราวนี้ในหน่วย log ใช้เทียบว่าระยะตรงกันโดยบังเอิญแค่ไหน */
const RANGE_SPREAD = 1.5;
