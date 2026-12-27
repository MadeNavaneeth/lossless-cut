import { expect, test } from 'vitest';

import { cacheKeyframeRead, findAdjacentKeyframeTime } from './keyframeCache';

const packet = (time: number, keyframe = true) => ({ time, keyframe, createdAt: new Date(0) });
const find = (cache: ReturnType<typeof cacheKeyframeRead>, time: number, direction: number) => findAdjacentKeyframeTime(Object.values(cache), time, direction);

test('stepping at a probe boundary does not jump to a distant cached keyframe', () => {
  const cache = cacheKeyframeRead([packet(1800), packet(1802)], cacheKeyframeRead([packet(0), packet(2), packet(4)]));
  expect(find(cache, 4.04, 1)).toBeUndefined();
  expect(find(cache, 1799.96, -1)).toBeUndefined();
  expect(find(cache, 2.04, 1)).toBe(4);
  expect(find(cache, 1801.96, -1)).toBe(1800);
});

test('a bridging read enables stepping without an arbitrary GOP length limit', () => {
  const cache = cacheKeyframeRead([packet(4), packet(1800)], cacheKeyframeRead([packet(0), packet(2), packet(4)]));
  expect(find(cache, 4.04, 1)).toBe(1800);
  expect(find(cache, 1799.96, -1)).toBe(4);
  for (const direction of [-1, 1]) expect(find(cache, 4, direction)).toBe(4);
});

test('narrow overlapping probes retain previously read coverage up to the first and last packets', () => {
  const cache = cacheKeyframeRead([packet(5)], cacheKeyframeRead([packet(1, false), packet(5), packet(10, false)]));
  expect(find(cache, 1, 1)).toBe(5);
  expect(find(cache, 10, -1)).toBe(5);
  expect(find(cache, 0.99, 1)).toBeUndefined();
  expect(find(cache, 10.01, -1)).toBeUndefined();
});

test('a removed cache entry cannot cause a step past the missing keyframe', () => {
  const { 3: omitted, ...kept } = cacheKeyframeRead([packet(0), packet(3), packet(6)]);
  expect(omitted?.time).toBe(3);
  for (const direction of [-1, 1]) expect(find(kept, 3, direction)).toBeUndefined();
  expect(find(kept, 2.99, 1)).toBeUndefined();
  expect(find(kept, 3.01, -1)).toBeUndefined();
});
