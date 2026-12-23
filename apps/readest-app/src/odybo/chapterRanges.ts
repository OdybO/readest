import type { BookDoc, TOCItem } from '@/libs/document';
import { useReaderStore } from '@/store/readerStore';
import { useBookDataStore } from '@/store/bookDataStore';
import { chapterText } from './context-paragraph.js';

export type Boundary = { index: number; fragment: string; label: string; depth: number };
export type Scope = 'whole' | 'rest' | 'select';
export function directory(doc: BookDoc) {
  const rows: Boundary[] = [];
  const visit = (items: TOCItem[], depth: number) => {
    for (const entry of items) {
      if (entry.href) {
        const [id, anchor] = doc.splitTOCHref(entry.href);
        const index = doc.sections.findIndex((s) => s.id === id || s.href === id);
        if (index >= 0) {
          const fragment = String(anchor ?? '');
          const prev = rows.at(-1);
          if (prev?.index !== index || prev.fragment !== fragment)
            rows.push({ label: entry.label || '章节 ' + (index + 1), index, fragment, depth });
        }
      }
      if (entry.subitems) visit(entry.subitems, depth + 1);
    }
  };
  visit(doc.toc ?? [], 0);
  return rows.sort((a, b) => a.index - b.index);
}
function anchor(doc: Document, id: string) {
  let name = id;
  try {
    name = decodeURIComponent(id);
  } catch {
    /* 保留原始锚点 */
  }
  return doc.getElementById(name) ?? doc.getElementsByName(name)[0];
}
function point(doc: Document, id: string) {
  const el = anchor(doc, id);
  if (!el) throw Error('无法定位目录锚点，请改选当前文件。');
  const r = doc.createRange();
  r.setStartBefore(el);
  r.collapse(true);
  return r;
}
export function chapterContext(bookKey: string) {
  const reader = useReaderStore.getState();
  const renderer = reader.getView(bookKey)?.renderer;
  const bookDoc = useBookDataStore.getState().getBookData(bookKey)?.bookDoc;
  const progress = reader.getProgress(bookKey);
  const contents = renderer?.getContents() ?? [];
  const active =
    contents.find((c) => c.index === progress?.index) ??
    contents.find((c) => c.index === renderer?.primaryIndex) ??
    contents[0];
  if (
    !active?.doc?.body ||
    active.index == null ||
    !bookDoc ||
    active.doc.querySelector('.textLayer')
  )
    throw Error('请先打开可重排的 EPUB 正文。');
  const current = { doc: active.doc, index: active.index };
  const range = progress?.range;
  const cursor =
    range?.startContainer.ownerDocument === current.doc ? range.cloneRange() : undefined;
  cursor?.collapse(true);
  const rows = directory(bookDoc);
  let selected = -1;
  for (const [i, row] of rows.entries()) {
    if (row.index > current.index) break;
    if (row.index === current.index && row.fragment) {
      const node = anchor(current.doc, row.fragment);
      if (!node) continue;
      if (!cursor || cursor.compareBoundaryPoints(0, point(current.doc, row.fragment)) < 0) {
        if (progress?.sectionLabel === row.label) selected = i;
        continue;
      }
    }
    selected = i;
  }
  return { bookDoc, current, cursor, rows, selected, label: progress?.sectionLabel || '当前文件' };
}
export type Choice = { scope: Scope | 'file'; selected: number[] };
export async function readSections(bookKey: string, choice?: Choice, signal?: AbortSignal) {
  const { bookDoc, current, cursor, rows, selected, label } = chapterContext(bookKey);
  const file =
    choice?.scope === 'file' || ((!rows.length || selected < 0) && choice?.scope !== 'select');
  const rest = choice?.scope === 'rest';
  if (rest && !cursor) throw Error('暂时无法获取阅读位置，请翻页后重试。');
  const ids = file
    ? [-1]
    : choice?.scope === 'select'
      ? [...new Set(choice.selected)].sort((a, b) => a - b)
      : [selected];
  if (!ids.length) throw Error('请至少选择一章。');
  const parts: string[] = [];
  let pivot = 0,
    offset = 0;
  const titles: string[] = [];
  const cache = new Map<number, Document>([[current.index, current.doc]]);
  for (const id of ids) {
    const row = rows[id] ?? { index: current.index, label, fragment: '' };
    const next = file ? undefined : rows[id + 1];
    titles.push(row.label);
    const end = next
      ? next.index + (next.fragment ? 1 : 0)
      : file
        ? current.index + 1
        : bookDoc.sections.length;
    for (let i = rest ? current.index : row.index; i < end; i++) {
      signal?.throwIfAborted();
      const section = bookDoc.sections[i];
      if (!section || (section.linear === 'no' && i !== row.index)) continue;
      const doc = cache.get(i) ?? (await section.createDocument());
      if (!doc?.body) throw Error('章节正文读取失败，请重新扫描。');
      cache.set(i, doc);
      const start = i === row.index && row.fragment ? point(doc, row.fragment) : undefined;
      const stop = i === next?.index && next.fragment ? point(doc, next.fragment) : undefined;
      const range = doc.createRange();
      range.selectNodeContents(doc.body);
      if (start) range.setStart(start.startContainer, start.startOffset);
      if (stop) range.setEnd(stop.startContainer, stop.startOffset);
      const visible = i === current.index ? cursor : undefined;
      const chunks = chapterText(doc, range, visible);
      if (visible && (!choice || choice.scope !== 'select' || id === selected)) {
        pivot = parts.length + chunks.before;
        offset = chunks.offset;
      }
      parts.push(...chunks.text);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }
  const blocks = rest ? parts.slice(pivot) : parts;
  return {
    blocks,
    offset,
    pivot: rest ? 0 : pivot,
    index: current.index,
    label: titles.join(' · '),
    file,
  };
}
