import type { Booth, ShotOutcome } from './booth';
import { CONFIG } from './config';
import { coverTransform, videoRectToView, videoToView, zoomTransform, type CoverTransform } from './core/geometry';
import { HealthBook } from './core/health';
import { DetectionPacer } from './core/pacer';
import { decodePoses } from './core/pose';
import { evaluateShot, type ShotResult, type ShotTarget } from './core/shooting';
import { Tracker } from './core/tracker';
import type { Overlay, OverlayTarget } from './ui/overlay';
import type { Detector } from './vision/detector';

/** ตรวจจับพลาดติดกันกี่ครั้งจึงบอกผู้เล่น */
const FAILURES_BEFORE_NOTICE = 3;
/** ไม่เห็นใครนานเท่านี้จึงขึ้นคำแนะนำ */
const LONELY_MS = 1500;

/** โหมดซ้อมกับเพื่อน: ตรวจจับคนในภาพกล้อง */
export class PeopleBooth implements Booth {
  private readonly health = new HealthBook();
  private readonly tracker = new Tracker();
  private readonly pacer: DetectionPacer;
  private readonly reviveAt = new Map<number, number>();
  private detecting = false;
  private lastDetection = 0;
  private detectionGap = 0;
  private roundTrip = 0;
  private failures = 0;
  private lastPeopleAt = 0;
  private zoom = 1;

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly view: Overlay,
    private readonly detector: Detector,
  ) {
    const { workerDuty, mainThreadDuty } = CONFIG.pacing;
    this.pacer = new DetectionPacer(detector.info.thread === 'worker' ? workerDuty : mainThreadDuty);
  }

  start(now: number): void {
    this.lastPeopleAt = now;
  }

  stop(): void {}

  update(now: number, delta: number, zoom: number, aiming: boolean): void {
    this.zoom = zoom;
    this.pacer.onFrame(delta);
    void this.maybeDetect(now, aiming);
    for (const [id, at] of this.reviveAt) {
      if (now < at) continue;
      this.reviveAt.delete(id);
      this.health.reset(id);
    }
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
      const { poses, inferMs, region } = await this.detector.detect(video, now, aiming ? CONFIG.aim.zoom : 1);
      this.failures = 0;
      this.pacer.onInference(inferMs);
      const total = performance.now() - now;
      this.roundTrip = this.roundTrip ? this.roundTrip * 0.8 + total * 0.2 : total;
      for (const id of this.tracker.update(decodePoses(poses, region), now)) {
        this.health.reset(id);
        this.reviveAt.delete(id);
      }
    } catch (error) {
      this.failures += 1;
      if (this.failures <= FAILURES_BEFORE_NOTICE) console.error('ตรวจจับไม่สำเร็จ', error);
    } finally {
      this.detecting = false;
    }
  }

  // ---- ยิง ----

  aimedAt(now: number): 'head' | 'body' | null {
    const result = this.judge(now);
    return result.hit ? result.zone : null;
  }

  shoot(now: number): ShotOutcome {
    const result = this.judge(now);
    const log = describe(result);
    if (!result.hit) return { text: result.reason === 'already-out' ? 'คนนี้ออกแล้ว' : 'พลาด', tone: 'plain', log };

    const { targetId, zone, damage: amount } = result;
    const damage = { amount, zone };
    if (this.health.damage(targetId, amount) === 0) {
      this.reviveAt.set(targetId, now + CONFIG.practice.reviveMs);
      return { text: 'เลือดหมด ออกแล้ว', tone: 'good', damage, sound: 'knockOut', log };
    }
    return zone === 'head'
      ? { text: 'โดนหัว', tone: 'good', damage, sound: 'headHit', log }
      : { text: 'โดนตัว', tone: 'good', damage, sound: 'bodyHit', log };
  }

  private judge(now: number): ShotResult {
    return evaluateShot({
      aim: this.view.centre,
      targets: this.targets(now),
      detectorReady: this.failures < FAILURES_BEFORE_NOTICE,
      maxAgeMs: this.maxAge(),
    });
  }

  /** เครื่องช้าได้ผลห่างกันกว่าปกติ จึงต้องยอมรับผลที่เก่าขึ้นตาม */
  private maxAge(): number {
    return Math.max(CONFIG.hit.maxAgeMs, 2 * this.pacer.intervalMs + this.pacer.inferMs);
  }

  private transform(): CoverTransform | null {
    const base = coverTransform({ width: this.video.videoWidth, height: this.video.videoHeight }, this.view);
    return base && zoomTransform(base, this.view, this.zoom);
  }

  private targets(now: number): ShotTarget[] {
    const t = this.transform();
    if (!t) return [];
    return this.tracker.tracks.map(({ id, box, seenAt }) => ({
      id,
      head: box.head && videoRectToView(box.head, t),
      body: box.body && videoRectToView(box.body, t),
      size: box.size * t.scale,
      ageMs: now - seenAt,
      out: this.health.isOut(id),
    }));
  }

  // ---- วาด ----

  draw(now: number, overlay: Overlay, debug: boolean): void {
    const aimed = this.judge(now);
    const visible = this.targets(now).filter((t) => t.ageMs <= this.maxAge());
    if (visible.length > 0) this.lastPeopleAt = now;
    // วาดคนไกลก่อน คนใกล้จะได้อยู่บน
    for (const t of visible.sort((a, b) => a.size - b.size)) {
      const reviveAt = this.reviveAt.get(t.id);
      const target: OverlayTarget = {
        id: t.id,
        head: t.head,
        body: t.body,
        hp: this.health.get(t.id),
        aimed: aimed.hit && aimed.targetId === t.id,
        reviving: reviveAt === undefined ? null : 1 - (reviveAt - now) / CONFIG.practice.reviveMs,
      };
      if (debug) overlay.hitboxes(target);
      overlay.target(target);
    }
    if (debug) this.drawSkeletons(now, overlay);
  }

  private drawSkeletons(now: number, overlay: Overlay): void {
    const t = this.transform();
    if (!t) return;
    for (const track of this.tracker.tracks) {
      if (now - track.seenAt > this.maxAge()) continue;
      overlay.skeleton(track.pose.map((p) => ({ ...videoToView(p, t), visibility: p.visibility })));
    }
  }

  notice(now: number): string {
    if (this.failures >= FAILURES_BEFORE_NOTICE) return 'ตรวจจับคนไม่ได้ ออกแล้วเริ่มใหม่';
    return now - this.lastPeopleAt > LONELY_MS ? 'ยังไม่เห็นคน ต้องเห็นไหล่และลำตัว' : '';
  }

  debugLines(now: number): string[] {
    const { info } = this.detector;
    const seen = this.tracker.tracks.filter((t) => now - t.seenAt <= this.maxAge());
    const newest = Math.max(...seen.map((t) => t.seenAt));
    return [
      `ตรวจจับ ${this.detectionGap ? (1000 / this.detectionGap).toFixed(1) : '-'} ครั้ง/วิ เว้น ${this.pacer.intervalMs.toFixed(0)} ms`,
      `โมเดล ${this.pacer.inferMs.toFixed(0)} ms รวมส่งภาพและรอ ${this.roundTrip.toFixed(0)} ms`,
      `ทำงานบน ${info.thread} / ${info.delegate}`,
      `เห็น ${seen.length} คน${seen.length ? ` ข้อมูลเก่า ${(now - newest).toFixed(0)} ms` : ''}`,
    ];
  }
}

function describe(r: ShotResult): string {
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
  }
}
