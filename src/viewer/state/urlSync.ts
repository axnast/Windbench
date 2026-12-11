/** DOM-side URL synchronisation. All validation lives in `urlState.ts`. */

import {
  parseViewerUrlState,
  serializeViewerUrlState,
  type ViewerUrlStateV1,
} from "./urlState";

export function loadUrlState(): ViewerUrlStateV1 | null {
  return parseViewerUrlState(window.location.hash);
}

/** Debounced `replaceState`; no history entries are created. */
export function installUrlSync(
  getState: () => ViewerUrlStateV1,
  onSkip?: () => void,
): {
  readonly notify: () => void;
} {
  let timer: number | null = null;
  return {
    notify(): void {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        const encoded = serializeViewerUrlState(getState());
        if (encoded === null) {
          onSkip?.();
          return;
        }
        window.history.replaceState(null, "", `#s=${encoded}`);
      }, 150);
    },
  };
}
