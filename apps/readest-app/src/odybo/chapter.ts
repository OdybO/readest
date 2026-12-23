import { knownNames, saveBatch, batchLimit } from './batchCards';
import { getContextTranslator } from '@/services/dictionaries/providers/contextProvider';
import { reserve } from './pending';
import { useBookDataStore } from '@/store/bookDataStore';
import { readSections, type Choice } from './chapterRanges';
import { getSettings } from './settings';
import { getPrompts } from './remotePrompts';
import { batchLookup, lookupWarning, describeFailure } from './lookupAI';
import {
  getRecord,
  isRemoved,
  HISTORY,
  PREFETCH,
  historyKey,
  listByBook,
  addChapterRecord,
  exportRemoved,
  fingerprint,
  prefetchKey,
  type PrefetchRecord,
} from './history';
import {
  vocabAhead,
  vocabKey,
  requestVocab,
  validRow,
  vocabRowToAnswer,
  splitSentences,
} from './prefetch';
import { vocabForPrefetch } from './vocab';
import { occKey, markNth, markAt, buildUserPrompt, systemFor } from './prompt';
import { odyboBookName } from './marks';
type Target = {
  para: string;
  text: string;
  sentence: string;
  nth: number;
  prev: string;
  next: string;
  kind: 'word' | 'sent';
};
const keys = (book: string, item: Target) => ({
  key: item.kind === 'word' ? vocabKey(book, item) : prefetchKey(book, item.text),
  history: historyKey(book, occKey(item.text, item.nth), item.sentence),
});
export async function previewRange(bookKey: string, choice?: Choice, signal?: AbortSignal) {
  const { blocks, label, index, pivot, offset, file } = await readSections(bookKey, choice, signal);
  if (!blocks.length) throw Error('没有可读取的正文，请检查范围。');
  // 从当前位置开始时保留所在整句，避免截断词组或破坏历史匹配键。
  if (choice?.scope === 'rest' && offset && blocks[0]) {
    const paragraph = blocks[0];
    let cut = 0;
    for (const sentence of splitSentences(paragraph)) {
      const at = paragraph.indexOf(sentence, cut);
      if (at < 0 || at + sentence.length > offset) break;
      cut = at + sentence.length;
    }
    blocks[0] = paragraph.slice(cut).trimStart();
  }

  const body = blocks.filter((x) => x.trim());
  if (!body.length) throw Error('没有可读取的正文，请检查范围。');
  const prose = body.filter((x) => /[.!?]/.test(x));
  const first = prose[0] ?? body[0]!;
  const last = prose.at(-1) ?? body.at(-1)!;
  return {
    blocks: body,
    label,
    index,
    pivot,
    offset,
    file,
    edges: [
      { para: first, sentence: splitSentences(first)[0] ?? first },
      { para: last, sentence: splitSentences(last).at(-1) ?? last },
    ],
  };
}
export async function scanSection(bookKey: string, choice?: Choice) {
  const book = odyboBookName(useBookDataStore.getState().getBookData(bookKey)?.book);
  if (!book) throw Error('无法识别书籍');
  const { blocks, label, index, pivot, file, edges } = await previewRange(bookKey, choice);
  const st = getSettings();
  const entries = await vocabForPrefetch(st.vocabMinCount, st.vocabDays);
  const existing = new Set(
    (await Promise.all([HISTORY, PREFETCH].map((s) => listByBook<{ key: string }>(s, book))))
      .flat()
      .map((x) => x.key),
  );
  const removed = exportRemoved();
  const found = await vocabAhead(
    book,
    blocks.map((text) => ({ text, from: 0 })),
    entries,
    { word: '', sentence: '', nth: 1 },
    Infinity,
    existing,
  );
  const words: Target[] = found.missing.map((x) => ({ ...x, kind: 'word' as const }));
  // 整章从当前段落开始，读到末尾再补前面；保留原来的上下文次序。
  if (pivot > 0) {
    const ahead = new Set(blocks.slice(pivot));
    const first = words.findIndex((item) => ahead.has(item.para));
    if (first > 0) words.push(...words.splice(0, first));
  }
  const sentences: Target[] = [];
  const seen = new Set<string>();
  for (const para of blocks)
    for (const sentence of splitSentences(para)) {
      if (!/[.!?]["”’)]?\d{0,3}$/.test(sentence)) continue;
      const item: Target = {
        text: sentence,
        sentence,
        para,
        kind: 'sent',
        nth: 1,
        prev: '',
        next: '',
      };
      const { key, history } = keys(book, item);
      if (!seen.has(key) && !existing.has(key) && !existing.has(history)) sentences.push(item);
      seen.add(key);
    }
  const keep = (item: Target) => {
    const { key, history } = keys(book, item);
    return !removed[PREFETCH + '|' + key] && !removed[HISTORY + '|' + history];
  };
  const translator = getContextTranslator();
  return {
    book,
    label,
    index,
    file,
    edges,
    words: words.filter(keep),
    sentences: sentences.filter(keep),
    ready: found.ready,
    model: translator?.model,
    id: translator?.id,
  };
}
export type Plan = Awaited<ReturnType<typeof scanSection>>;
export const batchSize = batchLimit;
export async function prepare(
  plan: Plan,
  mode: 'short' | 'full' | 'batch',
  includeSentences: boolean,
  stop: () => boolean,
  update: (saved: number, done: number) => void,
  offset = 0,
  initialSaved = 0,
  parallel = 1,
) {
  const t = getContextTranslator();
  if (!t || t.id !== plan.id || t.model !== plan.model)
    throw Error('请先在语境查词中选择模型，然后重新扫描。');
  const prompts = getPrompts();
  const version = fingerprint(prompts.system);
  const items = includeSentences ? [...plan.words, ...plan.sentences] : plan.words;
  let saved = initialSaved,
    done = offset;
  const start = Date.now();
  const names = mode === 'batch' ? await knownNames(plan.book) : new Map<string, string>();
  while (done < items.length && !stop()) {
    await new Promise((resolve) => setTimeout(resolve, 16));
    if (stop()) break;
    if (mode === 'batch' && items[done]!.kind === 'word') {
      const width = parallel === 3 || parallel === 2 ? parallel : 1;
      const jobs = [];
      for (let n = 0; n < width; n++) {
        const at = done + n * batchSize;
        if (at >= plan.words.length) break;
        const group = items.slice(at, Math.min(plan.words.length, at + batchSize));
        jobs.push(
          saveBatch(t, plan.book, group, names).then((result) => ({
            ...result,
            size: group.length,
          })),
        );
      }
      // Keep the resume cursor at the first failed wave. Stored answers are skipped on retry.
      const results = await Promise.allSettled(jobs);
      let size = 0;
      let failure = '';
      for (const r of results) {
        if (r.status === 'rejected') {
          failure = describeFailure(r.reason);
          continue;
        }
        saved += r.value.added;
        size += r.value.size;
        if (r.value.missing) failure = '批量词卡部分不完整，已保留有效结果。继续预读可补缺。';
      }
      if (!failure) done += size;
      update(saved, done);
      if (failure) throw Error(failure);
      continue;
    }
    const quick = mode === 'short' && items[done]!.kind === 'word';
    const batch = items.slice(
      done,
      quick ? Math.min(plan.words.length, done + batchSize) : done + 1,
    );
    const unlock = await reserve(batch.map((item) => keys(plan.book, item).key));
    try {
      const live = await Promise.all(
        batch.map(async (item) => {
          const { key, history } = keys(plan.book, item);
          return (await isPending(key, history)) ? item : null;
        }),
      );
      const todo = live.filter((item): item is Target => !!item);
      if (todo.length) {
        const signal = AbortSignal.timeout(120000);
        let answers: string[];
        try {
          if (quick) {
            const rows = await requestVocab(t, plan.book, todo, signal);
            answers = todo.map((item, i) => {
              const parts = rows.get(i + 1);
              return validRow(parts, item.text) ? vocabRowToAnswer(parts) : '';
            });
          } else {
            const item = todo[0]!;
            const context =
              item.kind === 'word'
                ? item.para.replace(item.sentence, () =>
                    markNth(item.sentence, item.text, item.nth),
                  )
                : markAt(item.para, item.text, item.para.indexOf(item.text));
            const answer = await batchLookup(
              t,
              systemFor(prompts.system, item.kind === 'sent' ? 'sentence' : 'full'),
              buildUserPrompt(plan.book, item.text, context),
              signal,
            );
            answers = [
              item.kind === 'sent'
                ? /【翻译】\s*[^【\s]/.test(answer)
                  ? answer
                  : ''
                : !lookupWarning(answer) && answer.includes('【这里的意思】')
                  ? answer
                  : '',
            ];
          }
        } catch (e) {
          throw Error(describeFailure(e));
        }
        for (const [i, item] of todo.entries()) {
          const answer = answers[i];
          if (!answer) continue;
          const { key, history } = keys(plan.book, item);
          const rec: PrefetchRecord = {
            key,
            kind: item.kind,
            book: plan.book,
            text: item.text,
            para: item.para,
            sentence: item.sentence,
            nth: item.nth,
            answer,
            promptVersion: version,
            createdAt: Date.now(),
            model: t.model ?? '',
            short: quick,
          };
          if (await addChapterRecord(rec, history)) saved++;
        }

        if (answers.some((a) => !a)) {
          update(saved, done);
          throw Error('部分回答格式不完整，已保存有效结果。继续预读可补缺。');
        }
      }
    } finally {
      unlock();
    }
    done += batch.length;
    update(saved, done);
  }
  return { saved, done, elapsed: Date.now() - start };
}

async function isPending(key: string, h: string) {
  return (
    !isRemoved(PREFETCH, key, 1) &&
    !isRemoved(HISTORY, h, 1) &&
    !(await getRecord(PREFETCH, key)) &&
    !(await getRecord(HISTORY, h))
  );
}
