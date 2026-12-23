// A shared screening snapshot is independent of lookups and per-book answers.
export const screeningFile = 'screening-v1.json';
const key = 'odybo.screening.v1';
type Decision = 'yes' | 'no';
type Snapshot = {
  version: number;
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
  return { forms, words, phrases, max, count, decisions: new Map(Object.entries(d.phrases)) };
}
type Index = ReturnType<typeof index>;
let cached: Index | undefined;
let source: string | undefined;
export function importScreening(text: string) {
  const next = index(JSON.parse(text));
  localStorage.setItem(key, text);
  cached = next;
  source = text;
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
