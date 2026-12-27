import type { Frame } from '../ffmpeg';

export interface CachedKeyframe extends Frame {
  readFrom: number;
  readTo: number;
  previous: number;
  next: number;
}

// Each probe returns sorted packets from a single interval. Retain its evidence of adjacency
// even when another probe overlaps it or an old cache entry is later evicted.
export function cacheKeyframeRead(frames: Frame[], existing: Record<string, CachedKeyframe> = {}) {
  const result = { ...existing };
  if (frames.length === 0) return result;
  const readFrom = frames[0]!.time;
  const readTo = frames.at(-1)!.time;
  const keys = frames.filter((frame) => frame.keyframe).filter((frame, i, all) => frame.time !== all[i - 1]?.time);
  keys.forEach((frame, i) => {
    const old = existing[frame.time];
    result[frame.time] = {
      ...frame,
      readFrom: Math.min(readFrom, old?.readFrom ?? Infinity),
      readTo: Math.max(readTo, old?.readTo ?? -Infinity),
      previous: Math.max(keys[i - 1]?.time ?? -Infinity, old?.previous ?? -Infinity),
      next: Math.min(keys[i + 1]?.time ?? Infinity, old?.next ?? Infinity),
    };
  });
  return result;
}

export function findAdjacentKeyframeTime(frames: CachedKeyframe[], time: number, direction: number) {
  let nearest: number | undefined;
  for (const frame of frames) {
    if (frame.time === time) return time;
    if (direction > 0) {
      if (frame.time > time && frame.readFrom <= time && frame.previous < time
        && (nearest == null || frame.time < nearest)) nearest = frame.time;
    } else if (frame.time < time && time <= frame.readTo && time < frame.next
      && (nearest == null || frame.time > nearest)) nearest = frame.time;
  }
  return nearest;
}
