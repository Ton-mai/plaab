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
  /** กลางภาพและความกว้างส่วนที่ตรวจ เป็นพิกเซลวิดีโอ */
  centreX: number;
  width: number;
}

/** รวมภาพจากกล้องเรากับเซนเซอร์ที่เพื่อนส่งมา แล้วบอกว่าใครเป็นใคร */
export class Spotter {
  private readonly recognizer: Recognizer;
  private readonly heard = new Map<number, { at: number; sense: Sense }[]>();
  private readonly gaits = new Map<number, GaitMeter>();
  /** สิ่งที่กล้องเราเห็น ส่งให้เพื่อนใช้ระบุตัวเรา */
  private view: Pick<Sense, 'sees' | 'halfFov'> & { at: number } = { sees: [], halfFov: 0, at: -Infinity };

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
    const halfFov = Math.atan(eye.width / 2 / eye.focalPx);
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
    this.view = { sees: yaw === null ? [] : sightings.map(({ bearing, range }) => ({ bearing, range })), halfFov, at: capturedAt };
    if (yaw === null) return;
    this.recognizer.observe(sightings, this.ids.map((id) => this.recall(id, capturedAt)), capturedAt, eye);
  }

  /** ข้อความเซนเซอร์ของเครื่องเรา ปัดเศษให้สั้น */
  report(yaw: number | null, frame: Frame, walking: number | null, now: number): Sense {
    const { sees, halfFov, at } = this.view;
    return {
      yaw: yaw === null ? null : short(yaw),
      north: frame.north === null ? null : short(frame.north),
      zero: frame.zero,
      walking: walking === null ? null : short(walking),
      halfFov: short(halfFov),
      sees: now - at < CONFIG.recognition.staleMs ? sees.map(({ bearing, range }) => ({ bearing: short(bearing), range: short(range) })) : [],
    };
  }

  /** ทิศล่าสุดของเพื่อนเมื่อนับจากศูนย์ของเรา และแน่แค่ไหน */
  yawOf(id: number, now: number): { yaw: number; sure: number } | null {
    const last = this.heard.get(id)?.at(-1);
    const shift = this.recognizer.shiftOf(id);
    if (!last || !shift || last.sense.yaw === null || now - last.at >= CONFIG.recognition.senseStaleMs) return null;
    return { yaw: turnBetween(last.sense.yaw + shift.shift, 0), sure: shift.sure };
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
