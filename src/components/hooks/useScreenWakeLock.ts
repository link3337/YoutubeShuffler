import { useCallback, useEffect, useRef } from 'react';

/** Keeps the screen on while a video plays. `isPlaying` must be a stable function. */
export function useScreenWakeLock(isPlaying: () => boolean) {
  const screenWakeLockRef = useRef<WakeLockSentinel | null>(null);

  const releaseScreenWakeLock = useCallback(async () => {
    const wakeLock = screenWakeLockRef.current;
    screenWakeLockRef.current = null;

    if (!wakeLock) {
      return;
    }

    try {
      await wakeLock.release();
    } catch {
      // Ignore wake lock release failures.
    }
  }, []);

  const requestScreenWakeLock = useCallback(async () => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
      return;
    }

    if (!isPlaying() || screenWakeLockRef.current) {
      return;
    }

    try {
      const wakeLock = await navigator.wakeLock.request('screen');
      screenWakeLockRef.current = wakeLock;
      wakeLock.addEventListener('release', () => {
        if (screenWakeLockRef.current === wakeLock) {
          screenWakeLockRef.current = null;
        }
      });
    } catch {
      // Best effort only. Browsers may deny screen wake locks.
    }
  }, [isPlaying]);

  useEffect(() => {
    if (typeof document === 'undefined' || !('wakeLock' in navigator)) {
      return;
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void requestScreenWakeLock();
      } else {
        void releaseScreenWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      void releaseScreenWakeLock();
    };
  }, [releaseScreenWakeLock, requestScreenWakeLock]);

  return { requestScreenWakeLock, releaseScreenWakeLock };
}
