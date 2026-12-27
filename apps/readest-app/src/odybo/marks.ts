// 在书里标出预读过的生词：照单词透镜的做法，把词包成 <ruby class="wl-gloss odybo-vocab">词<rt>标注</rt></ruby>。
// 标注是这一句里的解释（「生词标法」= 解释），或一个带颜色的点（= 点）。
// 用透镜的 class（wl-gloss），点一下就走透镜那条路：Readest 替你选中这个词再查，出来的是我们的语境查词。
// 标两种：「生词预读」预读过的（同一本书、同一个词、同一句），和自己查过的单词、短语（点透镜小字查的也算，换掉透镜的小字）。
// 都是按那一句存的，所以解释一定是这一句里的意思。忽略了的词不标，移出生词本的词在移出之前的记录不标。
// 只用于 EPUB 这类能重排的书（和透镜一样，PDF 不做）。
// 接入点：FoliateViewer.tsx 每次透镜刷新完一章后调用 markVocabInDoc(doc, book)。
import {
  HISTORY,
  PREFETCH,
  historyKey,
  prefetchKey,
  exportRemoved,
  listByBook,
  normalizeForKey,
  type HistoryRecord,
  type PrefetchRecord,
} from './history';
import { clearPhrases, drawPhrases } from './phraseLayer';
import { relatedPhrase, type RelatedCard } from './relatedPhrase';
import { occKey, occurrences } from './prompt';
import { getSettings } from './settings';
import { isDeletedBefore, isIgnored, isVocab, lemmaOf } from './vocab';

const OUR_CLASS = 'odybo-vocab';
const LENS_CLASS = 'wl-gloss';

/** 打开着的章节文档 → 属于哪本书（预读完、改设置时重标用）。挂在 window 上，各处拿到的是同一份 */
const g = (typeof window !== 'undefined' ? window : {}) as unknown as Record<string, unknown>;
const docs = (g['__odyboDocs'] ??= new Map<Document, string>()) as Map<Document, string>;

const escRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 字上面的解释要短（和透镜一样只是个提示）：取【这里的意思】第一个分句，最多 8 个字 */
const meaningOf = (answer: string) => {
  const m = answer.match(/【这里的意思】\s*(.*)/) ?? answer.match(/【翻译】\s*(.*)/);
  const first = (m?.[1] ?? '')
    .trim()
    .split(/[，；,;（(]/)[0]!
    .trim();
  // 「、」隔开的是几个近义说法，第一个不一定对（bores：「令人讨厌、厌烦的人」只取前一个就错了）：
  // 10 个字以内整个留下；更长就在 10 个字以内最后一个「、」处截；没有「、」就截 8 个字加省略号（10-21 用真 AI 的回答核对过）
  if (first.length <= 10) return first;
  const cut = first.lastIndexOf('、', 10);
  return cut > 0 ? first.slice(0, cut) : `${first.slice(0, 8)}…`;
};

/** 拆掉我们的一个标注（原来是透镜的，还原成透镜的样子） */
const unwrapOne = (ruby: Element) => {
  const lensGloss = ruby.getAttribute('data-odybo-lens');
  if (lensGloss !== null) {
    ruby.classList.remove(OUR_CLASS);
    ruby.removeAttribute('data-odybo-lens');
    ruby.removeAttribute('data-odybo-sig');
    (ruby as HTMLElement).style.textDecoration = '';
    (ruby as HTMLElement).style.textUnderlineOffset = '';
    (ruby as HTMLElement).style.whiteSpace = '';
    (ruby as HTMLElement).style.display = '';
    (ruby as HTMLElement).style.position = '';
    const rt = ruby.querySelector('rt');
    if (rt) {
      rt.textContent = lensGloss;
      rt.removeAttribute('style');
    }
    return;
  }
  ruby.querySelectorAll('rt').forEach((rt) => rt.remove());
  const parent = ruby.parentNode;
  if (!parent) return;
  while (ruby.firstChild) parent.insertBefore(ruby.firstChild, ruby);
  parent.removeChild(ruby);
  parent.normalize(); // 只合并这一处拆开的文字
};

/** 去掉我们的全部标注（关掉「生词预读」时） */
const clearOurs = (doc: Document) => {
  clearPhrases(doc);
  doc.querySelectorAll(`ruby.${OUR_CLASS}`).forEach(unwrapOne);
};

/** 标注里的词本身（不算 rt 小字）：第一个文字节点和总长度 */
const baseOf = (ruby: Element) => {
  let first: Text | null = null;
  let len = 0;
  const w = ruby.ownerDocument.createTreeWalker(ruby, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      (n as Text).parentElement?.closest('rt, rp')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    first ??= n as Text;
    len += (n as Text).data.length;
  }
  return { first, len };
};

/** 章节里所有正文文字拼起来（透镜包过的词也算，标注小字 rt 不算），记下每一段在哪个文字节点 */
const textModel = (doc: Document) => {
  const root = doc.body ?? doc.documentElement;
  const segs: { node: Text; start: number }[] = [];
  let text = '';
  if (!root)
    return {
      text,
      locate: (_offset: number, _atEnd?: boolean) => null as { node: Text; offset: number } | null,
      offsetOf: (_node: Text | null) => -1,
    };
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) =>
      (n as Text).parentElement?.closest('rt, rp, script, style')
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (!t.data) continue;
    segs.push({ node: t, start: text.length });
    text += t.data;
  }
  // atEnd：找的是词尾，正好落在两个文字块交界处时算前一块（透镜包好的词，词尾就是它那块的末尾）
  const locate = (offset: number, atEnd = false) => {
    let found: { node: Text; start: number } | null = null;
    for (const s of segs) {
      if (atEnd ? s.start < offset : s.start <= offset) found = s;
      else break;
    }
    return found ? { node: found.node, offset: offset - found.start } : null;
  };
  // 某个文字节点在整章文字里从第几个字开始（找已有的标注在哪）
  const starts = new Map(segs.map((s) => [s.node, s.start]));
  const offsetOf = (node: Text | null) => (node ? (starts.get(node) ?? -1) : -1);
  return { text, locate, offsetOf };
};

// 单个词粉色；词组（两个词以上）蓝色，下面可以加一条蓝色虚线标出它从哪到哪（开发者 10-23：只看颜色就知道是词还是词组；
// 虚线可能和 Readest 自己的标注下划线重叠，所以做成开关，设置项 phraseUnderline）
const WORD_COLOR = '#e8649a';
const PHRASE_COLOR = '#3b82f6';

/** 给一个标注上字、上色；data-odybo-sig 记下这次的样子，下次一样就不动 */
const applyStyle = (
  ruby: HTMLElement,
  rt: HTMLElement | null,
  label: string,
  gloss: boolean,
  phrase: boolean,
  underline: boolean,
  offset: number,
) => {
  const sig = `${label}|${gloss}|${phrase}|${underline}|${offset}`;
  if (ruby.getAttribute('data-odybo-sig') === sig) return;
  ruby.setAttribute('data-odybo-sig', sig);
  const color = phrase ? PHRASE_COLOR : WORD_COLOR;
  if (rt) {
    rt.textContent = gloss ? label : '';
    rt.removeAttribute('style');
    Object.assign(rt.style, {
      color,
      fontSize: gloss ? '0.55em' : 'inherit',
      fontWeight: gloss ? 'normal' : 'bold',
      textDecoration: 'none',
      // 点、小字往下挪（设置「点的位置」，开发者 10-23）：上一行词组的虚线和这一行的点会叠在两行之间
      position: gloss ? (offset ? 'relative' : '') : 'absolute',
      top: gloss && offset ? `${offset}px` : '',
    });
  }
  Object.assign(ruby.style, {
    textDecoration: phrase && underline ? `underline dotted ${color}` : '',
    textUnderlineOffset: phrase && underline ? '3px' : '',
    // 不许在标注中间换行：不然行尾的词组会从单词中间断开（网页上 In the end 被拆成「I」和「n the end」，上面的解释也断成两截）
    whiteSpace: gloss ? 'nowrap' : 'inherit',
    display: gloss ? '' : 'inline',
    position: gloss ? '' : 'relative',
  });
};

