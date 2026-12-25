// 旧答案或预读答案里的短语只用于显示，不写回历史。
export type RelatedCard = {
  source: string;
  book: string;
  sentence: string;
  answer: string;
  prefetched?: boolean;
};
const forms: Record<string, string[]> = {
  get: ['gets', 'got', 'gotten', 'getting'],
  catch: ['caught', 'catches', 'catching'],
  put: ['puts', 'putting'],
  be: ['is', 'was', 'were', 'are', 'am', 'been', 'being'],
  lose: ['loses', 'lost', 'losing'],
  take: ['takes', 'took', 'taken', 'taking'],
  give: ['gives', 'gave', 'given', 'giving'],
  rise: ['rises', 'rose', 'risen', 'rising'],
  hold: ['holds', 'held', 'holding'],
  bring: ['brings', 'brought', 'bringing'],
  keep: ['keeps', 'kept', 'keeping'],
  make: ['makes', 'made', 'making'],
  come: ['comes', 'came', 'coming'],
  go: ['goes', 'went', 'gone', 'going'],
  have: ['has', 'had', 'having'],
};
function matches(base: string, token: string) {
  base = base.replace(/’/g, "'");
  token = token.replace(/’/g, "'");
  if (base === token) return true;
  if (Object.hasOwn(forms, base)) return forms[base]!.includes(token);
  if (base.length < 3 || /^(the|and|for|with|from|into|down|out|off|about)$/.test(base))
    return false;
  return (
    [base + 's', base + 'es', base + 'ed', base.replace(/e$/, '') + 'ing'].includes(token) ||
    (base.endsWith('e') && token === base + 'd') ||
    (base.endsWith('y') && [base.slice(0, -1) + 'ies', base.slice(0, -1) + 'ied'].includes(token))
  );
}
function locate(sentence: string, at: number, label: string) {
  const parts = label.split(' ');
  if (parts.length < 2 || parts.length > 10) return;
  const tokens = Array.from(sentence.matchAll(/[a-z]+(?:['’-][a-z]+)*/gi));
  for (let start = 0; start < tokens.length && tokens[start]!.index <= at; start++) {
    const slots: { start: number; end: number }[] = [];
    let i = start,
      anchored = false;
    for (const [k, part] of parts.entries()) {
      let m = tokens[i++];
      if (!m) break;
      if (
        k &&
        !/^\s+$/.test(sentence.slice(tokens[i - 2]!.index + tokens[i - 2]![0].length, m.index))
      )
        break;
      const token = m[0].toLowerCase();
      if (/^(…|sb|sth|someone|something|oneself)$/.test(part)) {
        if (/^(and|or|but|to|in|of|the|a|an)$/.test(token)) break;
        if (k > 0 && k < parts.length - 1)
          slots.push({ start: m.index, end: m.index + m[0].length });
      } else {
        if (!matches(part, token)) {
          // 冠词后的常见修饰词可插入，不能跨标点或任意跳词。
          if (
            !/^(a|an|the)$/.test(parts[k - 1] || '') ||
            !/^(larger|greater|major|key|important|small|big|significant|central|minor)$/.test(
              token,
            )
          )
            break;
          const next = tokens[i++];
          if (
            !next ||
            !/^\s+$/.test(sentence.slice(m.index + m[0].length, next.index)) ||
            !matches(part, next[0].toLowerCase())
          )
            break;
          slots.push({ start: m.index, end: m.index + m[0].length });
          m = next;
        }
        if (m.index === at) anchored = true;
      }
      if (k === parts.length - 1 && anchored) {
        const first = tokens[start]!.index,
          end = m.index + m[0].length;
        return { start: first, end, slots, text: sentence.slice(first, end).replace(/\s+/g, ' ') };
      }
    }
  }
  return undefined;
}
function phraseLabels(answer: string) {
  const field = (name: string) =>
    answer
      .split('【' + name + '】')[1]
      ?.split('【')[0]
      ?.trim() || '';
  const clean = (s: string) =>
    s
      .replace(/[*\x60]/g, '')
      .replace(/^(?:[-•]|\d+[.)])\s*/, '')
      .replace(/\b(sb|sth)\./gi, '$1')
      .replace(/(?:\.{3,}|…+)/g, ' … ')
      .trim()
      .replace(/\s+/g, ' ')
      .replace(
        /(?:\s+(?:…|sb|sth|someone|something)(?:\s*[/／]\s*(?:…|sb|sth|someone|something))*)+$/i,
        '',
      )
      .trim()
      .toLowerCase();
  const lemma = clean(field('原形'));
  const labels = new Map<string, string>();
  if (lemma) labels.set(lemma, '');
  for (const row of field('词组短语').split(/[\n；;]/)) {
    const [key, ...rest] = row
      .trim()
      .split(/\s*(?:—+|–+|--+|[:：]|\s+-\s+|\s+(?=[\u4e00-\u9fff])|(?=[（(][\u4e00-\u9fff]))\s*/);
    const label = clean(key || '');
    const gloss = rest
      .join(' ')
      .trim()
      .replace(/^[（(](.+)[）)]$/, '$1')
      .trim();
    if (label) labels.set(label, gloss);
  }
  return { labels, field, lemma };
}
// 仅在已确认的短语内分色，不能用词数推断中间都是空位。
export function phraseSlots(answer: string, text: string) {
  const { labels } = phraseLabels(answer);
  for (const label of [...labels.keys(), 'identify … as', 'put oneself down']) {
    const span = locate(text, 0, label);
    if (span?.end === text.length && span.slots.length) return span.slots;
  }
  return [];
}
export function relatedPhrase(answer: string, sentence: string, at: number) {
  const { labels, field, lemma } = phraseLabels(answer);
  for (const [label, gloss] of labels) {
    if (!/^[a-z][a-z '’…-]*[a-z]$/.test(label)) continue;
    const span = locate(sentence, at, label);
    if (!span) continue;
    const meaning = gloss || (label === lemma ? field('这里的意思') : '');
    if (!meaning) continue;
    const translation = field('整句翻译');
    return {
      ...span,
      label,
      answer: [
        '【这里的意思】' + meaning,
        label === lemma && field('为什么') ? '【为什么】' + field('为什么') : '',
        translation ? '【整句翻译】' + translation : '',
        '【原形】' + label,
      ]
        .filter(Boolean)
        .join('\n'),
    };
  }
  return undefined;
}
