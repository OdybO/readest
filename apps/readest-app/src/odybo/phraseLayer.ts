// 短语用原文 Range 绘制，不改 EPUB 文本或行盒，单词仍用原来的粉点。
import { eventDispatcher } from '@/utils/event';

import { phraseSlots, type RelatedCard } from './relatedPhrase';
type Span = {
  start: number;
  end: number;
  rec: { text: string; answer: string; related?: RelatedCard };
};
type Item = { word: string; range: Range; related?: RelatedCard };
type Group = { phrase: Item; words: Item[] };
const layers = new WeakMap<Document, Group[]>();
const name = 'odybo-phrases';
const variableName = 'odybo-phrase-slots';
let active: { group: Group; item: Item; bookKey: string } | undefined;

export function clearPhrases(doc: Document) {
  layers.delete(doc);
  doc.defaultView?.CSS?.highlights?.delete(name);
  doc.defaultView?.CSS?.highlights?.delete(variableName);
  if (active?.item.range.startContainer.ownerDocument === doc) active = undefined;
}

export function drawPhrases(
  doc: Document,
  phrases: Span[],
  words: Span[],
  locate: (at: number, end?: boolean) => { node: Text; offset: number } | null | undefined,
  originalText: string,
) {
  clearPhrases(doc);
  const w = doc.defaultView;
  if (!w?.Highlight || !w.CSS.highlights || !phrases.length) return;
  if (!doc.getElementById(name)) {
    const style = doc.createElement('style');
    style.id = name;
    style.textContent =
      '::highlight(odybo-phrases){text-decoration:underline dotted #388bf4 0.105em}' +
      '::highlight(odybo-phrase-slots){text-decoration:underline dotted #388bf475 0.105em}';
    doc.head.append(style);
  }
  function item(t: Span): Item | null {
    const a = locate(t.start),
      b = locate(t.end, true);
    if (!a || !b) return null;
    const range = doc.createRange();
    range.setStart(a.node, a.offset);
    range.setEnd(b.node, b.offset);
    return { word: t.rec.text, range, related: t.rec.related };
  }
  const groups: Group[] = [];
  const paint = new w.Highlight();
  const variable = new w.Highlight();
  for (const p of phrases) {
    const phrase = item(p);
    if (!phrase) continue;
    // 命中测试仍用整条 Range，绘制时才拆成不相交的区间。
    const slots = phraseSlots(p.rec.answer, originalText.slice(p.start, p.end));
    let cursor = p.start;
    const add = (highlight: Highlight, start: number, end: number) => {
      if (start >= end) return;
      const segment = item({ ...p, start, end });
      if (segment) highlight.add(segment.range);
    };
    for (const slot of slots) {
      add(paint, cursor, p.start + slot.start);
      cursor = p.start + slot.end;
      add(variable, p.start + slot.start, cursor);
    }
    if (!slots.length) paint.add(phrase.range);
    else add(paint, cursor, p.end);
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
  if (variable.size) w.CSS.highlights.set(variableName, variable);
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

export function relatedCard(word: string, book: string, sentence: string) {
  const card = active?.item.related;
  const normalize = (s: string) => s.trim().replace(/\s+/g, ' ');
  return card &&
    viewingMarkedItem(word) &&
    card.book === book &&
    normalize(card.sentence) === normalize(sentence)
    ? card
    : undefined;
}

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
