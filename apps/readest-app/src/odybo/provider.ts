// 语境查词：顶替 Readest 的「语境词典」（同一个 id），用我们自己的提示词，答案边出边显示。
// 接入点：services/dictionaries/registry.ts 里 builtinFor 返回这个 provider。
// AI 的地址、密钥、模型用 Readest 设置里的「自定义翻译器（OpenAI 兼容）」，和原来的语境词典一样。
import { getContextTranslator } from '@/services/dictionaries/providers/contextProvider';
import { streamLookup, lookupWarning, LookupIssue, recordFailure, diagnostics } from './lookupAI';
import type { DictionaryProvider } from '@/services/dictionaries/types';
import { BUILTIN_PROVIDER_IDS } from '@/services/dictionaries/types';
import {
  buildChunkPrompt,
  buildUserPrompt,
  isChunkOf,
  kindOfSelection,
  markAt,
  nthInSentence,
  occKey,
  systemFor,
} from './prompt';
import { getPrompts, refreshPrompts } from './remotePrompts';
import { syncSoon } from './dataSync';
import { contextFor } from './selection';
import { pickSentence, renderAnswer } from './render';
import {
  addMissingHistory,
  HISTORY,
  PREFETCH,
  deleteRecord,
  findHistory,
  fingerprint,
  getRecord,
  historyKey,
  prefetchKey,
  saveHistory,
} from './history';
import { getSettings } from './settings';
import { remarkOpenDocs } from './marks';
import {
  deleteVocab,
  resumeLearning,
  ignoreVocab,
  isIgnored,
  isVocab,
  lemmaOf,
  undeleteVocab,
  unignoreVocab,
} from './vocab';
import { openVocabBook } from './vocabLink';
import {
  findPrefetched,
  findPrefetchedWord,
  isAutoPrefetch,
  isShortAnswer,
  rollingPrefetch,
  resumePrefetch,
  setAutoPrefetch,
} from './prefetch';

import { layoutDockedAnswer } from './topDictionary';
import { relatedCard, showChoices, viewingMarkedItem } from './phraseLayer';

const REQUEST_TIMEOUT_MS = 60_000;
const MAX_CACHE = 200;
const cache = new Map<string, { answer: string; model: string }>(); // 内存里的一份，省得每次读本机记录

/** 弹窗在查询中会把内容藏起来、没展开时只显示 4 行；我们的查词要边出边显示、整个显示。
 * 接入点：app/reader/components/annotator/DictionaryResultsView.tsx 用这个判断。 */
export const isOdyboStreamingProvider = (provider: DictionaryProvider) =>
  provider === odyboContextProvider;

