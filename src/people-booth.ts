import type { Booth, ShotOutcome } from './booth';
import { CONFIG } from './config';
import type { GunSpec } from './core/guns';
import { HealthBook } from './core/health';
import type { ShotResult } from './core/shooting';
import type { Game } from './game';
import { describeShot, isFaint, isMiss, PeopleWatcher, SecondLook } from './people-watcher';
import type { Overlay } from './ui/overlay';
import type { BodySense } from './vision/body-sense';
import type { Detector } from './vision/detector';

/** โหมดซ้อมกับเพื่อน เครื่องเดียว ทุกคนในภาพเป็นเป้า */
export class PeopleBooth implements Booth {
  readonly watches = true;
  private readonly health = new HealthBook();
  private readonly reviveAt = new Map<number, number>();
  private readonly watcher: PeopleWatcher;
  private readonly late: SecondLook;
  private game: Game | null = null;

  constructor(
    video: HTMLVideoElement,
    view: Overlay,
    detector: Detector,
    private readonly body: BodySense,
    gun: GunSpec,
  ) {
    body.start();
    this.watcher = new PeopleWatcher(video, view, detector, {
      gun,
      lookEveryMs: CONFIG.scan.practiceLookMs,
      personOf: ({ id }, now) => {
        const reviveAt = this.reviveAt.get(id);
        return {
          id,
          hp: this.health.get(id),
          out: this.health.isOut(id),
          reviving: reviveAt === undefined ? null : 1 - (reviveAt - now) / CONFIG.practice.reviveMs,
        };
      },
      onForget: (ids) => ids.forEach((id) => this.revive(id)),
      gazeAt: (time) => body.heading.gaze(time),
    });
    this.late = new SecondLook(this.watcher);
  }

  attach(game: Game): void {
    this.game = game;
  }

  start(now: number): void {
    this.watcher.start(now);
  }

  stop(): void {
    this.body.stop();
  }

  update(now: number, delta: number, zoom: number, aiming: boolean): void {
    this.watcher.update(now, delta, zoom, aiming);
    this.late.update(now);
    for (const [id, at] of this.reviveAt) if (now >= at) this.revive(id);
  }

  private revive(id: number): void {
    this.reviveAt.delete(id);
    this.health.reset(id);
  }

  aimedAt(now: number): 'head' | 'body' | null {
    return this.watcher.aimedAt(now);
  }

  shoot(now: number): ShotOutcome {
    const result = this.watcher.judge(now);
    if (!isMiss(result) && !isFaint(result)) return this.settle(result, now);
    this.late.add(now, (later) => this.game?.report(this.settle(later, performance.now())));
    return { text: '', tone: 'plain', log: describeShot(result) };
  }

  private settle(result: ShotResult, now: number): ShotOutcome {
    const log = describeShot(result);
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

  draw(now: number, overlay: Overlay, debug: boolean): void {
    this.watcher.draw(now, overlay, debug);
  }

  notice(now: number): string {
    return this.watcher.notice(now);
  }

  status(now: number): string {
    return this.watcher.status(now);
  }

  debugLines(now: number): string[] {
    return this.watcher.debugLines(now);
  }
}
