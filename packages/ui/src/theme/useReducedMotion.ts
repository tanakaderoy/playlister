import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { duration } from '../tokens';

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    let active = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      changed = true;
      setReduced(value);
    });
    AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      // A change event that arrived first is newer than this initial read.
      if (active && !changed) setReduced(value);
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  return reduced;
}

export function motionDuration(key: keyof typeof duration, reduced: boolean): number {
  return reduced ? 0 : duration[key];
}
