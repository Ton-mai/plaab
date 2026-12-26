import { CONFIG } from '../config';
import { contains, overlap, turnBetween, type Gaze, type Lens, type Point, type Rect } from './geometry';
import { fitOf, readPosture, shapeOf, type Cut, type Shape } from './hitbox';
import type { Pose } from './pose';

/** กรอบหนึ่งกรอบจากตัวหาคน พิกเซลวิดีโอ */
export interface Found {
  box: Rect;
  score: number;
}

/** x, y, กว้าง, สูง, ความมั่นใจ ต่อคน */
export const BOX_STRIDE = 5;

/** แปลงผลดิบ (สัดส่วน 0-1 ของส่วนที่ส่งไปตรวจ) เป็นพิกเซลวิดีโอเต็มภาพ กรอบที่ล้นออกไปถูกตัดให้พอดี */
export function decodeBoxes(data: Float32Array, region: Rect = { x: 0, y: 0, width: 1, height: 1 }): Found[] {
  return Array.from({ length: Math.floor(data.length / BOX_STRIDE) }, (_, i) => {
    const [x, y, width, height, score] = data.subarray(i * BOX_STRIDE, (i + 1) * BOX_STRIDE) as unknown as [number, number, number, number, number];
    const box = { x: region.x + x * region.width, y: region.y + y * region.height, width: width * region.width, height: height * region.height };
    return { box: overlap(box, region), score };
  }).filter((f): f is Found => f.box !== null);
}

/** กล้องตอนนี้ */
export interface Camera {
  gaze: Gaze | null;
  lens: Lens;
}

/** กรอบเป็นมุมในห้อง คนที่ยืนนิ่งได้ค่าเดิมแม้กล้องหันไปมา yaw บวกคือซ้าย tilt บวกคือเงย */
interface Spot {
  at: number;
  yaw: number;
  tilt: number;
  halfWidth: number;
  halfHeight: number;
}

/** โครงร่างที่อ่านได้ครั้งล่าสุด */
export interface Look {
  at: number;
  /** อกหันไปทางไหน เรเดียน 0 คือหันหากล้อง บวกคือหันไปทางขวาของภาพ null คือดูไม่ออก */
  turn: number | null;
  /** มือ เท้า และความยาวลำตัวในภาพ (พิกเซลวิดีโอ) null คือไม่เห็น */
  hands: number | null;
  stride: Point | null;
  torso: number | null;
  /** จุดร่างกายและหัวเป็นมุมในห้อง และกลางตัวตอนนั้น */
  points: { yaw: number; tilt: number; visibility: number }[];
  head: Spot | null;
  yaw: number;
}

export interface Track {
  id: number;
  /** เวลาที่ถ่ายเฟรมล่าสุดที่เห็นคนนี้ */
  seenAt: number;
  cut: Cut;
  look: Look | null;
  /**
   * คนนี้อาจเป็นร่องรอยไหนในเฟรมก่อน คนเดินบังกันอาจถูกจับคู่ผิดตัวได้
   * น้ำหนักรวมไม่เกิน 1 ส่วนที่ขาดคือโอกาสที่เป็นคนใหม่
   */
  origins: Origin[];
  /** ตำแหน่งย้อนหลังสั้น ๆ เก่าไปใหม่ */
  trail: Spot[];
  /** ความยาวลำตัวตอนเห็นล่าสุด พิกเซลวิดีโอ และเป็นกี่เท่าของที่ประมาณจากกรอบ */
  size: number;
  build: number;
  /** เห็นมากี่ครั้ง เคยเห็นชัดสุดแค่ไหน และหาไม่เจอติดกันกี่ครั้ง */
  hits: number;
  clearest: number;
  missed: number;
  /** ถูกคนอื่นบังอยู่ */
  hidden: boolean;
}

export interface Origin {
  trackId: number;
  weight: number;
}

/** คนหนึ่งคน ณ เวลาหนึ่ง พิกเซลวิดีโอ */
export interface Placed {
  box: Rect;
  /** ความยาวลำตัวโดยประมาณ ใช้เทียบใกล้ไกล */
  size: number;
  shape: Shape;
}

type TrackingConfig = typeof CONFIG.tracking;

