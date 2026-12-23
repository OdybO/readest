// A shared screening snapshot is independent of lookups and per-book answers.
export const screeningFile = 'screening-v1.json';
const key = 'odybo.screening.v1';
type Decision = 'yes' | 'no';
type Snapshot = {
  version: number;
  updatedAt?: number;
  revisions?: Record<string, number>;
  words: Record<string, Record<string, Decision>>;
  phrases: Record<string, Decision>;
  forms: Record<string, string>;
};
const record = (x: unknown) => !!x && typeof x === 'object' && !Array.isArray(x);
const word = (s: string) => /^[a-zÀ-ÿ'’-]{1,100}$/u.test(s);
const decision = (s: unknown) => s === 'yes' || s === 'no';
function index(d: Snapshot) {
  if (d?.version !== 1 || !record(d.words) || !record(d.phrases) || !record(d.forms))
    throw Error('筛选词库格式错误');
  const forms = new Map(Object.entries(d.forms));
  const words = new Map<string, Map<string, Decision>>();
  const phrases = new Map<string, string>();
  let max = 0,
    count = 0;
  for (const [raw, base] of forms)
    if (!word(raw) || typeof base !== 'string' || !word(base)) throw Error('筛选词形无效');
  for (const [base, group] of Object.entries(d.words)) {
    if (!word(base) || !record(group) || !Object.keys(group).length) throw Error('筛选单词无效');
    const items = new Map(Object.entries(group));
    for (const [raw, v] of items) {
      if (!word(raw) || !decision(v)) throw Error('筛选记录无效');
      forms.set(raw, base);
      count++;
    }
    words.set(base, items);
  }
  for (const [phrase, state] of Object.entries(d.phrases)) {
    const parts = phrase.split(' ');
    if (!decision(state) || parts.length < 2 || parts.length > 16 || !parts.every(word))
      throw Error('筛选短语无效');
    count++;
    if (state === 'yes') continue;
    phrases.set(parts.map((p) => forms.get(p) ?? p).join(' '), phrase);
    max = Math.max(max, parts.length);
  }
  if (!count) throw Error('筛选词库为空');
  const revisions = new Map(Object.entries(d.revisions ?? {}));
  for (const [name, t] of revisions)
    if (!name || !Number.isSafeInteger(t) || t < 0) throw Error('筛选时间无效');
  return {
    revisions,
    forms,
    words,
    phrases,
    max,
    count,
    decisions: new Map(Object.entries(d.phrases)),
  };
}
type Index = ReturnType<typeof index>;
let cached: Index | undefined;
let source: string | undefined;
export function exportScreening(): Snapshot | undefined {
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : undefined;
}
// A v1 file without dates is the original baseline. Later partial tests carry
// updatedAt (ms); synced device snapshots preserve per-term revisions.
export function importScreening(text: string, modified = Date.now(), replica = false) {
  const incoming: Snapshot = JSON.parse(text);
  index(incoming);
  const old = exportScreening();
  if (old) index(old);
  const revisions = { ...old?.revisions };
  const merged: Snapshot = {
    version: 1,
    words: { ...old?.words },
    phrases: { ...old?.phrases },
    forms: { ...incoming.forms, ...old?.forms },
    revisions,
  };
  const stamp = incoming.updatedAt;
  if (stamp !== undefined && (!Number.isSafeInteger(stamp) || stamp < 0))
    throw Error('筛选时间无效');
  const accept = (term: string, changed: boolean) => {
    const at =
      incoming.revisions?.[term] ?? (replica ? 0 : (stamp ?? (old && changed ? modified : 0)));
    const last = revisions[term] ?? 0;
    if (at < last || (old && last === at && replica)) return false;
    if (at) revisions[term] = at;
    return true;
  };
  for (const [base, group] of Object.entries(incoming.words)) {
    const prev = old?.words[base];
    if (
      !prev ||
      accept(
        base,
        Object.entries(group).some(([w, v]) => prev[w] !== v),
      )
    ) {
      if (!prev) accept(base, true);
      const combined = { ...prev, ...group };
      // A dated retest gives the whole lemma one decision. Keep all spellings.
      if (!replica && revisions[base]) {
        const value = Object.values(group).includes('no') ? 'no' : 'yes';
        for (const raw of Object.keys(combined)) combined[raw] = value;
      }
      merged.words[base] = combined;
    }
  }
  for (const [phrase, value] of Object.entries(incoming.phrases)) {
    const allowed = accept(phrase, old?.phrases[phrase] !== value);
    if (!old?.phrases[phrase] || allowed) merged.phrases[phrase] = value;
  }
  const next = index(merged);
  const raw = JSON.stringify(merged);
  if (old && raw !== localStorage.getItem(key)) {
    // Backup completes before replacing anything. A storage quota error aborts the import.
    localStorage.setItem(
      key + '.backup',
      JSON.stringify({
        snapshot: old,
        flags: ['Deleted', 'Ignored', 'Cleared'].map((k) =>
          localStorage.getItem('odybo.vocab' + k),
        ),
      }),
    );
  }
  if (raw !== localStorage.getItem(key)) localStorage.setItem(key, raw);
  cached = next;
  source = raw;
  return next.count;
}
export function screening() {
  try {
    const data = localStorage.getItem(key);
    if (!data) return undefined;
    if (!cached || source !== data) {
      cached = index(JSON.parse(data));
      source = data;
    }
    return cached;
  } catch {
    return undefined;
  }
}
export function screenedMatches(text: string, db: Index, excluded: Set<string>) {
  const tokens = [...text.matchAll(/[a-zÀ-ÖØ-öø-ÿ]+(?:['’\-‑][a-zÀ-ÖØ-öø-ÿ]+)*/gi)].map((m) => {
    const raw = m[0].toLowerCase().replaceAll('’', "'").replaceAll('‑', '-').replace(/'s$/, '');
    return { raw, base: db.forms.get(raw) ?? raw, at: m.index, end: m.index + m[0].length };
  });
  const hits: { lemma: string; surface: string; at: number }[] = [];
  for (const [i, t] of tokens.entries()) {
    const group = db.words.get(t.base);
    const state = group?.get(t.raw) ?? group?.get(t.base) ?? group?.values().next().value;
    if (state === 'no' && !excluded.has(t.base) && !excluded.has(t.raw))
      hits.push({ lemma: t.base, surface: text.slice(t.at, t.end), at: t.at });
    let prefix = t.base;
    let longest: (typeof hits)[number] | undefined;
    for (let j = i + 1; j < Math.min(tokens.length, i + db.max); j++) {
      const part = tokens[j]!;
      if (text.slice(tokens[j - 1]!.end, part.at).trim()) break;
      prefix += ' ' + part.base;
      const phrase = db.phrases.get(prefix);
      if (phrase && !excluded.has(phrase))
        longest = { lemma: phrase, surface: text.slice(t.at, part.end), at: t.at };
    }
    if (longest) hits.push(longest);
  }
  return hits;
}
