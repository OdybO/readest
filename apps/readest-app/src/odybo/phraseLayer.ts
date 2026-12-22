// 短语用原文 Range 绘制，不改 EPUB 文本或行盒，单词仍用原来的粉点。
import { eventDispatcher } from '@/utils/event';

type Span = { start: number; end: number; rec: { text: string } };
type Item = { word: string; range: Range };
type Group = { phrase: Item; words: Item[] };
const layers = new WeakMap<Document, Group[]>();
const name = 'odybo-phrases';
let active: { group: Group; item: Item; bookKey: string } | undefined;

export function clearPhrases(doc: Document) {
  layers.delete(doc);
  doc.defaultView?.CSS?.highlights?.delete(name);
  if (active?.item.range.startContainer.ownerDocument === doc) active = undefined;
}

export function drawPhrases(
  doc: Document,
  phrases: Span[],
  words: Span[],
  locate: (at: number, end?: boolean) => { node: Text; offset: number } | null | undefined,
) {
  clearPhrases(doc);
  const w = doc.defaultView;
  if (!w?.Highlight || !w.CSS.highlights || !phrases.length) return;
  if (!doc.getElementById(name)) {
    const style = doc.createElement('style');
    style.id = name;
    style.textContent =
      '::highlight(odybo-phrases){text-decoration:underline dotted #388bf4 0.105em}';
    doc.head.append(style);
  }
  function item(t: Span): Item | null {
    const a = locate(t.start),
      b = locate(t.end, true);
    if (!a || !b) return null;
    const range = doc.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    return { word: t.rec.text, range };
  }
  const groups: Group[] = [];
  const paint = new w.Highlight();
  for (const p of phrases) {
    const phrase = item(p);
    if (!phrase) continue;
    paint.add(phrase.range);
    groups.push({
      phrase,
      words: words
        .filter((t) => t.start >= p.start && t.end <= p.end)
        .map(item)
        .filter((x): x is Item => !!x),
    });
  }
  layers.set(doc, groups);
  w.CSS.highlights.set(name, paint);
}

function openItem(bookKey: string, group: Group, item: Item) {
  active = { group, item, bookKey };
  eventDispatcher.dispatch('wordlens-dictionary', {
    bookKey,
    element: null,
    word: item.word,
    range: item.range.cloneRange(),
  });
}

export function tapPhrase(event: MouseEvent, bookKey: string) {
  active = undefined;
  const target = event.target as Element | null;
  if (!target || target.closest('a,.odybo-sent')) return false;
  const groups = layers.get(target.ownerDocument);
  if (!groups) return false;
  const x = event.clientX,
    y = event.clientY;
  const hit = (item: Item, edge: number) =>
    Array.from(item.range.getClientRects()).some(
      (b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom + edge,
    );
  const dot = target.closest('rt')?.parentElement;
  for (const group of groups) {
    if (dot) {
      const marked = group.words.find((i) => dot.contains(i.range.startContainer));
      if (marked) {
        openItem(bookKey, group, marked);
        return true;
      }
      continue;
    }
    if (!hit(group.phrase, 1)) continue;
    const word = group.words.find((i) => hit(i, -4));
    openItem(bookKey, group, word ?? group.phrase);
    return true;
  }
  return false;
}

export const viewingMarkedItem = (word: string) =>
  active?.item.word === word && active.item.range.startContainer.isConnected;

export function showChoices(container: HTMLElement, word: string) {
  if (!active || active.item.word !== word || !active.item.range.startContainer.isConnected) return;
  const { group, item, bookKey } = active;
  if (!group.words.length) return;
  const row = document.createElement('div');
  row.className = 'flex flex-wrap gap-2 mb-2';
  for (const option of [...group.words, group.phrase]) {
    const phrase = option === group.phrase;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-sm';
    button.dataset['odyboSwitch'] = option.word;
    button.setAttribute('aria-pressed', String(item === option));
    button.style.borderColor = phrase ? '#388bf4' : '#cb5284';
    if (option === item) button.style.backgroundColor = phrase ? '#388bf42b' : '#cb52842b';
    button.textContent = (phrase ? '短语 · ' : '单词 · ') + option.word;
    button.onclick = (e) => {
      e.stopPropagation();
      if (option !== item) openItem(bookKey, group, option);
    };
    row.append(button);
  }
  container.prepend(row);
}