// 点不参与 ruby 注音排版。先一起读行高，再写样式，避免每个词都触发一次重排。
// 跨行时内联容器的中心可能落到别行，此时和窄行距一样，用短下划线。
const fitVocabDots = (doc: Document, offset: number, underline: boolean) => {
  const view = doc.defaultView;
  if (!view) return;
  const placements = Array.from(doc.querySelectorAll<HTMLElement>(`ruby.${OUR_CLASS}`), (ruby) => {
    const style = view.getComputedStyle(ruby);
    const em = parseFloat(style.fontSize) || 16;
    const height = parseFloat(style.lineHeight) || em * 1.15;
    const space = Math.max(0, height - em * 1.05);
    const diameter = Math.min(em * 0.23, space * 0.65);
    const narrow = diameter < 2 || ruby.getClientRects().length !== 1;
    const phrase = /\s/.test(ruby.textContent?.trim() ?? '');
    return { ruby, diameter, space, narrow, phrase };
  });
  for (const { ruby, diameter, space, narrow, phrase } of placements) {
    const rt = ruby.querySelector('rt');
    if (!rt) continue;
    const color = phrase ? PHRASE_COLOR : WORD_COLOR;
    ruby.style.textDecoration = narrow || (phrase && underline) ? `underline dotted ${color}` : '';
    ruby.style.textUnderlineOffset = narrow ? '0.1em' : phrase && underline ? '3px' : '';
    const shift = Math.min(space - diameter, Math.max(0, (space - diameter) / 2 - offset));
    Object.assign(rt.style, {
      display: narrow ? 'none' : 'block',
      left: '50%',
      transform: 'translateX(-50%)',
      bottom: `calc(100% + ${shift}px)`,
      width: `${diameter}px`,
      height: `${diameter}px`,
      borderRadius: '50%',
      backgroundColor: color,
      opacity: '1',
    });
  }
};

/** 标出这一章里预读过的生词。 */
// 查词卡片开着、或者正选着文字时不动书里的标注：包词会改动选中的那段文字，Readest 当成选区没了，就把卡片关了
// （开发者 10-21 遇到「卡片自己关掉」，网页上重现：查完新词、给它包标注的那一刻卡片关闭）。等卡片关了再标。
export const hasLookupPopup = () =>
  !!document.querySelector('[data-dict-content]:not([data-odybo-docked])');
const busy = (doc: Document) =>
  hasLookupPopup() ||
  [...docs.keys()].some((d) => {
    if (docs.get(d) !== docs.get(doc)) return false;
    const sel = d.defaultView ? d.getSelection() : null;
    return !!sel && !sel.isCollapsed;
  });
const waiting = new Map<Document, string>();
let waitTimer: ReturnType<typeof setInterval> | null = null;
const markLater = (doc: Document, book: string) => {
  waiting.set(doc, book);
  if (waitTimer) return;
  waitTimer = setInterval(() => {
    if ([...waiting.keys()].every((d) => d.defaultView && busy(d))) return;
    if (waitTimer) clearInterval(waitTimer);
    waitTimer = null;
    const list = [...waiting];
    waiting.clear();
    for (const [d, b] of list) if (d.defaultView) void markVocabInDoc(d, b);
  }, 800);
};

export const markVocabInDoc = async (doc: Document, book: string) => {
  docs.set(doc, book);
  void import('./dataSync').then((m) => m.syncSoon()); // 打开书时顺便和 WebDAV 同步（最多 10 分钟一次）
  if (busy(doc)) return markLater(doc, book);
  await markWords(doc, book);
  if (!doc.defaultView) return;
  if (busy(doc)) return markLater(doc, book);
  await markSentenceDots(doc, book); // 句末的点不管生词预读开没开
};

