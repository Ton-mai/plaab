import { CONFIG } from '../config';
import type { Hitbox } from './hitbox';
import { lookSimilarity, type Look } from './look';

export interface Candidate {
  id: number;
  /** หน้าตาของสีเสื้อที่เลือกไว้ */
  looks: readonly Look[];
}

interface Memory {
  /** คะแนนสะสมของแต่ละผู้เล่น หารด้วย weight ได้ค่าเฉลี่ย */
  sums: number[];
  weight: number;
  frames: number;
  seenAt: number;
  /** ผู้เล่นที่เฟรมล่าสุดเหมือนที่สุด */
  latest: number;
  who: number | null;
}

/**
 * ตัดสินว่าคนในภาพเป็นผู้เล่นคนไหนจากสีเสื้อ เฉลี่ยหลายเฟรมก่อนตัดสิน
 * ไม่มั่นใจคืน null เสมอ เพราะยิงโดนผิดคนแย่กว่ายิงไม่นับ
 */
export class Identifier {
  private readonly memory = new Map<number, Memory>();

  constructor(
    private readonly candidates: readonly Candidate[],
    private readonly cfg: typeof CONFIG.identity = CONFIG.identity,
  ) {}

  /** ส่งเฉพาะคนที่เห็นสีเสื้อชัดในเฟรมนี้ */
  observe(seen: readonly { trackId: number; look: Look }[], now: number): void {
    for (const { trackId, look } of seen) {
      const scores = this.candidates.map((c) => Math.max(0, ...c.looks.map((l) => lookSimilarity(l, look))));
      const m = this.memory.get(trackId) ?? { sums: scores.map(() => 0), weight: 0, frames: 0, seenAt: now, latest: 0, who: null };
      const fade = Math.exp(-(now - m.seenAt) / this.cfg.averageMs);
      m.sums = m.sums.map((sum, i) => sum * fade + scores[i]!);
      m.weight = m.weight * fade + 1;
      m.frames += 1;
      m.seenAt = now;
      m.latest = this.candidates[top(scores)[0]]?.id ?? 0;
      this.memory.set(trackId, m);
    }
    this.decide(now);
  }

  forget(trackIds: readonly number[]): void {
    for (const id of trackIds) this.memory.delete(id);
  }

  who(trackId: number, now: number): number | null {
    const m = this.memory.get(trackId);
    return m && now - m.seenAt <= this.cfg.staleMs ? m.who : null;
  }

  /** คะแนนเฉลี่ยตามลำดับผู้เล่น สำหรับ debug */
  scores(trackId: number): number[] {
    const m = this.memory.get(trackId);
    return m ? m.sums.map((sum) => sum / m.weight) : [];
  }

  private decide(now: number): void {
    const { minFrames, minScore, minMargin, keepMargin, staleMs } = this.cfg;
    const claims: { m: Memory; score: number }[] = [];
    for (const [trackId, m] of this.memory) {
      if (now - m.seenAt > staleMs) continue;
      const scores = this.scores(trackId);
      const [first, second] = top(scores);
      const id = this.candidates[first]?.id;
      const score = scores[first] ?? 0;
      const margin = score - (scores[second] ?? 0);
      const sure =
        id !== undefined &&
        m.frames >= minFrames &&
        score >= minScore &&
        margin >= (m.who === id ? keepMargin : minMargin) &&
        // เฟรมล่าสุดแย้ง เช่น สองคนเดินสวนกันแล้วติดตามสลับตัว
        m.latest === id;
      m.who = sure ? id : null;
      if (sure) claims.push({ m, score });
    }
    // คนหนึ่งอยู่ได้ที่เดียว ใครเหมือนกว่าชัดเจนได้ไป ถ้าสูสีไม่ให้ใครเลย
    const beaten = claims.filter((a) => claims.some((b) => b !== a && b.m.who === a.m.who && b.score > a.score - keepMargin));
    for (const { m } of beaten) m.who = null;
  }
}

function top(scores: readonly number[]): [first: number, second: number] {
  const order = scores.map((_, i) => i).sort((a, b) => scores[b]! - scores[a]!);
  return [order[0] ?? 0, order[1] ?? -1];
}

/** มีคนที่อยู่หน้ากว่าบังลำตัวไหม ถ้าบัง สีที่อ่านได้อาจเป็นของคนหน้า */
export function isCovered(box: Hitbox, others: readonly Hitbox[], limit: number = CONFIG.identity.maxCovered): boolean {
  const { center, size } = box;
  const [w, h] = [size * 0.6, size];
  return others.some((o) => {
    if (o === box || o.size <= size || !o.body) return false;
    const x = Math.min(center.x + w / 2, o.body.x + o.body.width) - Math.max(center.x - w / 2, o.body.x);
    const y = Math.min(center.y + h / 2, o.body.y + o.body.height) - Math.max(center.y - h / 2, o.body.y);
    return x > 0 && y > 0 && (x * y) / (w * h) > limit;
  });
}
