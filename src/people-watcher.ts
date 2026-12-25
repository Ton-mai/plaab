import { CONFIG } from './config';
import { coverTransform, videoCapsuleToView, videoRectToView, videoToView, zoomTransform, type CoverTransform } from './core/geometry';
import { DetectionPacer } from './core/pacer';
import type { Gaze, Rect } from './core/geometry';
import { focalLength } from './core/orientation';
import type { GunSpec } from './core/guns';
import { decodePoses } from './core/pose';
import { Scanner } from './core/scanner';
import { evaluateShot, type ShotResult, type ShotTarget } from './core/shooting';
import { carried, Tracker, type Camera, type Track } from './core/tracker';
import { quality } from './quality';
import type { Overlay, OverlayTarget } from './ui/overlay';
import type { Detector } from './vision/detector';

/** ตรวจจับพลาดติดกันกี่ครั้งจึงบอกผู้เล่น */
const FAILURES_BEFORE_NOTICE = 3;
/** ไม่เห็นใครนานเท่านี้จึงขึ้นคำแนะนำ */
const LONELY_MS = 1500;

/** ใครอยู่ตรงนี้ โหมดซ้อมกับห้องหลายเครื่องตอบต่างกัน */
export interface Person extends Pick<OverlayTarget, 'hp' | 'reviving' | 'note'> {
  id: number;
  name?: string;
  /** ยิงไม่เข้า: ออกแล้ว กันยิงอยู่ หรือทีมเดียวกัน */
  out: boolean;
  unsure?: boolean;
}

export interface WatcherOptions {
  gun: GunSpec;
  personOf(track: Track, now: number): Person;
  /** มีผลตรวจจับใหม่ จากภาพส่วน region ที่ถ่ายตอน capturedAt */
  onDetect?(tracks: readonly Track[], capturedAt: number, region: Rect): void;
  onForget?(trackIds: number[]): void;
  /** กล้องหันไปทางไหน ณ เวลานั้น ใช้เลื่อนกรอบตามตอนหันกล้อง null คือไม่มีเซนเซอร์ */
  gazeAt?(time: number): Gaze | null;
}

