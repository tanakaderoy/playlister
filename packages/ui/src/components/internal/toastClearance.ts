import { type ComponentRef, createContext, type RefObject, useContext, useEffect } from 'react';
import type { View } from 'react-native';

/** How a sticky bar tells `ToastProvider` where it is, so that toasts stay above it. */
export interface ToastClearance {
  /** Returns the function that removes the bar again. */
  add(bar: RefObject<ComponentRef<typeof View> | null>): () => void;
  /** The bar moved or changed size. */
  measure(): void;
}

export const ToastClearanceContext = createContext<ToastClearance | null>(null);

const alwaysFocused = () => true;

/**
 * A hook that says whether the screen around the caller is the one in front. The app provides its
 * navigator's, because this package does not know about navigation.
 */
export const ScreenFocusContext = createContext<() => boolean>(alwaysFocused);

/** Call `measure` from the bar's `onLayout`. Does nothing outside a `ToastProvider`. */
export function useToastClearance(
  bar: RefObject<ComponentRef<typeof View> | null>,
  sticky: boolean,
): () => void {
  const clearance = useContext(ToastClearanceContext);
  const focused = useContext(ScreenFocusContext)();
  const active = sticky && focused;

  useEffect(() => {
    if (active) return clearance?.add(bar);
  }, [active, clearance, bar]);

  return () => clearance?.measure();
}