/**
 * จับคู่คนในเฟรมใหม่กับคนเดิม แล้วบอกได้ว่าคนนั้นอยู่ตรงไหนของภาพ ณ เวลาใดก็ได้
 * เวลาที่ผ่านมาแล้วดูจากเฟรมก่อนและหลัง เวลาที่ยังไม่มีภาพเดาจากความเร็วที่เดิน
 */
export class Tracker {
  private list: Track[] = [];
  private nextId = 1;
  private lastGaze: Gaze = { yaw: 0, tilt: 0 };

  constructor(private readonly cfg: TrackingConfig = CONFIG.tracking) {}

  get tracks(): readonly Track[] {
    return this.list;
  }

  /**
   * ผลจากตัวหาคน
   * @param region ส่วนของภาพที่ดูรอบนี้ คนที่อยู่นอกส่วนนี้ไม่ถือว่าหาย
   * @returns id ของคนที่เพิ่งถูกลืม
   */
  find(found: readonly Found[], region: Rect, frame: Rect, at: number, camera: Camera): number[] {
    const gaze = this.gazeOf(camera);
    const { lens } = camera;
    const boxes = this.distinct(found).map((f) => ({ ...f, touch: touching(f.box, region, this.cfg.edge) }));
    const before = this.list.map((track) => ({ track, box: this.boxAt(track, at, gaze, lens) }));

    const pairs = before.flatMap(({ track, box }) => {
      if (!overlap(box, region)) return [];
      return boxes.flatMap((f, index) => {
        const cost = mismatch(box, track.cut, f.box, f.touch);
        const limit = f.score >= this.cfg.newScore ? this.cfg.maxJump : this.cfg.maxJumpFaint;
        return cost <= limit ? [{ track, index, cost, box }] : [];
      });
    });
    pairs.sort((a, b) => a.cost - b.cost);

    const origins = boxes.map((f) => this.origins(f, before, at));
    const taken = new Set<Track>();
    const matched = new Set<number>();
    for (const { track, index, box } of pairs) {
      if (taken.has(track) || matched.has(index)) continue;
      taken.add(track);
      matched.add(index);
      const { box: seen, score } = boxes[index]!;
      const { whole, cut } = this.complete(seen, box, region, frame, track.cut);
      track.trail = [...track.trail.filter((s) => at - s.at < this.cfg.trailMs && s.at < at), blend(this.spotAt(track, at), spotOf(whole, at, gaze, lens), this.cfg.smoothing)];
      Object.assign(track, { seenAt: at, cut, size: estimate(whole, cut) * track.build, origins: origins[index]!, hits: track.hits + 1, clearest: Math.max(track.clearest, score), missed: 0, hidden: false });
    }

    boxes.forEach(({ box, score, touch }, index) => {
      if (matched.has(index) || score < this.cfg.newScore || this.partOfKnown(box, before, region, at)) return;
      this.list.push({
        id: this.nextId++, seenAt: at, cut: touch, look: null, origins: origins[index]!, trail: [spotOf(box, at, gaze, lens)],
        size: estimate(box, touch), build: 1, hits: 1, clearest: score, missed: 0, hidden: false,
      });
    });

    const current = this.list.filter((t) => t.seenAt === at).map((t) => this.boxAt(t, at, gaze, lens));
    for (const { track, box } of before) {
      if (track.seenAt === at) continue;
      // ทับกับคนที่เห็นอยู่: ถูกบัง หรือเป็นคนเดียวกันที่จับคู่พลาด จำไว้แต่ไม่ให้เป็นเป้าซ้อน
      const expected = this.expected(track, box, region);
      // รอบที่ส่องแค่กลางจอบอกไม่ได้ว่าเขาพ้นที่บังแล้ว ให้ถูกบังต่อไปก่อน
      if (current.some((c) => shared(c, box) > this.cfg.hiddenShare)) track.hidden = true;
      else if (expected) track.hidden = false;
      if (expected) track.missed += 1;
    }
    const forgotten = this.list.filter((t) => at - t.seenAt > this.cfg.forgetMs).map((t) => t.id);
    this.list = this.list.filter((t) => !forgotten.includes(t.id));
    return forgotten;
  }

