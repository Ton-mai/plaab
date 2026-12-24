/** ท่าทางจากเฟรมหลัก: แต่ละแถวคือ [เวลา 0-1, ค่า...] เรียงตามเวลา */
export type Keys = readonly (readonly [at: number, ...values: number[]])[];

const ease = (t: number) => t * t * (3 - 2 * t);

/** ค่า ณ เวลา t เข้าและออกจากเฟรมหลักแบบนุ่ม */
export function sample(keys: Keys, t: number): number[] {
  const next = keys.findIndex(([at]) => at > t);
  if (next === 0) return keys[0]!.slice(1);
  if (next < 0) return keys.at(-1)!.slice(1);
  const [from, to] = [keys[next - 1]!, keys[next]!];
  const k = ease((t - from[0]) / (to[0] - from[0]));
  return from.slice(1).map((value, i) => value + (to[i + 1]! - value) * k);
}

/** เล่นท่าช่วง from-to ซ้ำหลายรอบจนถึงเวลา until เช่น ใส่ลูกซองทีละนัด คืนเวลาในท่านั้น */
export function repeat(t: number, [from, to, until]: readonly [number, number, number], times: number): number {
  if (t <= from || t >= until) return t;
  const lap = ((t - from) / (until - from)) * times;
  return from + (lap - Math.floor(lap)) * (to - from);
}

/** เวลา (ms) ของเสียงแต่ละจังหวะในการรีโหลดหนึ่งครั้ง เสียงในช่วงที่เล่นซ้ำดังทุกรอบ */
export function cueTimes<Cue>(motion: { cues: readonly (readonly [number, Cue])[]; loop?: readonly [number, number, number] }, laps: number, ms: number): [delayMs: number, cue: Cue][] {
  const { cues, loop } = motion;
  return cues.flatMap(([at, cue]): [number, Cue][] => {
    if (!loop || at < loop[0] || at > loop[1]) return [[at * ms, cue]];
    const [from, to, until] = loop;
    return Array.from({ length: laps }, (_, lap) => [(from + ((lap + (at - from) / (to - from)) * (until - from)) / laps) * ms, cue]);
  });
}
