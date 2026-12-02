import { useEffect, useState } from 'react';

// Background listeners (reward progress, the nav badge) pull a lot more data
// than the habits grid - up to a year+ of entries. Starting them at launch
// makes them compete with the grid's small 10-day query on Firestore's single
// work queue, so the grid (and the first tap) can wait several seconds.
// Instead they wait until the grid has its data, or a short fallback delay
// when the app opens on some other page.
const FALLBACK_MS = 2500;

let ready = false;
const listeners = new Set();

export function markPrimaryDataReady() {
  if (ready) return;
  ready = true;
  listeners.forEach((fn) => fn());
  listeners.clear();
}

setTimeout(markPrimaryDataReady, FALLBACK_MS);

// Returns true once background loading may start. With enabled=false it
// returns true immediately (pages that need the data right away).
export function useDeferredStart(enabled = true) {
  const [isReady, setIsReady] = useState(!enabled || ready);

  useEffect(() => {
    if (isReady) return undefined;
    // Let the browser paint/handle input before kicking off the heavy queries.
    const start = () => {
      const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 200));
      idle(() => setIsReady(true), { timeout: 1000 });
    };
    if (ready) {
      start();
      return undefined;
    }
    listeners.add(start);
    return () => listeners.delete(start);
  }, [isReady]);

  return isReady;
}