const markWords = async (doc: Document, book: string) => {
  try {
    const st = getSettings();
    if (!st.showVocabMarks) return clearOurs(doc);
    const pre = (await listByBook<PrefetchRecord>(PREFETCH, book)).filter((r) => r.kind === 'word');
    const own = (await listByBook<HistoryRecord>(HISTORY, book))
      .filter((r) => r.sentence && isVocab(r.answer, r.word))
      .map((r) => ({
        text: r.word,
        sentence: r.sentence,
        answer: r.answer,
        at: r.createdAt,
        nth: r.nth,
      }));
    // 忽略了的不标；移出生词本的，移出之前的记录不标（再查一次又会标）
    const identity = (r: { sentence: string; text: string; nth?: number }) =>
      [normalizeForKey(r.sentence), normalizeForKey(r.text), r.nth ?? 1].join('|');
    const existing = new Set(own.map(identity));
    const recs = [
      ...own,
      ...pre.filter((r) => !existing.has(identity(r))).map((r) => ({ ...r, at: r.createdAt })),
    ].filter((r) => {
      const lemma = lemmaOf({ word: r.text, answer: r.answer });
      return !isIgnored(lemma) && !isDeletedBefore(lemma, r.at);
    });
    if (!doc.defaultView) return;
    if (busy(doc)) return markLater(doc, book); // 读记录的这段时间里打开了查词卡片
    // 只改要变的（开发者 10-21：整章拆掉重标时文字会跳一下）：算出这一章应该有哪些标注，
    // 和已有的比——一样的不动，只是字不同的原地改字，不该有的拆掉，新的才包上
    let model = textModel(doc);
    const lower = model.text.toLowerCase();
    const flat = lower.replace(/\s+/g, ' ');
    const targets: {
      start: number;
      end: number;
      rec: { answer: string; text: string; related?: RelatedCard };
    }[] = [];
    const derived: typeof targets = [];
    const tombstones = exportRemoved();
    const now = Date.now();
    const bySentence = new Map<string, RegExpExecArray | null>();
    for (const rec of recs) {
      let sm = bySentence.get(rec.sentence);
      if (sm === undefined) {
        const norm = rec.sentence.trim().toLowerCase().replace(/\s+/g, ' ');
        if (!norm || !flat.includes(norm)) {
          sm = null;
        } else {
          const words = rec.sentence.split(/\s+/).filter(Boolean).map(escRe);
          sm = words.length ? new RegExp(words.join('\\s+'), 'i').exec(model.text) : null;
        }
        bySentence.set(rec.sentence, sm);
      }
      if (!sm) continue;
      const inSentence = lower.slice(sm.index, sm.index + sm[0].length);
      // 同一句里同一个词有几处时，标记录里的第几个（10-24；没有 nth 就是第 1 个）
      const wre = new RegExp(
        `\\b${escRe(rec.text.toLowerCase()).replace(/['’]/g, "['’]").replace(/\s+/g, '\\s+')}\\b`,
        'g',
      );
      let wm: RegExpExecArray | null = null;
      for (let k = 0; k < (rec.nth ?? 1); k++) {
        const m = wre.exec(inSentence);
        if (!m) {
          wm = null;
          break;
        }
        wm = m;
      }
      if (!wm) continue;
      const start = sm.index + wm.index;
      targets.push({ start, end: start + wm[0].length, rec });
      if (!st.phraseUnderline || /\s/.test(rec.text)) continue;
      const span = relatedPhrase(rec.answer, sm[0], wm.index);
      if (
        !span ||
        [span.label, span.text.toLowerCase()].some((l) => isIgnored(l) || isDeletedBefore(l, now))
      )
        continue;
      const nth = 1 + occurrences(sm[0], span.text).filter((o) => o.at < span.start).length;
      const key = occKey(span.text, nth);
      // 派生短语只要在这一句被用户删除过，就不再因原单词点开/刷新 rec.at 而复活；
      // 若用户后续手动重查该短语，会作为独立记录进入 targets，不受此限制。
      if (
        (tombstones[HISTORY + '|' + historyKey(book, key, rec.sentence)] ?? 0) > 0 ||
        (tombstones[PREFETCH + '|' + prefetchKey(book, key + ' | ' + rec.sentence)] ?? 0) > 0
      )
        continue;
      derived.push({
        start: sm.index + span.start,
        end: sm.index + span.end,
        rec: {
          text: span.text,
          answer: span.answer,
          related: {
            source: rec.text,
            book,
            sentence: rec.sentence,
            answer: span.answer,
            prefetched: !existing.has(identity(rec)),
          },
        },
      });
    }
    const gloss = st.vocabMarkStyle === 'gloss';
    const labelOf = (answer: string) => (gloss ? meaningOf(answer) || '●' : '●');
    const isPhrase = (t: { rec: { text: string } }) => /\s/.test(t.rec.text.trim());
    const style = (ruby: HTMLElement, rt: HTMLElement | null, t: (typeof targets)[number]) =>
      applyStyle(
        ruby,
        rt,
        labelOf(t.rec.answer),
        gloss,
        isPhrase(t),
        st.phraseUnderline,
        st.markOffset,
      );
    const separate =
      !gloss &&
      st.phraseUnderline &&
      !!doc.defaultView.Highlight &&
      !!doc.defaultView.CSS.highlights;
    const phrases = separate ? targets.filter(isPhrase) : [];
    if (separate) {
      // 独立查过的短语始终优先。同一范围只画一次。
      const ranges = new Set(phrases.map((t) => t.start + '|' + t.end));
      for (const t of derived) {
        const key = t.start + '|' + t.end;
        if (!ranges.has(key)) phrases.push(t);
        ranges.add(key);
      }
    }
    const words: typeof targets = [];
    const finish = () => {
      if (!gloss) fitVocabDots(doc, st.markOffset, st.phraseUnderline);
      if (phrases.length) drawPhrases(doc, phrases, words, textModel(doc).locate, model.text);
      else clearPhrases(doc);
    };
    const want = new Map<string, (typeof targets)[number]>();
    let lastEnd = 0;
    for (const t of targets.sort((a, b) => a.start - b.start || b.end - a.end)) {
      if (separate && isPhrase(t)) continue;
      if (t.start < lastEnd) continue;
      const start = model.locate(t.start);
      const end = model.locate(t.end, true);
      if (!start || !end) continue;
      // 斜体、链接等边界不可直接包成一个 ruby，保留其中能独立标记的词。
      // 已有的本程序标记则可能在下面解包，届时它们会重新合成一个文本节点。
      if (start.node !== end.node) {
        const outside = (node: Text) => {
          const parent = node.parentElement;
          return parent?.matches(`ruby.${OUR_CLASS}:not([data-odybo-lens])`)
            ? parent.parentElement
            : parent;
        };
        if (outside(start.node) !== outside(end.node)) continue;
      }
      want.set(`${t.start}:${t.end}`, t);
      words.push(t);
      lastEnd = t.end;
    }
    let removed = false;
    for (const ruby of [...doc.querySelectorAll(`ruby.${OUR_CLASS}`)]) {
      const { first, len } = baseOf(ruby);
      const start = model.offsetOf(first);
      const key = `${start}:${start + len}`;
      const t = start >= 0 ? want.get(key) : undefined;
      if (!t) {
        unwrapOne(ruby);
        removed = true;
        continue;
      }
      want.delete(key);
      style(ruby as HTMLElement, ruby.querySelector('rt'), t); // 样子没变就什么都不做
    }
    if (!want.size) {
      finish();
      return;
    }
    if (removed) model = textModel(doc); // 拆过的地方文字节点变了，重新算位置
    // 从后往前包，前面的位置不受影响
    const todo = [...want.values()].sort((a, b) => b.start - a.start);
    for (const t of todo) {
      const s = model.locate(t.start);
      const e = model.locate(t.end, true);
      if (!s || !e || s.node !== e.node || e.offset > e.node.length) continue;
      const lens = s.node.parentElement?.closest(`ruby.${LENS_CLASS}`) as HTMLElement | null;
      if (lens && !lens.classList.contains(OUR_CLASS)) {
        // 同一个词透镜也标了：换成我们的（只显示一层），记下透镜原来的提示，清掉时还原
        const rt = lens.querySelector('rt') as HTMLElement | null;
        lens.setAttribute('data-odybo-lens', rt?.textContent ?? '');
        lens.classList.add(OUR_CLASS);
        style(lens, rt, t);
        continue;
      }
      const range = doc.createRange();
      range.setStart(s.node, s.offset);
      range.setEnd(e.node, e.offset);
      const ruby = doc.createElement('ruby');
      ruby.className = `${LENS_CLASS} ${OUR_CLASS}`;
      ruby.setAttribute('cfi-skip', '');
      const rt = doc.createElement('rt');
      rt.setAttribute('cfi-inert', '');
      style(ruby, rt, t);
      try {
        ruby.appendChild(range.extractContents());
        ruby.appendChild(rt);
        range.insertNode(ruby);
      } catch {
        // 文档同时被改了：这一个不标
      }
    }
    finish();
  } catch (e) {
    console.warn('[odybo] 标生词失败', e);
  }
};