export const odyboContextProvider: DictionaryProvider = {
  id: BUILTIN_PROVIDER_IDS.context,
  kind: 'builtin',
  label: '语境查词',
  async lookup(word, ctx) {
    const configured = getContextTranslator();
    if (!configured) {
      ctx.container.textContent =
        '还没有设置 AI：在设置里添加一个 OpenAI 兼容的自定义翻译器（N1 的地址、密钥、模型）。';
      return { ok: true, headword: word, sourceLabel: '语境查词' };
    }
    let translator = configured;
    ctx.container.textContent = '正在检查本机记录…';
    const current = () => translator.name + ' · ' + translator.model;
    // 提示词：WebDAV 上有就用那边的（remotePrompts.ts）；这次用手上的那份，顺便在后台看看有没有更新
    void refreshPrompts();
    syncSoon(); // 我们的数据和 WebDAV 同步（最多 10 分钟一次，dataSync.ts）
    const prompts = getPrompts();
    const PROMPT_VERSION = fingerprint(prompts.system);
    const sel = ctx.selection;
    // 整段上下文对不上时（比如在词典里点了另一个词），退回 Readest 自己算的前后文
    const mine = contextFor(word);
    // 点单词透镜的小字查的：记成 lens（只是记一下来源；10-21 起透镜查的也进生词本）
    const lensSource = mine?.fromLens ? ('lens' as const) : undefined;
    const before = (sel?.before ?? '').trim();
    const context = mine
      ? mine.context
      : [before, word, sel?.after].filter(Boolean).join(' ').trim();
    // 选中处在上下文里的位置：我们的整段算法直接给出；退回 Readest 的前后文时，就在前文后面
    const at = mine ? mine.at : before ? before.length + 1 : 0;
    const sentence = pickSentence(context, word, at);
    // 选中的是所在句里的第几个，段落里用 ⟦ ⟧ 括出选中的那一处（10-24：同一个词出现不止一次时 AI 分不清是哪一处）
    const nth = nthInSentence(context, word, at, sentence);
    const marked = markAt(context, word, at);
    // 选中的是长句里的一截：照小工具，把整句一起发过去，只翻译这一截
    const chunk = !!(sel && sentence && isChunkOf(word, sentence));
    const prompt = chunk
      ? buildChunkPrompt(sel?.bookTitle ?? '', word, sentence, marked, '', prompts.chunk)
      : buildUserPrompt(sel?.bookTitle ?? '', word, sel ? marked : '');
    // 句子与长句片段使用精简提示词。
    const system = systemFor(prompts.system, kindOfSelection(word, chunk));
    // 答案出完才在音标那行右边放「删除」（查词中途不放）
    const render = (container: HTMLElement, answer: string, done: boolean, note = '') => {
      renderAnswer(container, answer, {
        word,
        sentence,
        done,
        dark: ctx.isDarkMode,
        note,
        action: done && answer ? deleteButton() : undefined,
      });
      if (done) showChoices(container, word);
    };
    // 查过没有：同一本书 + 同一个选中的内容 + 同一句（找不到所在句时用整段上下文代替）+ 句里第几个（第 2 个起才带）
    const book = [sel?.bookTitle, sel?.bookAuthor].filter(Boolean).join(' / ');
    const key = historyKey(book, occKey(word, nth), sentence || context);
    const rec = await findHistory(key);
    if (ctx.signal.aborted) return { ok: false, reason: 'error', message: 'aborted' };
    const hit = rec ?? cache.get(key);
    const related = relatedCard(word, book, sentence);
    let previous = hit;
    let saving: Promise<unknown> = Promise.resolve(); // 正在存的这次记录：删除要等它存完再删
    // 「删除」：误点查出来的留着没用（开发者 10-23）。要点两次。删掉这次的记录（这一次如果用的是预读的答案，
    // 那条预读也删，下次再选同一处会重新问 AI），书里这一处的标注拆掉，关掉卡片；删除会同步给别的设备（history.ts）
    const deleteButton = () => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-xs btn-ghost text-error shrink-0';
      btn.textContent = '删除';
      let armed = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (!armed) {
          armed = true;
          btn.textContent = '再点一次删除';
          // 红底时去掉红字（text-error），用按钮自带的白字，不然红底红字看不清（开发者 10-23）
          btn.classList.replace('btn-ghost', 'btn-error');
          btn.classList.remove('text-error');
          timer = setTimeout(() => {
            armed = false;
            btn.textContent = '删除';
            btn.classList.replace('btn-error', 'btn-ghost');
            btn.classList.add('text-error');
          }, 3000);
          return;
        }
        if (timer) clearTimeout(timer);
        btn.disabled = true;
        await saving;
        await deleteRecord(HISTORY, key);
        cache.delete(key);
        for (const pk of [
          prefetchKey(book, word),
          prefetchKey(book, `${occKey(word, nth)} | ${sentence}`),
        ])
          if (await getRecord(PREFETCH, pk)) await deleteRecord(PREFETCH, pk);
        // 先清选区并关闭临时浮窗再重标，避免顶部停靠模式残留选区导致 busy(doc) 推迟刷新
        const openDocs = (window as unknown as Record<string, Map<Document, string>>)[
          '__odyboDocs'
        ];
        if (openDocs)
          for (const [d, b] of openDocs)
            if (b === book) d.defaultView?.getSelection()?.removeAllRanges();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        remarkOpenDocs(book);
      });
      return btn;
    };
    // 又查了一次：刷新「最近查询」时间（生词本按它分栏；删掉的生词再查一次也会因此回来）
    // 自己选中再查一次：原来是点透镜查的那条也改记成自己查的（这样才进生词本）
    // 点透镜又查一次：原来已经算自己查的（或点过「加入生词本」）就保持，不降回透镜
    // 浏览双标卡片时只读旧记录，切换卡片也不刷新计数和时间。
    const fromMark = mine?.fromMark || viewingMarkedItem(word);
    const preview =
      fromMark ||
      !!(
        rec && (await getRecord(PREFETCH, prefetchKey(book, `${occKey(word, nth)} | ${sentence}`)))
      );
    if (rec && !preview)
      saving = saveHistory({
        ...rec,
        createdAt: Date.now(),
        source: rec.source === 'lens' ? (lensSource ?? 'lookup') : rec.source,
        times: (rec.times ?? 1) + 1,
        firstAt: rec.firstAt ?? rec.createdAt,
      }).then(() => remarkOpenDocs(book)); // 透镜那条改成自己查的：书里补标
    if (ctx.signal.aborted) return { ok: false, reason: 'error', message: 'aborted' };
    // 查完（不管是不是本机记录）就从这里往后预读：开了「本书句子预读」预读句子，开着「生词预读」预读生词
    // （两个开关分开，10-23）；底部有句子预读的开关和进度
    let generation = 0;
    const prefetchFrom = () => {
      const currentGeneration = ++generation;
      return rollingPrefetch({
        translator,
        book,
        context,
        at,
        selection: word,
        selectedSentence: sentence,
        selectedNth: nth,
        promptVersion: PROMPT_VERSION,
        ahead: mine?.ahead,
        onProgress: (p) => {
          if (currentGeneration !== generation || ctx.signal.aborted) return;
          // 句子、生词分开数，哪样没做就不写（开发者 10-23：只预读生词时原来显示在句子预读那一行，像句子在跑）
          // 生词：这次补了几个 / 往后已经备好几个（没到补货线就不问，只显示备好的）
          const parts = [
            (p.sentTotal ? `句子 ${p.sentDone}/${p.sentTotal}` : '') +
              (p.sentSkipped ? `（${p.sentSkipped} 句简单，跳过）` : ''),
            p.wordTotal
              ? `生词 ${p.wordDone}/${p.wordTotal}` +
                (p.wordReady ? `（往后已备 ${p.wordReady} 个）` : '')
              : p.wordReady
                ? `生词往后已备 ${p.wordReady} 个`
                : '',
          ].filter(Boolean);
          const done = p.sentDone === p.sentTotal && p.wordDone === p.wordTotal;
          if (p.error) {
            setStatus(p.error, true);
            return;
          }
          setStatus(parts.length ? `预读：${parts.join(' · ')}${done ? '，完成' : '…'}` : '');
        },
      }).catch(() => {
        if (currentGeneration === generation) setStatus('预读失败，请检查本机数据后重试', true);
      });
    };
    let closeEditor: (() => void) | undefined;
    let statusEl: HTMLElement | null = null;
    const setStatus = (t: string, error = false) => {
      if (!statusEl || ctx.signal.aborted) return;
      if (statusEl.dataset['status'] === t) return;
      statusEl.dataset['status'] = t;
      statusEl.textContent = t;
      if (error) {
        statusEl.append(
          action('重试预读', () => {
            closeEditor?.();
            translator = getContextTranslator() ?? translator;
            resumePrefetch();
            setStatus('正在重试预读…');
            void prefetchFrom();
          }),
        );
        modelButton(statusEl);
      }
    };
    // 先存好这次的查词记录，再往后预读（开发者 10-23）：不然刚查的词还不在生词本里，
    // 书里后面它出现的地方这一轮找不到，要等下次查词才补。卡片底部画好时只记下要预读，存完由 kickPrefetch 开始
    let pendingPrefetch = false;
    const kickPrefetch = () => {
      if (!pendingPrefetch) return;
      pendingPrefetch = false;
      void saving.then(() => prefetchFrom());
    };
    // 答案下面画一条分隔线，下面是可操作的部分：生词按钮、本书句子预读
    const footer = (answer: string) => {
      const section = document.createElement('div');
      Object.assign(section.style, {
        borderTop: '1px solid color-mix(in srgb, currentColor 20%, transparent)',
        marginTop: '12px',
        paddingTop: '10px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
        fontSize: '0.8em',
      });
      section.addEventListener('click', (e) => e.stopPropagation()); // 不让词典卡片把点击当成「展开」
      section.append(
        action(isShortAnswer(answer) ? '完整解释 · 用当前模型查' : '用当前模型重新查', retry),
      );
      vocabButtons(section, answer);
      if (mine) prefetchRow(section); // 没有整段上下文时不预读
      if (section.childElementCount) ctx.container.append(section);
      layoutDockedAnswer(ctx.container);
    };
    const prefetchRow = (section: HTMLElement) => {
      const row = document.createElement('label');
      Object.assign(row.style, {
        display: 'flex',
        alignItems: 'center',
        gap: '6px',
        cursor: 'pointer',
      });
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'checkbox checkbox-sm';
      box.checked = isAutoPrefetch(book);
      box.disabled = getSettings().prefetchAllBooks; // 设置里开了「所有书」时，这里不能单独关
      box.addEventListener('change', () => {
        setAutoPrefetch(book, box.checked);
        if (box.checked) void prefetchFrom();
      });
      row.append(
        box,
        document.createTextNode(
          getSettings().prefetchAllBooks
            ? `所有书句子预读（往后 ${getSettings().prefetchAhead} 截，设置里改）`
            : `本书句子预读（往后 ${getSettings().prefetchAhead} 截）`,
        ),
      );
      // 进度单独一行（句子、生词分开），不挤在句子预读的开关后面
      statusEl = document.createElement('div');
      statusEl.style.opacity = '0.7';
      section.append(row, statusEl);
      if (box.checked || getSettings().vocabPrefetch) pendingPrefetch = true;
    };
    const action = (label: string, fn: () => void) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-sm btn-outline self-start';
      button.textContent = label;
      button.onclick = (e) => {
        e.stopPropagation();
        fn();
      };
      return button;
    };
    const retry = () => {
      closeEditor?.();
      generation++;
      resumePrefetch();
      void askAI();
    };
    const modelButton = (parent: HTMLElement) => {
      const choose = action('选模型', async () => {
        choose.disabled = true;
        try {
          const { openModelEditor } = await import('./ModelControls');
          if (!ctx.signal.aborted && parent.isConnected)
            closeEditor = openModelEditor(
              parent,
              ctx.signal,
              () => {
                closeEditor = undefined;
                choose.disabled = false;
              },
              retry,
            );
        } catch {
          choose.textContent = '请到自定义翻译器设置修改模型';
        }
      });
      parent.append(choose);
    };
    // 查的是单词或短语：两个开关按钮，按当前状态显示，点一下切换；最右边「生词本」直接打开生词本
    //   生词本：在生词本里 ⇄ 已移出（移出后再查会回来）
    //     点透镜小字查的也算（开发者 10-21：划词、点透镜都说明不认识），不用另外「加入生词本」
    //   忽略：没忽略 ⇄ 已忽略（忽略后再查也不进生词本）
    const vocabButtons = (section: HTMLElement, answer: string) => {
      if (!isVocab(answer, word)) return;
      const lemma = lemmaOf({ word, answer });
      if (!lemma) return;
      const row = document.createElement('div');
      Object.assign(row.style, { display: 'flex', flexWrap: 'wrap', gap: '8px' });
      let removed = false;
      const btnVocab = document.createElement('button');
      const btnIgnore = document.createElement('button');
      const btnBook = document.createElement('button');
      const paint = () => {
        const ignored = isIgnored(lemma);
        btnVocab.textContent = removed ? `已移出生词本 · 点击放回` : '移出生词本';
        btnVocab.className = `btn btn-sm ${removed ? 'btn-active' : 'btn-outline'}`;
        btnVocab.disabled = ignored;
        btnIgnore.textContent = ignored ? `已掌握 · 恢复学习` : '标为已掌握';
        btnIgnore.className = `btn btn-sm ${ignored ? 'btn-active' : 'btn-outline'}`;
      };
      for (const b of [btnVocab, btnIgnore, btnBook]) b.type = 'button';
      btnBook.textContent = '生词本';
      btnBook.className = 'btn btn-sm btn-outline';
      btnBook.style.marginInlineStart = 'auto'; // 靠最右
      btnBook.addEventListener('click', () => void openVocabBook());
      btnVocab.addEventListener('click', () => {
        if (removed) undeleteVocab(lemma);
        else deleteVocab(lemma);
        removed = !removed;
        paint();
        remarkOpenDocs(book); // 移出的词书里不标
      });
      btnIgnore.addEventListener('click', () => {
        if (isIgnored(lemma)) unignoreVocab(lemma);
        else ignoreVocab(lemma);
        paint();
        remarkOpenDocs(book); // 忽略了的词书里不标
      });
      paint();
      row.append(btnVocab, btnIgnore, btnBook);
      section.append(row);
    };
    // 预读的答案被用上了：也记进「自己查过的」（生词本才会算上这一次）
    const keep = (answer: string, model: string) =>
      addMissingHistory({
        key,
        book,
        word,
        sentence,
        context,
        answer,
        model,
        promptVersion: PROMPT_VERSION,
        source: 'prefetch',
        createdAt: Date.now(),
        ...(nth > 1 ? { nth } : {}),
      });
    // 问 AI（长提示词），边出边显示，存进「自己查过的」。没查过时走这里；短答案上点「完整解释」也走这里。
    // 放在「本机记录」「预读」那两条直接返回的路前面：按钮在那两条路上，点的时候要用到它
    const ok = () => ({ ok: true as const, headword: word, sourceLabel: translator.name });
    const showSaved = (value: { answer: string; model: string }, source: string) => {
      render(
        ctx.container,
        value.answer,
        true,
        source + ' · ' + (value.model || '原模型未知') + ' ｜ 当前 ' + current(),
      );
      footer(value.answer);
    };
    const askAI = async () => {
      if (ctx.signal.aborted) return ok();
      translator = getContextTranslator() ?? translator;
      const config = translator;
      const start = Date.now();
      const controller = new AbortController();
      const abort = () => controller.abort();
      const timer = setTimeout(abort, REQUEST_TIMEOUT_MS);
      ctx.signal.addEventListener('abort', abort, { once: true });
      render(ctx.container, '', false, current());
      let answer = '';
      try {
        answer = await streamLookup(config, system, prompt, controller.signal, (value) => {
          answer = value;
          render(ctx.container, value, false, '正在查询 · ' + current());
        });
        if (ctx.signal.aborted) return ok();
        const warning = lookupWarning(answer);
        if (warning) throw new LookupIssue(warning);
        await saving;
        if (ctx.signal.aborted) return ok();
        const model = config.model ?? '';
        // 请求期间可能从其他设备补入了同一条记录。已有答案保留，重查只作本次展示。
        const inserted = await addMissingHistory({
          key,
          book,
          word,
          sentence,
          context,
          answer,
          model,
          promptVersion: PROMPT_VERSION,
          source: lensSource ?? 'lookup',
          createdAt: Date.now(),
          ...(nth > 1 ? { nth } : {}),
        });
        if (!fromMark && isVocab(answer, word)) resumeLearning(lemmaOf({ word, answer }));
        if (inserted) {
          if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
          previous = { answer, model };
          cache.set(key, previous);
          remarkOpenDocs(book);
        }
        if (ctx.signal.aborted) return ok();
        render(
          ctx.container,
          answer,
          true,
          (inserted ? '本次查询 · ' : '仅预览，已保留原记录 · ') + current(),
        );
        footer(answer);
        kickPrefetch();
      } catch (err) {
        if (ctx.signal.aborted) return ok();
        const message = recordFailure(
          '语境查词',
          config,
          start,
          controller.signal.aborted ? new LookupIssue('请求超时（60 秒），请重试') : err,
        );
        ctx.container.replaceChildren();
        const panel = document.createElement('div');
        panel.className = 'flex flex-wrap items-center gap-2 py-2 text-sm';
        const info = document.createElement('div');
        info.className = 'text-error w-full break-words';
        info.setAttribute('role', 'alert');
        info.textContent = message + ' · ' + current() + (answer ? '（本次未保存）' : '');
        panel.append(info, action('重试', retry));
        modelButton(panel);
        const detail = document.createElement('div');
        detail.style.whiteSpace = 'pre-wrap';
        detail.className = 'w-full text-xs break-words';
        panel.append(
          action('查看详情', () => {
            detail.textContent = detail.textContent ? '' : diagnostics();
          }),
          detail,
        );
        ctx.container.append(panel);
        if (answer) {
          const raw = document.createElement('div');
          raw.style.whiteSpace = 'pre-wrap';
          raw.textContent = answer;
          ctx.container.append(raw);
        }
        if (previous) {
          const old = document.createElement('div');
          render(old, previous.answer, true, '保留的原答案 · ' + previous.model);
          ctx.container.append(old);
        }
      } finally {
        clearTimeout(timer);
        ctx.signal.removeEventListener('abort', abort);
      }
      return ok();
    };
    if (hit) {
      if (!fromMark && isVocab(hit.answer, word))
        resumeLearning(lemmaOf({ word, answer: hit.answer }));
      cache.set(key, hit);
      showSaved(hit, '本机记录');
      kickPrefetch();
      return { ok: true, headword: word, sourceLabel: translator.name };
    }
    if (related) {
      render(
        ctx.container,
        related.answer,
        true,
        '来自单词「' + related.source + '」的' + (related.prefetched ? '预读记录' : '查词记录'),
      );
      footer(related.answer);
      return { ok: true, headword: word, sourceLabel: '本机记录' };
    }
    // 选中的是预读过的一截或一句（至少 3 个词），或者按生词预读过的「这个词在这一句里」
    const pre =
      (await findPrefetchedWord(book, word, sentence, nth)) ?? (await findPrefetched(book, word));
    if (ctx.signal.aborted) return { ok: false, reason: 'error', message: 'aborted' };
    if (pre) {
      const inserted = await keep(pre.answer, pre.model).catch((error) => {
        console.warn('[odybo] 保存预读记录失败', error);
        return false;
      });
      if (ctx.signal.aborted) return ok();
      if (!inserted) {
        const saved = await findHistory(key);
        if (saved) {
          showSaved(saved, '本机记录');
          return ok();
        }
      }
      if (!fromMark && isVocab(pre.answer, word))
        resumeLearning(lemmaOf({ word, answer: pre.answer }));
      previous = pre;
      cache.set(key, pre);
      remarkOpenDocs(book);

      showSaved(pre, pre.note);
      kickPrefetch(); // 预读的答案记进「自己查过的」之后再往后预读
      return { ok: true, headword: word, sourceLabel: translator.name };
    }
    return askAI();
  },
};