  /** ผลจากตัวดูท่าทาง จับเข้ากับคนที่หาเจอแล้ว โครงที่ไม่ตรงกับใครคือโมเดลวาดมั่ว คืนคนที่ได้โครงใหม่ */
  study(poses: readonly Pose[], turns: readonly number[], at: number, camera: Camera): Track[] {
    const gaze = this.gazeOf(camera);
    const { lens } = camera;
    const studied: Track[] = [];
    const fits = poses.flatMap((pose, index) => {
      const posture = readPosture(pose);
      if (!posture) return [];
      return this.list.map((track) => ({ track, index, pose, posture, box: this.boxAt(track, at, gaze, lens) }))
        .map((f) => ({ ...f, fit: fitOf(pose, f.box), off: Math.abs(chestX(pose) - (f.box.x + f.box.width / 2)) / f.box.width }))
        .filter((f) => f.fit >= this.cfg.minFit && f.off < 0.5 && at - f.track.seenAt < this.cfg.forgetMs);
    });
    fits.sort((a, b) => b.fit - b.off - (a.fit - a.off));
    const used = new Set<number>();
    for (const { track, index, pose, posture, box } of fits) {
      if (used.has(index) || studied.includes(track)) continue;
      used.add(index);
      studied.push(track);
      const { head, stride } = posture;
      // อ่านทิศอกไม่ได้ แปลว่าลำตัวที่โมเดลวาดเป็นการเดา ใช้ได้แค่หัวกับเท้า
      const sound = Number.isFinite(turns[index]);
      const [hands, torso] = sound ? [posture.hands, posture.torso] : [null, null];
      const middle = head && { x: head.x + head.width / 2, y: head.y + head.height / 2 };
      if (!track.hidden) this.follow(track, pose, box, at, gaze, lens);
      const { cut } = track;
      if (torso && !cut.top && !cut.bottom) {
        const ratio = Math.max(0.6, Math.min(1.6, torso / estimate(box, cut)));
        track.build += (ratio - track.build) * 0.3;
      }
      track.look = {
        at,
        turn: sound ? turns[index]! : null,
        hands,
        stride,
        torso,
        points: pose.map((p) => ({ ...angleOf(p, gaze, lens), visibility: p.visibility })),
        head: head && middle && contains(grown(box, 0.1), middle) ? spotOf(head, at, gaze, lens) : null,
        yaw: this.spotAt(track, at).yaw,
      };
    }
    return studied;
  }

  /** เห็นท่าทางแปลว่าเขายังอยู่ เลื่อนกรอบไปหาอก ไม่ต้องรอรอบหาคน */
  private follow(track: Track, pose: Pose, box: Rect, at: number, gaze: Gaze, lens: Lens): void {
    if (at <= track.seenAt) return;
    const { cut } = track;
    const both = [11, 12].every((i) => pose[i]!.visibility >= CONFIG.hitbox.minVisibility);
    const off = cut.left || cut.right || !both ? 0 : (chestX(pose) - (box.x + box.width / 2)) * this.cfg.follow;
    track.trail = [...track.trail.filter((s) => at - s.at < this.cfg.trailMs && s.at < at), spotOf({ ...box, x: box.x + off }, at, gaze, lens)];
    Object.assign(track, { seenAt: at, missed: 0, hits: track.hits + 1, origins: [{ trackId: track.id, weight: 1 }] });
  }

  /** คนนี้ยังเอามาเป็นเป้าได้ไหม */
  live(track: Track): boolean {
    return !track.hidden && track.missed < this.cfg.missesAllowed && (track.hits > 1 || track.clearest >= this.cfg.sureScore);
  }

  /** คนนี้อยู่ตรงไหนของภาพ ณ เวลานั้น เมื่อกล้องเป็นแบบ camera */
  place(track: Track, at: number, camera: Camera): Placed {
    const gaze = this.gazeOf(camera);
    const box = this.boxAt(track, at, gaze, camera.lens);
    const size = estimate(box, track.cut) * track.build;
    const { look } = track;
    const fresh = look?.head && Math.abs(at - look.at) < this.cfg.lookMs;
    const head = fresh ? rectOf({ ...look.head!, yaw: look.head!.yaw + turnBetween(this.spotAt(track, at).yaw, look.yaw) }, gaze, camera.lens) : null;
    return { box, size, shape: shapeOf(box, track.cut, size, head) };
  }

