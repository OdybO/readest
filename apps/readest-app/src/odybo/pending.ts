// 同一阅读窗口内，不同预读入口只等待重合的位置。手动查词不进入队列。
// 等到前一批落库后再检查历史，失败的条目仍可以补查。
const flights = new Map<string, Promise<void>>();
export async function reserve(keys: string[]) {
  const unique = [...new Set(keys)].sort();
  for (;;) {
    const waiting = unique.map((k) => flights.get(k)).filter(Boolean);
    if (!waiting.length) break;
    await Promise.all(waiting);
  }
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  for (const k of unique) flights.set(k, gate);
  return () => {
    for (const k of unique) if (flights.get(k) === gate) flights.delete(k);
    release();
  };
}
