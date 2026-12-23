import { expect, it } from 'vitest';
import { foreground, backgroundLookup } from './lookupPriority';

function deferred() {
  let finish!: () => void;
  const promise = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}
it('starts foreground immediately even at capacity and holds new background work until it finishes', async () => {
  const slots = [deferred(), deferred(), deferred()];
  const signal = new AbortController().signal;
  const active = slots.map((d) => backgroundLookup(signal, () => d.promise));
  const manual = deferred();
  const events: string[] = [];
  const next = backgroundLookup(signal, async () => {
    events.push('background');
  });
  const lookup = foreground(async () => {
    events.push('manual');
    await manual.promise;
  });
  expect(events).toEqual(['manual']);
  slots[0]!.finish();
  await active[0];
  expect(events).toEqual(['manual']);
  manual.finish();
  await Promise.all([lookup, next]);
  for (const d of slots) d.finish();
  await Promise.all(active);
  expect(events).toEqual(['manual', 'background']);
});
it('cancels a waiting background request and recovers from a failed manual request', async () => {
  const hold = deferred();
  const task = foreground(async () => {
    await hold.promise;
    throw Error('failed');
  });
  const controller = new AbortController();
  const queued = backgroundLookup(controller.signal, async () => 42);
  controller.abort();
  await expect(queued).rejects.toThrow();
  hold.finish();
  await expect(task).rejects.toThrow('failed');
  await expect(backgroundLookup(new AbortController().signal, async () => 42)).resolves.toBe(42);
});