  /** โครงร่างล่าสุด เลื่อนตามคนและกล้อง ใช้วาดในโหมด debug */
  poseOf(track: Track, at: number, camera: Camera): Pose | null {
    const { look } = track;
    if (!look) return null;
    const gaze = this.gazeOf(camera);
    const moved = turnBetween(this.spotAt(track, at).yaw, look.yaw);
    return look.points.map((p) => ({ ...pointOf({ yaw: p.yaw + moved, tilt: p.tilt }, gaze, camera.lens), visibility: p.visibility }));
  }

  /** ทิศของกลางตัวในห้อง เรเดียน นับจากศูนย์ของเซนเซอร์ */
  bearingOf(track: Track, at: number): number {
    return this.spotAt(track, at).yaw;
  }

  /** ไม่มีเซนเซอร์หรือก้มเครื่องอยู่ ถือว่ากล้องยังหันทางเดิม */
  private gazeOf({ gaze }: Camera): Gaze {
    if (gaze) this.lastGaze = gaze;
    return gaze ?? this.lastGaze;
  }

  private boxAt(track: Track, at: number, gaze: Gaze, lens: Lens): Rect {
    return rectOf(this.spotAt(track, at), gaze, lens);
  }

  private spotAt(track: Track, at: number): Spot {
    const { trail } = track;
    const last = trail.at(-1)!;
    const next = trail.findIndex((s) => s.at >= at);
    if (next > 0) return blend(trail[next - 1]!, trail[next]!, (at - trail[next - 1]!.at) / (trail[next]!.at - trail[next - 1]!.at));
    if (next === 0) return trail[0]!;
    const { leadMs, speedMs, trustSpeed } = this.cfg;
    // กรอบที่ขอบภาพตัด กลางกรอบเลื่อนเองตามกล้อง ไม่ใช่คนเดิน
    const start = trail.find((s) => last.at - s.at <= speedMs)!;
    if (track.cut.left || track.cut.right || last.at - start.at < 80) return last;
    const speed = turnBetween(last.yaw, start.yaw) / (last.at - start.at);
    return { ...last, yaw: last.yaw + speed * trustSpeed * Math.min(leadMs, at - last.at) };
  }

  /** ด้านที่ถูกส่วนที่ส่องตัดไว้ ใช้ขอบเดิมที่เคยเห็น ด้านที่ถูกขอบภาพตัด จำไว้ว่าตัวจริงยาวกว่านั้น */
  private complete(seen: Rect, known: Rect, region: Rect, frame: Rect, before: Cut): { whole: Rect; cut: Cut } {
    const [near, far] = [region.width * this.cfg.edge, region.height * this.cfg.edge];
    const touch = touching(seen, region, this.cfg.edge);
    const inner = {
      left: region.x > frame.x + near,
      right: region.x + region.width < frame.x + frame.width - near,
      top: region.y > frame.y + far,
      bottom: region.y + region.height < frame.y + frame.height - far,
    };
    const x = touch.left && inner.left ? Math.min(seen.x, known.x) : seen.x;
    const y = touch.top && inner.top ? Math.min(seen.y, known.y) : seen.y;
    const right = Math.max(seen.x + seen.width, touch.right && inner.right ? known.x + known.width : 0);
    const bottom = Math.max(seen.y + seen.height, touch.bottom && inner.bottom ? known.y + known.height : 0);
    const cut: Cut = {
      left: touch.left && (x > seen.x - near || before.left),
      right: touch.right && (right < seen.x + seen.width + near || before.right),
      top: touch.top && (y > seen.y - far || before.top),
      bottom: touch.bottom && (bottom < seen.y + seen.height + far || before.bottom),
    };
    return { whole: { x, y, width: right - x, height: bottom - y }, cut };
  }

  /** กรอบใหม่ในส่วนที่ส่อง อาจเป็นแค่ท่อนหนึ่งของคนที่ตัวใหญ่กว่าส่วนที่ส่อง */
  private partOfKnown(box: Rect, known: readonly { track: Track; box: Rect }[], region: Rect, at: number): boolean {
    return known.some(({ track, box: whole }) => {
      if (track.seenAt === at || !this.live(track) || area(overlap(whole, region) ?? NOTHING) > area(whole) * 0.6) return false;
      return area(overlap(box, whole) ?? NOTHING) > area(box) * 0.8;
    });
  }