/** ตรวจจับและติดตามคนในภาพกล้อง ตัดสินว่าเป้าทับใคร ไม่รู้กติกาเลือด */
export class PeopleWatcher {
  private readonly tracker = new Tracker();
  private readonly scanner = new Scanner();
  private readonly pacer: DetectionPacer;
  private detecting = false;
  private lastDetection = 0;
  private detectionGap = 0;
  private roundTrip = 0;
  private failures = 0;
  /** เวลาที่ถ่ายภาพของผลล่าสุด */
  private latestAt = -Infinity;
  private lastPeopleAt = 0;
  private zoom = 1;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly view: Overlay,
    private readonly detector: Detector,
    private readonly options: WatcherOptions,
  ) {
    const { workerDuty, mainThreadDuty } = CONFIG.pacing;
    this.pacer = new DetectionPacer(detector.info.thread === 'worker' ? workerDuty : mainThreadDuty, () => quality.rest);
  }

  start(now: number): void {
    this.lastPeopleAt = now;
  }

  update(now: number, delta: number, zoom: number, aiming: boolean): void {
    this.zoom = zoom;
    this.pacer.onFrame(delta);
    void this.maybeDetect(now, aiming);
  }

  private async maybeDetect(now: number, aiming: boolean): Promise<void> {
    const { video } = this;
    if (this.detecting || now - this.lastDetection < this.pacer.intervalMs) return;
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth === 0) return;

    this.detecting = true;
    if (this.lastDetection > 0) {
      const gap = now - this.lastDetection;
      this.detectionGap = this.detectionGap ? this.detectionGap * 0.8 + gap * 0.2 : gap;
    }
    this.lastDetection = now;
    try {
      const { poses, turns, inferMs, region } = await this.detector.detect(video, this.nextRegion(now, aiming));
      this.failures = 0;
      this.latestAt = now;
      this.pacer.onInference(inferMs);
      const total = performance.now() - now;
      this.roundTrip = this.roundTrip ? this.roundTrip * 0.8 + total * 0.2 : total;
      const forgotten = this.tracker.update(decodePoses(poses, region), now, [...turns], this.camera(now));
      if (forgotten.length > 0) this.options.onForget?.(forgotten);
      this.options.onDetect?.(this.tracker.tracks, now, region);
    } catch (error) {
      this.failures += 1;
      if (this.failures <= FAILURES_BEFORE_NOTICE) console.error('ตรวจจับไม่สำเร็จ', error);
    } finally {
      this.detecting = false;
    }
  }

  /** ส่วนของภาพที่จะตรวจรอบนี้ */
  private nextRegion(now: number, aiming: boolean): Rect {
    const camera = this.camera(now);
    const shot = this.judge(now);
    return this.scanner.next({
      frame: { width: this.video.videoWidth, height: this.video.videoHeight },
      zoom: aiming ? this.options.gun.zoom : 1,
      people: this.tracker.tracks.map((track) => ({ box: carried(track, camera).box, ageMs: now - track.seenAt })),
      onTarget: shot.hit || shot.zone !== undefined || shot.reason === 'already-out',
      slow: this.detectionGap > CONFIG.scan.slowGapMs,
    });
  }

  // ---- ยิง ----

  aimedAt(now: number): 'head' | 'body' | null {
    const result = this.judge(now);
    return result.hit ? result.zone : null;
  }

  /** คนที่เห็นอยู่ตอนนี้ */
  seen(now: number): { trackId: number }[] {
    return this.tracker.tracks.filter((t) => now - t.seenAt <= this.maxAge(now)).map((t) => ({ trackId: t.id }));
  }

  /** ใส่เวลาย้อนหลังได้ จะเลื่อนคนที่เห็นไปอยู่ตรงที่เคยอยู่ในภาพตอนนั้น */
  judge(now: number): ShotResult {
    return evaluateShot({
      aim: this.view.centre,
      gun: this.options.gun,
      targets: this.targets(now),
      minReach: this.view.height * CONFIG.hit.assistMin,
      detectorReady: this.failures < FAILURES_BEFORE_NOTICE,
      maxAgeMs: this.maxAge(now),
    });
  }

  /** เครื่องช้าได้ผลห่างกันกว่าปกติ จึงต้องยอมรับผลที่เก่าขึ้นตาม */
  private maxAge(now: number): number {
    const { maxAgeMs, maxAgeSlowMs, latestAgeMs } = CONFIG.hit;
    // นับเวลาส่งภาพและรอด้วย ไม่อย่างนั้นเครื่องที่ส่งภาพช้าจะเห็นคนแต่ใช้ผลไม่ได้เลย
    const gap = Math.max(this.pacer.intervalMs, this.detectionGap);
    return Math.max(maxAgeMs, Math.min(maxAgeSlowMs, this.roundTrip + 2 * gap), Math.min(latestAgeMs, now - this.latestAt));
  }

  /** ภาพช้ากว่าเซนเซอร์เล็กน้อย จึงใช้ทิศย้อนหลังให้ตรงกับภาพ */
  private camera(now: number): Camera {
    const { videoWidth: width, videoHeight: height } = this.video;
    return {
      gaze: this.options.gazeAt?.(now - CONFIG.recognition.cameraLagMs) ?? null,
      lens: { focalPx: focalLength({ width, height }, CONFIG.camera.longSideFov), centre: { x: width / 2, y: height / 2 } },
    };
  }

  /** โฟกัสเป็นพิกเซลจอ ของที่ลอยในห้องจึงขยับเท่ากับของจริงในภาพ */
  get focalPx(): number {
    const { videoWidth: width, videoHeight: height } = this.video;
    return focalLength({ width, height }, CONFIG.camera.longSideFov) * (this.transform()?.scale ?? 1);
  }

  private transform(): CoverTransform | null {
    const base = coverTransform({ width: this.video.videoWidth, height: this.video.videoHeight }, this.view);
    return base && zoomTransform(base, this.view, this.zoom);
  }

  private targets(now: number): (ShotTarget & { person: Person })[] {
    const t = this.transform();
    if (!t) return [];
    const camera = this.camera(now);
    return this.tracker.tracks.map((track) => ({ box: carried(track, camera).box, seenAt: track.seenAt, person: this.options.personOf(track, now) })).map(({ box, seenAt, person }) => ({
      person,
      id: person.id,
      unsure: person.unsure ?? false,
      head: box.head && videoRectToView(box.head, t),
      body: box.body && videoRectToView(box.body, t),
      limbs: box.limbs.map((limb) => videoCapsuleToView(limb, t)),
      size: box.size * t.scale,
      ageMs: now - seenAt,
      out: person.out,
    }));
  }

  // ---- วาด ----

  draw(now: number, overlay: Overlay, debug: boolean): void {
    const aimed = this.judge(now);
    const visible = this.targets(now).filter((t) => t.ageMs <= this.maxAge(now));
    if (visible.length > 0) this.lastPeopleAt = now;
    // วาดคนไกลก่อน คนใกล้จะได้อยู่บน
    for (const t of visible.sort((a, b) => a.size - b.size)) {
      const target: OverlayTarget = {
        id: t.id,
        head: t.head,
        body: t.body,
        hp: t.person.hp,
        name: t.person.name,
        unsure: t.unsure,
        aimed: aimed.hit && aimed.targetId === t.id,
        reviving: t.person.reviving,
        note: t.person.note,
      };
      if (debug) overlay.hitboxes(target);
      overlay.target(target);
    }
    if (debug) this.drawSkeletons(now, overlay);
  }

  private drawSkeletons(now: number, overlay: Overlay): void {
    const t = this.transform();
    if (!t) return;
    const camera = this.camera(now);
    for (const track of this.tracker.tracks) {
      if (now - track.seenAt > this.maxAge(now)) continue;
      overlay.skeleton(carried(track, camera).pose.map((p) => ({ ...videoToView(p, t), visibility: p.visibility })));
    }
  }

  notice(now: number): string {
    if (this.failures >= FAILURES_BEFORE_NOTICE) return 'ตรวจจับคนไม่ได้ ออกแล้วเริ่มใหม่';
    if (now - this.lastPeopleAt <= LONELY_MS) return '';
    // ยังไม่ได้คำตอบเลย ไม่ใช่ไม่มีคน
    return this.detecting && now - this.lastDetection > LONELY_MS ? 'กำลังเตรียมตัวตรวจจับ รอสักครู่' : 'ยังไม่เห็นคน ให้เห็นหัวและไหล่';
  }

  /** สรุปสั้น ๆ ในหน้าพัก ผู้เล่นแคปจอมาถามได้ */
  status(now: number): string {
    const { video, detector } = this;
    const rate = this.detectionGap ? (1000 / this.detectionGap).toFixed(1) : '0';
    return `กล้อง ${video.videoWidth}x${video.videoHeight} ตรวจจับ ${detector.info.delegate} ${rate} ครั้ง/วินาที ช้า ${Math.round(this.roundTrip)} ms เห็น ${this.seen(now).length} คน`;
  }

  debugLines(now: number): string[] {
    const { info } = this.detector;
    const seen = this.tracker.tracks.filter((t) => now - t.seenAt <= this.maxAge(now));
    const newest = Math.max(...seen.map((t) => t.seenAt));
    return [
      `ตรวจจับ ${this.detectionGap ? (1000 / this.detectionGap).toFixed(1) : '-'} ครั้ง/วิ เว้น ${this.pacer.intervalMs.toFixed(0)} ms`,
      `โมเดล ${this.pacer.inferMs.toFixed(0)} ms รวมส่งภาพและรอ ${this.roundTrip.toFixed(0)} ms`,
      `ทำงานบน ${info.thread} / ${info.delegate}`,
      `เห็น ${seen.length} คน${seen.length ? ` ข้อมูลเก่า ${(now - newest).toFixed(0)} ms` : ''}`,
    ];
  }
}