// ---------- 句末的点（开发者 10-23 想法，10-24 做） ----------
// 预读过的整句末尾标一个绿点，长句里预读过的一截末尾标一个淡一点的小点（一截正好到句末就只标整句的）。
// 点一下：选中这一句（或这一截）打开查词卡片，卡片认出是预读过的，直接显示（tapLookup.ts 的 odyboTapWord）。
// 点是 <span class="odybo-sent"><i></i></span>：span 是空的、宽高都是 0，圆点 <i> 绝对定位浮在句号右上方，不占位置——
// 行高、字距、换行和没有点时一样（10-24 开发者平板上看到：原来用 <ruby><rt>●</rt></ruby>，rt 把有点的那一行撑高约 10 像素、
// 点还占约 9 像素宽，整本书排版乱了）。点里没有文字，不会混进发给 AI 的文字，也不改动各个字在整章里的位置；cfi-inert 让 Readest 算阅读位置、高亮时不理它。
// data-odybo-start / end 记下这一句在整章文字里从哪到哪（整章文字不算 rt，标注增减不影响），点的时候按它选中。
const DOT_CLASS = 'odybo-sent';
const DOT_COLOR = '#10b981';

const markSentenceDots = async (doc: Document, book: string) => {
  try {
    const st = getSettings();
    const recs = st.sentenceDots
      ? (await listByBook<PrefetchRecord>(PREFETCH, book)).filter(
          (r) => r.kind === 'sent' || r.kind === 'chunk',
        )
      : [];
    const manual = st.sentenceDots
      ? (await listByBook<HistoryRecord>(HISTORY, book)).filter(
          (r) =>
            r.sentence &&
            normalizeForKey(r.word) === normalizeForKey(r.sentence) &&
            /【翻译】\s*[^\s【]/.test(r.answer),
        )
      : [];
    if (!doc.defaultView) return;
    if (busy(doc)) return markLater(doc, book);
    const model = textModel(doc);
    const flat = model.text.toLowerCase().replace(/\s+/g, ' ');
    const find = (s: string, from = 0) => {
      const norm = s.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!norm || (!from && !flat.includes(norm))) return null;
      const words = s.split(/\s+/).filter(Boolean).map(escRe);
      if (!words.length) return null;
      const re = new RegExp(words.join('\\s+'), 'gi');
      re.lastIndex = from;
      const m = re.exec(model.text);
      return m ? { start: m.index, end: m.index + m[0].length } : null;
    };
    // 这一章应该有哪些点：key = 点的位置（句子或一截的末尾）
    const want = new Map<string, { start: number; end: number; whole: boolean }>();
    const whole = new Set([
      ...recs.filter((x) => x.kind === 'sent').map((x) => x.text),
      ...manual.map((r) => r.sentence),
    ]);
    for (const text of whole) {
      const first = find(text);
      if (!first) continue;
      want.set(String(first.end), { ...first, whole: true });
      // 章名和节名可能只有大小写不同，共用一份缓存。不要把正文中的同名片段也标为整句。
      const headings = 'h1,h2,h3,h4,h5,h6';
      if (!model.locate(first.start)?.node.parentElement?.closest(headings)) continue;
      for (let at = find(text, first.end); at; at = find(text, at.end)) {
        const heading = model.locate(at.start)?.node.parentElement?.closest(headings);
        if (heading && normalizeForKey(heading.textContent || '') === normalizeForKey(text))
          want.set(String(at.end), { ...at, whole: true });
      }
    }
    for (const r of recs.filter((x) => x.kind === 'chunk')) {
      const sent = find(r.sentence);
      const at = sent ? find(r.text, sent.start) : find(r.text);
      if (!at || (sent && at.end > sent.end)) continue;
      if (!want.has(String(at.end))) want.set(String(at.end), { ...at, whole: false });
    }
    for (const dot of [...doc.querySelectorAll(`.${DOT_CLASS}`)]) {
      const key = dot.getAttribute('data-odybo-end') ?? '';
      const t = want.get(key);
      if (t && t.whole === dot.hasAttribute('data-odybo-whole')) {
        want.delete(key); // 已经有了，不动
        continue;
      }
      dot.remove();
    }
    // 从后往前插，前面的位置不受影响（点没有正文，其实插了也不影响，只是保险）
    for (const t of [...want.values()].sort((a, b) => b.end - a.end)) {
      const p = model.locate(t.end, true);
      if (!p) continue;
      const dot = doc.createElement('span');
      dot.className = DOT_CLASS;
      dot.setAttribute('cfi-inert', '');
      dot.setAttribute('data-odybo-start', String(t.start));
      dot.setAttribute('data-odybo-end', String(t.end));
      if (t.whole) dot.setAttribute('data-odybo-whole', '');
      // span 用 inline（不用 inline-block）：不多出换行的地方，点不会单独跑到下一行开头
      Object.assign(dot.style, { position: 'relative' });
      const i = doc.createElement('i');
      Object.assign(i.style, {
        position: 'absolute',
        border: `${DOT_PAD}em solid transparent`, // 四周透明的一圈，手指好点中
        backgroundClip: 'padding-box',
        backgroundColor: DOT_COLOR,
        borderRadius: '50%',
        opacity: t.whole ? '1' : '0.45',
        cursor: 'pointer',
      });
      dot.appendChild(i); // 大小、左右位置插进去以后按空隙算（fitDot）
      try {
        // 句子末尾落在一个标注（透镜或我们的生词）里面时，点放到那个标注后面，不插进它中间
        const host = p.node.parentElement?.closest('ruby');
        if (host && p.offset === p.node.data.length) host.after(dot);
        else {
          const range = doc.createRange();
          range.setStart(p.node, p.offset);
          range.collapse(true);
          range.insertNode(dot);
        }
      } catch {
        // 文档同时被改了：这一个不标
      }
    }
    // 每次都重算一遍：换了字号、设置里改了点的大小，空隙都变了
    const scale = st.sentenceDotSize / 100;
    for (const dot of doc.querySelectorAll<HTMLElement>(`.${DOT_CLASS}`)) fitDot(dot, scale);
  } catch (e) {
    console.warn('[odybo] 标句末的点失败', e);
  }
};

