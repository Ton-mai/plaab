import { CONFIG } from '../config';
import { turnBetween } from './geometry';
import { Recognizer, type Frame, type Sense, type Shifts, type Sighting, type Verdict } from './recognizer';
import { GaitMeter, rangeOf } from './senses';
import type { Track } from './tracker';

/** กล้องของเราตอนถ่ายเฟรมนั้น */
export interface Eye extends Frame {
  /** null ถ้าก้มเครื่องอยู่ */
  yaw: number | null;
  focalPx: number;
  /** กลางภาพ และขอบซ้ายขวาของส่วนที่ตรวจ เป็นพิกเซลวิดีโอ */
  centreX: number;
  left: number;
  right: number;
}

/** รวมภาพจากกล้องเรากับเซนเซอร์ที่เพื่อนส่งมา แล้วบอกว่าใครเป็นใคร */
export class Spotter {
  private readonly recognizer: Recognizer;
  private readonly heard = new Map<number, { at: number; sense: Sense }[]>();
  private readonly gaits = new Map<number, GaitMeter>();
  /** สิ่งที่กล้องเราเห็นในแต่ละรอบ ส่งให้เพื่อนใช้ระบุตัวเรา ทิศเทียบกับโลก หันกล้องแล้วยังใช้ได้ */
  private views: { at: number; halfFov: number; sees: { trackId: number; bearing: number; range: number }[] }[] = [];

  constructor(
    private readonly ids: readonly number[],
    shifts: Shifts = new Map(),
  ) {
    this.recognizer = new Recognizer(ids, CONFIG.recognition, shifts);
  }

  /** เซนเซอร์ของเพื่อนมาถึง */
  hear(id: number, sense: Sense, now: number): void {
    const log = this.heard.get(id) ?? [];
    log.push({ at: now, sense });
    this.heard.set(id, log.filter((h) => now - h.at < 2000));
  }

  /** @param capturedAt เวลาที่ถ่ายเฟรม ผลตรวจจับมาถึงช้ากว่านี้เสมอ */
  see(tracks: readonly Track[], eye: Eye, capturedAt: number): void {
    const fresh = tracks.filter((t) => t.seenAt === capturedAt);
    // รอบที่ส่องข้างเดียวไม่ครอบกลางภาพ บอกไม่ได้ว่าใครไม่อยู่
    const halfFov = Math.atan(Math.max(0, Math.min(eye.centreX - eye.left, eye.right - eye.centreX)) / eye.focalPx);
    const { yaw } = eye;
    const sightings = fresh.map((t): Sighting => {
      const gait = this.gaits.get(t.id) ?? new GaitMeter();
      this.gaits.set(t.id, gait);
      gait.add(t.pose, t.box.size, capturedAt);
      const bearing = (yaw ?? 0) - Math.atan((t.box.center.x - eye.centreX) / eye.focalPx);
      return {
        trackId: t.id,
        bearing,
        range: rangeOf(t.pose, t.box.size, eye.focalPx),
        facing: t.turn === null ? null : bearing + Math.PI + t.turn,
        walking: gait.read(capturedAt),
        origins: t.origins,
      };
    });
    if (yaw === null) {
      this.views = [];
      return;
    }
    this.views = this.views.filter((v) => capturedAt - v.at < CONFIG.recognition.viewSpanMs);
    this.views.push({ at: capturedAt, halfFov, sees: sightings.map(({ trackId, bearing, range }) => ({ trackId, bearing, range })) });
    this.recognizer.observe(sightings, this.ids.map((id) => this.recall(id, capturedAt)), capturedAt, eye);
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
      sees: [...sees.values()].slice(-CONFIG.detector.numPoses).map(({ bearing, range }) => ({ bearing: short(bearing), range: short(range) })),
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

  /** รู้ทิศของเพื่อนคนไหนแล้วบ้างไหม */
  get oriented(): boolean {
    return this.ids.some((id) => (this.recognizer.shiftOf(id)?.sure ?? 0) >= CONFIG.recognition.shiftSure);
  }

  verdict(trackId: number, now: number): Verdict {
    return this.recognizer.verdict(trackId, now);
  }

  forget(trackIds: readonly number[]): void {
    this.recognizer.forget(trackIds);
    for (const id of trackIds) this.gaits.delete(id);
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
