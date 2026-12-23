// Foreground lookups bypass the background queue. Never abort a paid in-flight batch.
let manual = 0,
  background = 0;
const waiting = new Set<() => void>();
function notify() {
  for (const wake of [...waiting]) wake();
}
export async function foreground<T>(run: () => Promise<T>) {
  manual++;
  try {
    return await run();
  } finally {
    manual--;
    notify();
  }
}
export async function backgroundLookup<T>(signal: AbortSignal, run: () => Promise<T>) {
  while (manual || background >= 3) {
    signal.throwIfAborted();
    await new Promise<void>((resolve) => {
      const wake = () => {
        signal.removeEventListener('abort', wake);
        waiting.delete(wake);
        resolve();
      };
      waiting.add(wake);
      signal.addEventListener('abort', wake, { once: true });
    });
  }
  signal.throwIfAborted();
  background++;
  try {
    return await run();
  } finally {
    background--;
    notify();
  }
}