const DOT_PAD = 0.3; // 透明感应圈的宽（em）：整个感应区大约一个字宽，再大会盖住下一个词的开头

/** 点后面第一个字（跳过空格和生词上方的小字）的位置；找不到就 null */
const nextCharRect = (dot: Element) => {
  const doc = dot.ownerDocument;
  const w = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  w.currentNode = dot;
  for (let k = 0; k < 8; k++) {
    const n = w.nextNode() as Text | null;
    if (!n) return null;
    if (n.parentElement?.closest('rt')) continue;
    const at = n.data.search(/\S/);
    if (at < 0) continue;
    const r = doc.createRange();
    r.setStart(n, at);
    r.setEnd(n, at + 1);
    return r.getClientRects()[0] ?? null;
  }
  return null;
};

/**
 * 点的左右位置（10-25 开发者平板上看到：两端对齐时句号后面的空隙宽窄不一，点快贴上下一句的第一个字母）：
 * 圆点放在句末和下一个字之间空隙的正中。大小不跟着空隙变（试过按空隙缩小，空格才 0.25em 宽，大半的点缩得很小、大小不一），
 * 点比空隙宽时会伸到句号和下一个字上方——点的底边在基线上方 0.75em，比大写字母顶还高，碰不到字。
 * 下一个字不在这一行（句子在行尾、下一个字到了下一栏），照默认放在句号右上方。
 * scale：设置「点的大小」（1 = 100%）。
 */