/**
 * นัดที่ตอนเหนี่ยวไกยังไม่เห็นใครตรงเป้า ภาพที่ถ่ายตอนนั้นอาจยังตรวจไม่เสร็จ
 * ดูผลที่ตามมาอีกครู่เดียว แล้วเทียบกับทิศที่เล็งตอนยิง
 */
export class SecondLook {
  private shots: { at: number; settle: (result: ShotResult) => void }[] = [];

  constructor(private readonly watcher: PeopleWatcher) {}

  add(at: number, settle: (result: ShotResult) => void): void {
    this.shots.push({ at, settle });
  }

  update(now: number): void {
    this.shots = this.shots.filter(({ at, settle }) => {
      const result = this.watcher.judge(at);
      if (isMiss(result) && now - at < CONFIG.hit.secondLookMs) return true;
      settle(result);
      return false;
    });
  }
}

/** ไม่มีใครอยู่ตรงเป้าเลย ต่างจากเห็นคนแต่นับไม่ได้ */
export const isMiss = (r: ShotResult) => !r.hit && r.reason !== 'unsure' && r.reason !== 'already-out';

/** คำอธิบายผลการยิงในแผงดีบัก */
export function describeShot(r: ShotResult): string {
  if (r.hit) return `โดน คน ${r.targetId} ${r.zone === 'head' ? 'หัว' : 'ลำตัว'} -${r.damage}`;
  switch (r.reason) {
    case 'detector-down':
      return 'ไม่โดน: ตัวตรวจจับไม่ทำงาน';
    case 'no-people':
      return 'ไม่โดน: ไม่เห็นคนในภาพ';
    case 'stale':
      return `ไม่โดน: ข้อมูลเก่าเกินไป (${r.ageMs?.toFixed(0)} ms)`;
    case 'outside':
      return `ไม่โดน: เป้าอยู่นอกกรอบ คน ${r.targetId} ห่าง ${r.distance?.toFixed(0)} px`;
    case 'already-out':
      return `ไม่นับ: คน ${r.targetId} ออกแล้ว`;
    case 'unsure':
      return 'ไม่นับ: ไม่แน่ใจว่าเป็นใคร';
  }
}
