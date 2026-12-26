import { CONFIG } from '../config';
import { turnBetween } from './geometry';
import { Recognizer, type Frame, type Sense, type Shifts, type Sighting, type Verdict } from './recognizer';
import { GaitMeter, rangeOf } from './senses';
import type { Track, Tracker } from './tracker';

/** กล้องของเราตอนถ่ายเฟรมนั้น */
export interface Eye extends Frame {
  /** null ถ้าก้มเครื่องอยู่ */
  yaw: number | null;
  focalPx: number;
}

/** ส่วนของภาพที่หาคนรอบนั้น: กลางภาพ และขอบซ้ายขวาของส่วนที่ตรวจ เป็นพิกเซลวิดีโอ */
export interface Span {
  centreX: number;
  left: number;
  right: number;
}

/** รวมภาพจากกล้องเรากับเซนเซอร์ที่เพื่อนส่งมา แล้วบอกว่าใครเป็นใคร */
export class Spotter {
  private readonly recognizer: Recognizer;
  private readonly heard = new Map<number, { at: number; sense: Sense }[]>();
  private readonly gaits = new Map<number, GaitMeter>();
  private readonly lookedAt = new Map<number, number>();
  /** สิ่งที่กล้องเราเห็นในแต่ละรอบ ส่งให้เพื่อนใช้ระบุตัวเรา ทิศเทียบกับโลก หันกล้องแล้วยังใช้ได้ */
  private views: { at: number; halfFov: number; sees: { trackId: number; bearing: number; range: number }[] }[] = [];

  constructor(
    private readonly ids: readonly number[],
    shifts: Shifts = new Map(),
    /** เราคือผู้เล่นคนไหน */
    me: number | null = null,
  ) {
    this.recognizer = new Recognizer(ids, CONFIG.recognition, shifts, me);
  }

  /** เซนเซอร์ของเพื่อนมาถึง */
  hear(id: number, sense: Sense, now: number): void {
    const log = this.heard.get(id) ?? [];
    log.push({ at: now, sense });
    this.heard.set(id, log.filter((h) => now - h.at < 2000));
  }

  /**
   * หาคนเสร็จหนึ่งรอบ
   * @param at เวลาที่ถ่ายเฟรม ผลตรวจจับมาถึงช้ากว่านี้เสมอ
   */
  see(tracker: Tracker, eye: Eye, span: Span, at: number): void {
    const sightings = this.observe(tracker, eye, at, []);
    if (eye.yaw === null) {
      this.views = [];
      return;
    }
    // รอบที่ส่องข้างเดียวไม่ครอบกลางภาพ บอกไม่ได้ว่าใครไม่อยู่
    const halfFov = Math.atan(Math.max(0, Math.min(span.centreX - span.left, span.right - span.centreX)) / eye.focalPx);
    this.views = this.views.filter((v) => at - v.at < CONFIG.recognition.viewSpanMs);
    this.views.push({ at, halfFov, sees: sightings.filter((s) => s.seen).map(({ trackId, bearing, range }) => ({ trackId, bearing, range })) });
  }

  /** ดูท่าทางของคนที่หาเจอแล้วเสร็จหนึ่งรอบ */
  study(tracker: Tracker, studied: readonly Track[], eye: Eye, at: number): void {
    this.observe(tracker, eye, at, studied);
  }

  private observe(tracker: Tracker, eye: Eye, at: number, studied: readonly Track[]): Sighting[] {
    const latest = Math.max(...tracker.tracks.map((t) => t.seenAt));
    const sightings = tracker.tracks.filter((t) => tracker.live(t) && at - t.seenAt < CONFIG.recognition.staleMs).map((t) => {
      const looked = studied.includes(t);
      const seen = t.seenAt === latest;
      return {
        trackId: t.id,
        bearing: tracker.bearingOf(t, at),
        range: rangeOf(t.look?.torso ?? t.size, eye.focalPx),
        ...this.posture(t, looked, at),
        seen,
        origins: seen && latest === at ? t.origins : undefined,
      };
    });
    if (eye.yaw !== null) this.recognizer.observe(sightings, this.ids.map((id) => this.recall(id, at)), at, eye);
    return sightings;
  }

  /** ท่าทางนับเป็นหลักฐานเฉพาะรอบที่เพิ่งดู เพราะต้องเทียบกับเซนเซอร์ตอนเดียวกัน */
  private posture(t: Track, looked: boolean, at: number): Pick<Sighting, 'facing' | 'hands' | 'walking' | 'lookMs'> {
    const { look } = t;
    if (!looked || !look) return { facing: null, hands: null, walking: null, lookMs: 0 };
    const gait = this.gaits.get(t.id) ?? new GaitMeter();
    this.gaits.set(t.id, gait);
    gait.add(look.stride, at);
    const lookMs = at - (this.lookedAt.get(t.id) ?? at - 100);
    this.lookedAt.set(t.id, at);
    return { facing: look.turn === null ? null : look.yaw + Math.PI + look.turn, hands: look.hands, walking: gait.read(at), lookMs };
  }