const fitDot = (dot: HTMLElement, scale: number) => {
  const i = dot.firstElementChild as HTMLElement | null;
  if (!i) return;
  const fontPx =
    parseFloat(dot.ownerDocument.defaultView?.getComputedStyle(dot).fontSize ?? '') || 16;
  const size = (dot.hasAttribute('data-odybo-whole') ? 0.34 : 0.26) * scale; // 直径（em）；10-25 开发者说整句的点偏大，0.4 → 0.34
  let left = 0.05; // 圆点左边离句末多远（em）
  const at = dot.getBoundingClientRect();
  const next = nextCharRect(dot);
  if (next && Math.abs(next.top - at.top) < fontPx * 0.6) {
    const gap = (next.left - at.left) / fontPx;
    if (gap >= 0 && gap < 1.5) left = (gap - size) / 2;
  }
  const em = (v: number) => `${v.toFixed(3)}em`;
  Object.assign(i.style, {
    left: em(left - DOT_PAD),
    bottom: em(0.75 - DOT_PAD), // 圆点底边在基线上方 0.75em：比大写字母顶高
    width: em(size),
    height: em(size),
  });
};

/** 点的是句末的点：返回这一句（或这一截）的文字和选区；不是就 null */
export const sentenceOfDot = (target: Element | null): { word: string; range: Range } | null => {
  const dot = target?.closest(`.${DOT_CLASS}`);
  if (!dot) return null;
  const doc = dot.ownerDocument;
  const start = Number(dot.getAttribute('data-odybo-start'));
  const end = Number(dot.getAttribute('data-odybo-end'));
  if (!Number.isFinite(start) || !(end > start)) return null;
  const model = textModel(doc);
  const s = model.locate(start);
  const e = model.locate(end, true);
  if (!s || !e) return null;
  const range = doc.createRange();
  range.setStart(s.node, s.offset);
  range.setEnd(e.node, e.offset);
  return { word: model.text.slice(start, end).replace(/\s+/g, ' ').trim(), range };
};

/** 预读完、改了设置之后：把打开着的章节重新标一遍（只标这本书的；不传就全部）。 */
export const remarkOpenDocs = (book?: string) => {
  for (const [doc, b] of [...docs]) {
    if (!doc.defaultView) {
      docs.delete(doc); // 章节已经关掉
      continue;
    }
    if (!book || b === book) void markVocabInDoc(doc, b);
  }
};

/** 书的名字，和查词时一样的写法（书名 / 作者），记录都按它存 */
export const odyboBookName = (book?: { title?: string; author?: string } | null) =>
  [book?.title, book?.author].filter(Boolean).join(' / ');

/** 点的是不是我们标的生词（是的话算自己查，进生词本） */
export const isOurMark = (el: Element | null) => !!el?.classList.contains(OUR_CLASS);
