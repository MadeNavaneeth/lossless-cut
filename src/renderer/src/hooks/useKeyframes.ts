import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import sortBy from 'lodash/sortBy';
import useDebounceOld from 'react-use/lib/useDebounce'; // Want to phase out this
import { useTranslation } from 'react-i18next';

import type { CachedKeyframe } from '../util/keyframeCache';
import { cacheKeyframeRead, findAdjacentKeyframeTime } from '../util/keyframeCache';
// eslint-disable-next-line unicorn-js/consistent-compound-words -- TODO fix (new rule in @mifi/lint-config)
import { readFramesAroundTime, findNearestKeyFrameTime as ffmpegFindNearestKeyFrameTime, readFrames } from '../ffmpeg';
import type { FFprobeStream } from '../../../common/ffprobe';
import { getFrameCountRaw } from '../edlFormats';
import type { HandleError } from '../contexts';


function useKeyframes({ keyframesEnabled, filePath, commandedTime, videoStream, detectedFps, ffmpegExtractWindow, maxKeyframes, currentCutSegOrWholeTimeline, setWorking, setMaxKeyframes, handleError }: {
  keyframesEnabled: boolean,
  filePath: string | undefined,
  commandedTime: number,
  videoStream: FFprobeStream | undefined,
  detectedFps: number | undefined,
  ffmpegExtractWindow: number,
  maxKeyframes: number,
  currentCutSegOrWholeTimeline: { start: number, end: number },
  setWorking: (w: { text: string, abortController?: AbortController } | undefined) => void,
  setMaxKeyframes: (max: number) => void,
  handleError: HandleError,
}) {
  const { t } = useTranslation();

  // eslint-disable-next-line @eslint-react/naming-convention-ref-name -- TODO fix (new rule in @mifi/lint-config)
  const readingKeyframesPromise = useRef<Promise<unknown>>(undefined);
  const latestReadRequestRef = useRef(0);
  const [neighbouringKeyFramesMap, setNeighbouringKeyFrames] = useState<Record<string, CachedKeyframe>>({});

  const neighbouringKeyFrames = useMemo(() => Object.values(neighbouringKeyFramesMap), [neighbouringKeyFramesMap]);

  const keyframeByNumber = useMemo(() => {
    const map: Record<number, CachedKeyframe> = {};
    if (detectedFps != null) {
      neighbouringKeyFrames.forEach((frame) => {
        map[getFrameCountRaw(detectedFps, frame.time)!] = frame;
      });
    }
    return map;
  }, [detectedFps, neighbouringKeyFrames]);

  // eslint-disable-next-line unicorn-js/consistent-compound-words -- TODO fix (new rule in @mifi/lint-config)
  const findNearestKeyFrameTime = useCallback(({ time, direction }: { time: number, direction: number }) => ffmpegFindNearestKeyFrameTime({ frames: neighbouringKeyFrames, time, direction }), [neighbouringKeyFrames]);

  const findAdjacentKeyframe = useCallback((time: number, direction: number) => findAdjacentKeyframeTime(neighbouringKeyFrames, time, direction), [neighbouringKeyFrames]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setNeighbouringKeyFrames({}), [filePath, videoStream]);

  // Used to discard keyframes read from a file (or stream) that is no longer the current one.
  // Note: react-use's useDebounce ignores the callback's return value, so we cannot use a cleanup function for this
  // eslint-disable-next-line @eslint-react/naming-convention-ref-name -- TODO fix (new rule in @mifi/lint-config)
  const currentFileRef = useRef({ filePath, videoStream });
  useEffect(() => {
    currentFileRef.current = { filePath, videoStream };
  }, [filePath, videoStream]);

  useDebounceOld(() => {
    latestReadRequestRef.current += 1;
    const request = latestReadRequestRef.current;
    (async () => {
      // See getIntervalAroundTime
      // We still want to calculate keyframes even if not shouldShowKeyframes because maybe we want to be able to step to the closest keyframe
      const shouldRun = keyframesEnabled && filePath != null && videoStream && commandedTime != null;
      if (!shouldRun) return;

      // A seek during a slow read may reach the edge of the old window. Do not drop
      // the final request: no further seek is possible until that window has loaded.
      if (readingKeyframesPromise.current) await readingKeyframesPromise.current.catch(() => undefined);
      if (latestReadRequestRef.current !== request || currentFileRef.current.filePath !== filePath || currentFileRef.current.videoStream !== videoStream) return;

      try {
        const promise = readFramesAroundTime({ filePath, aroundTime: commandedTime, streamIndex: videoStream.index, window: ffmpegExtractWindow });
        readingKeyframesPromise.current = promise;
        const newFrames = await promise;
        if (currentFileRef.current.filePath !== filePath || currentFileRef.current.videoStream !== videoStream) return;
        setNeighbouringKeyFrames((existing) => {
          const old = Object.values(existing);
          if (old.length < maxKeyframes) return cacheKeyframeRead(newFrames, existing);
          const added = newFrames.filter((frame) => frame.keyframe).length;
          const kept = sortBy(old, 'createdAt').slice(added);
          return cacheKeyframeRead(newFrames, Object.fromEntries(kept.map((frame) => [frame.time, frame])));
        });
      } catch (err) {
        console.error('Failed to read keyframes', err);
      } finally {
        readingKeyframesPromise.current = undefined;
      }
    })();
    // NOTE: you have to manually pass dependencies here, eslint doesn't recognize it
  }, 500, [keyframesEnabled, filePath, commandedTime, videoStream, ffmpegExtractWindow, maxKeyframes]);

  const readAllKeyframes = useCallback(async () => {
    const { start, end } = currentCutSegOrWholeTimeline;

    if (!filePath || !videoStream) return;
    try {
      setWorking({ text: t('Reading all keyframes') });
      const newFrames = await readFrames({ filePath, from: start, to: end, streamIndex: videoStream.index });
      const cache = cacheKeyframeRead(newFrames);
      setNeighbouringKeyFrames(cache);
      setMaxKeyframes(Object.keys(cache).length);
    } catch (err) {
      handleError({ err });
    } finally {
      setWorking(undefined);
    }
  }, [currentCutSegOrWholeTimeline, filePath, handleError, setMaxKeyframes, setWorking, t, videoStream]);


  return {
    neighbouringKeyFrames, findNearestKeyFrameTime, findAdjacentKeyframe, keyframeByNumber, readAllKeyframes,
  };
}

export type FindNearestKeyframeTime = ReturnType<typeof useKeyframes>['findNearestKeyFrameTime'];

export default useKeyframes;