  /** ข้อความเซนเซอร์ของเครื่องเรา ปัดเศษให้สั้น */
  report(yaw: number | null, frame: Frame, walking: number | null, now: number): Sense {
    const views = this.views.filter((v) => now - v.at < CONFIG.recognition.staleMs);
    // คนเดียวกันใช้รอบล่าสุดที่เห็น
    const sees = new Map(views.flatMap((v) => v.sees.map((s) => [s.trackId, s] as const)));
    return {
      yaw: yaw === null ? null : short(yaw),
      north: frame.north === null ? null : short(frame.north),
      zero: frame.zero,
      walking: walking === null ? null : short(walking),
      halfFov: short(Math.max(0, ...views.map((v) => v.halfFov))),
      sees: [...sees.values()].slice(-CONFIG.recognition.maxSees).map(({ trackId, bearing, range }) => {
        const { claim } = this.recognizer.verdict(trackId, now);
        return { bearing: short(bearing), range: short(range), ...(claim !== null && { id: claim }) };
      }),
    };
  }

  /** ทิศล่าสุดของเพื่อนเมื่อนับจากศูนย์ของเรา และแน่แค่ไหน */
  yawOf(id: number, now: number): { yaw: number; sure: number } | null {
    const last = this.heard.get(id)?.at(-1);
    const shift = this.recognizer.shiftOf(id);
    if (!last || !shift || last.sense.yaw === null || now - last.at >= CONFIG.recognition.senseStaleMs) return null;
    return { yaw: turnBetween(last.sense.yaw + shift.shift, 0), sure: shift.sure };
  }

  /**
   * คนที่ยิงโดนเราอยู่ทางไหน นับจากศูนย์ของเรา null คือบอกไม่ได้
   * เขาเล็งมาหาเรา เราจึงมองไปหาเขาในทิศตรงข้ามกับที่เครื่องเขาหันตอนเหนี่ยวไก
   */
  attackerAt(id: number, firedAt: number, now: number): number | null {
    const yaw = this.recall(id, firedAt)?.yaw ?? null;
    const shift = this.recognizer.shiftOf(id);
    if (yaw !== null && shift && shift.sure >= CONFIG.recognition.shiftSure) return turnBetween(yaw + shift.shift + Math.PI, 0);
    return this.recognizer.placeOf(id, now);
  }

  /** เรดาร์: ผู้เล่นคนนี้อยู่ทางไหน นับจากศูนย์ของเรา null คือไม่มีข่าว */
  whereIs(id: number, now: number): number | null {
    return this.recognizer.whereIs(id, now, CONFIG.skills.newsMs);
  }

  /** รู้ทิศของเพื่อนคนไหนแล้วบ้างไหม */
  get oriented(): boolean {
    return this.ids.some((id) => (this.recognizer.shiftOf(id)?.sure ?? 0) >= CONFIG.recognition.shiftSure);
  }

  verdict(trackId: number, now: number): Verdict {
    return this.recognizer.verdict(trackId, now);
  }

  /** ยังไม่รู้ว่าใคร แต่น่าจะไม่ใช่ผู้เล่น */
  outsider(trackId: number, now: number): boolean {
    const { id, odds } = this.verdict(trackId, now);
    const player = total(odds);
    return id === null && player > 0 && 1 - player >= CONFIG.recognition.outsider;
  }

  /** ผู้เล่นที่น่าจะใช่ที่สุดแม้ยังไม่มั่นใจ null คือแทบแน่ใจว่าเป็นคนนอก undefined คือยังไม่มีข้อมูล */
  likely(trackId: number, now: number): number | null | undefined {
    const { odds } = this.verdict(trackId, now);
    const player = total(odds);
    if (player <= 0) return undefined;
    return 1 - player >= CONFIG.recognition.surelyOutsider ? null : this.ids[odds.indexOf(Math.max(...odds))]!;
  }

  forget(trackIds: readonly number[]): void {
    this.recognizer.forget(trackIds);
    for (const id of trackIds) {
      this.gaits.delete(id);
      this.lookedAt.delete(id);
    }
  }

  /** เซนเซอร์ของเพื่อนตอนเดียวกับที่เราถ่ายภาพ เผื่อเวลาเดินทางของข้อความ */
  private recall(id: number, capturedAt: number): Sense | null {
    const { travelMs, senseStaleMs } = CONFIG.recognition;
    const wanted = capturedAt + travelMs;
    const log = this.heard.get(id) ?? [];
    const best = log.reduce<(typeof log)[number] | null>((a, b) => (!a || Math.abs(b.at - wanted) < Math.abs(a.at - wanted) ? b : a), null);
    return best && Math.abs(best.at - wanted) < senseStaleMs ? best.sense : null;
  }
}

const short = (x: number) => Math.round(x * 1000) / 1000;

const total = (odds: readonly number[]): number => odds.reduce((sum, x) => sum + x, 0);