  /** ถ้าเขายังอยู่ รอบนี้ควรเห็นไหม คนที่เล็กเกินไปในส่วนที่ส่องอาจแค่มองไม่เห็น */
  private expected({ cut }: Track, box: Rect, region: Rect): boolean {
    // คนที่ยืนชิดจนหัวหลุดจอ ตัวหาคนพลาดเป็นช่วง ๆ ทั้งที่เขายังอยู่
    if (cut.top && box.height > region.height * this.cfg.closeUp) return false;
    const inside = overlap(box, region);
    if (!inside || inside.width * inside.height < box.width * box.height * 0.6) return false;
    return box.height > region.height * this.cfg.smallest && box.width > region.width * this.cfg.smallest * 0.25;
  }

  /** ตัวหาคนอาจคืนคนเดียวกันมาหลายกรอบ เช่น ทั้งตัวกับเฉพาะหน้า */
  private distinct(found: readonly Found[]): Found[] {
    const { faintScore, sameShare, partShare, partAside } = this.cfg;
    const kept: Found[] = [];
    for (const f of [...found].filter((f) => f.score >= faintScore).sort((a, b) => b.score - a.score)) {
      if (!kept.some((k) => shared(k.box, f.box) > sameShare)) kept.push(f);
    }
    const partOf = (small: Found, big: Found): boolean => {
      const both = overlap(small.box, big.box);
      const [a, b] = [area(small.box), area(big.box)];
      if (small === big || !both || a >= b || area(both) < a * 0.85 || big.score < small.score / 2) return false;
      // กรอบเล็กริมกรอบใหญ่อาจเป็นอีกคนที่โผล่จากข้างหลัง
      return a > b * partShare || Math.abs(middle(small.box).x - middle(big.box).x) < big.box.width * partAside;
    };
    return kept.filter((f) => !kept.some((k) => partOf(f, k)));
  }

  /** ชั่งว่ากรอบนี้มาจากร่องรอยไหน ยิ่งไม่เห็นนาน ยิ่งไปได้ไกล และยิ่งไม่แน่ใจ */
  private origins({ box, touch }: { box: Rect; touch: Cut }, before: readonly { track: Track; box: Rect }[], now: number): Origin[] {
    const { stepBase, stepPerSecond, newcomer } = this.cfg;
    const likely = before.map(({ track, box: old }) => {
      const reach = stepBase + (stepPerSecond * (now - track.seenAt)) / 1000;
      return { trackId: track.id, weight: Math.exp(-0.5 * (mismatch(old, track.cut, box, touch) / reach) ** 2) / reach ** 2 };
    });
    const total = likely.reduce<number>((sum, o) => sum + o.weight, newcomer);
    return likely.map((o) => ({ ...o, weight: o.weight / total })).filter((o) => o.weight > 0.005);
  }
}

const area = (r: Rect) => r.width * r.height;
const NOTHING: Rect = { x: 0, y: 0, width: 0, height: 0 };

/**
 * ความยาวลำตัวโดยประมาณจากกรอบ ค่ากลางที่วัดจากภาพคนจริงทั้งใกล้และไกล
 * กรอบที่ขอบภาพตัดไว้เล็กกว่าตัวจริง แต่คนไม่กว้างเกิน 1.3 และไม่สูงเกิน 3.3 เท่าของลำตัว จึงรู้ว่าอย่างน้อยเท่าไร
 */
const estimate = (box: Rect, cut: Cut) =>
  Math.max(0.5 * Math.sqrt(area(box)), cut.left || cut.right ? box.width / 1.3 : 0, cut.top || cut.bottom ? box.height / 3.3 : 0);

const middle = (r: Rect): Point => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
const grown = (r: Rect, by: number): Rect => ({ x: r.x - r.width * by, y: r.y - r.height * by, width: r.width * (1 + 2 * by), height: r.height * (1 + 2 * by) });

function touching(box: Rect, region: Rect, edge: number): Cut {
  const [near, far] = [region.width * edge, region.height * edge];
  return {
    left: box.x <= region.x + near,
    right: box.x + box.width >= region.x + region.width - near,
    top: box.y <= region.y + far,
    bottom: box.y + box.height >= region.y + region.height - far,
  };
}

/**
 * กรอบใหม่ต่างจากกรอบเดิมแค่ไหน วัดเป็นเท่าของขนาดตัว
 * ด้านที่ถูกขอบตัด ตัวจริงยาวเลยออกไปเท่าไรก็ได้ คนที่กำลังเดินหรือหันเข้าจอจึงยังเป็นคนเดิม แม้กรอบโตขึ้นเรื่อย ๆ
 */
function mismatch(known: Rect, was: Cut, seen: Rect, cut: Cut): number {
  // ขอบใหม่อยู่ถัดออกไปข้างนอกจากขอบเดิมเท่าไร ติดลบคือหดเข้ามา
  const side = (outward: number, wasCut: boolean, isCut: boolean) => (isCut && wasCut ? 0 : isCut ? Math.max(0, outward) : wasCut ? Math.max(0, -outward) : Math.abs(outward));
  const dx = side(known.x - seen.x, was.left, cut.left) + side(seen.x + seen.width - known.x - known.width, was.right, cut.right);
  const dy = side(known.y - seen.y, was.top, cut.top) + side(seen.y + seen.height - known.y - known.height, was.bottom, cut.bottom);
  const [a, b] = [estimate(known, was), estimate(seen, cut)];
  const partial = [was, cut].some((c) => c.left || c.right || c.top || c.bottom);
  return Math.hypot(dx, dy) / 2 / Math.max(a, b) + (partial ? 0 : Math.abs(Math.log(a / b)));
}

/** ส่วนที่ทับกันเทียบกับพื้นที่รวม */
function shared(a: Rect, b: Rect): number {
  const both = overlap(a, b);
  if (!both) return 0;
  const area = both.width * both.height;
  return area / (a.width * a.height + b.width * b.height - area);
}

function chestX(pose: Pose): number {
  const seen = [11, 12].map((i) => pose[i]!).filter((p) => p.visibility >= CONFIG.hitbox.minVisibility);
  return seen.reduce((sum, p) => sum + p.x, 0) / seen.length;
}

function blend(from: Spot, to: Spot, weight: number): Spot {
  const mix = (a: number, b: number) => a + (b - a) * weight;
  return {
    at: to.at,
    yaw: from.yaw + turnBetween(to.yaw, from.yaw) * weight,
    tilt: mix(from.tilt, to.tilt),
    halfWidth: mix(from.halfWidth, to.halfWidth),
    halfHeight: mix(from.halfHeight, to.halfHeight),
  };
}

function angleOf(p: Point, gaze: Gaze, { focalPx, centre }: Lens): Gaze {
  return { yaw: gaze.yaw - Math.atan((p.x - centre.x) / focalPx), tilt: gaze.tilt - Math.atan((p.y - centre.y) / focalPx) };
}

function pointOf(a: Gaze, gaze: Gaze, { focalPx, centre }: Lens): Point {
  const project = (angle: number) => focalPx * Math.tan(Math.max(-1.45, Math.min(1.45, angle)));
  return { x: centre.x + project(turnBetween(gaze.yaw, a.yaw)), y: centre.y + project(gaze.tilt - a.tilt) };
}

function spotOf(r: Rect, at: number, gaze: Gaze, lens: Lens): Spot {
  const a = angleOf(r, gaze, lens);
  const b = angleOf({ x: r.x + r.width, y: r.y + r.height }, gaze, lens);
  return { at, yaw: (a.yaw + b.yaw) / 2, tilt: (a.tilt + b.tilt) / 2, halfWidth: (a.yaw - b.yaw) / 2, halfHeight: (a.tilt - b.tilt) / 2 };
}

function rectOf(s: Spot, gaze: Gaze, lens: Lens): Rect {
  const a = pointOf({ yaw: s.yaw + s.halfWidth, tilt: s.tilt + s.halfHeight }, gaze, lens);
  const b = pointOf({ yaw: s.yaw - s.halfWidth, tilt: s.tilt - s.halfHeight }, gaze, lens);
  return { x: a.x, y: a.y, width: Math.max(1, b.x - a.x), height: Math.max(1, b.y - a.y) };
}
