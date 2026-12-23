import { openVocabBook } from './vocabLink';
import { ReadingHelp, cardTip, screeningTip } from './ReadingHelp';
import { useState, useEffect } from 'react';
import { batchSize, previewRange, scanSection, type Plan } from './chapter';
import { chapterContext, type Choice } from './chapterRanges';
import {
  useChapterJob,
  startChapter,
  pauseChapter,
  continueChapter,
  clearChapter,
} from './chapterJob';

export function ChapterPanel({
  bookKey,
  book,
  onClose,
  onBack,
}: {
  bookKey: string;
  book: string;
  onClose: () => void;
  onBack: () => void;
}) {
  const [ctx] = useState(() => {
    try {
      return chapterContext(bookKey);
    } catch {
      return null;
    }
  });
  const job = useChapterJob(book);
  const index = ctx?.selected ?? -1;
  const [scope, setScope] = useState<Choice['scope']>(index < 0 ? 'file' : 'whole');
  const [ids, setIds] = useState<number[]>(index < 0 ? [] : [index]);
  const [plan, setPlan] = useState<Plan>();
  const [mode, setMode] = useState<'batch' | 'short' | 'full'>('batch');
  const [parallel, setParallel] = useState(1);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [edges, setEdges] = useState<Plan['edges']>();
  const [edgeError, setEdgeError] = useState('');
  useEffect(() => {
    if (!ctx || job || plan) return;
    setEdges(undefined);
    setEdgeError('');
    if (scope === 'select' && !ids.length) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      previewRange(bookKey, { scope, selected: ids }, ctrl.signal)
        .then((r) => {
          if (!ctrl.signal.aborted) setEdges(r.edges);
        })
        .catch((e) => {
          if (!ctrl.signal.aborted) setEdgeError(String(e.message));
        });
    }, 120);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [ctx, job, bookKey, scope, ids, plan]);
  const scan = async () => {
    setBusy(true);
    setMsg('');
    try {
      setPlan(await scanSection(bookKey, { scope, selected: ids }));
    } catch (e) {
      setPlan(undefined);
      setMsg(e instanceof Error ? e.message : '无法扫描本章');
    } finally {
      setBusy(false);
    }
  };
  const count = plan?.words.length ?? 0;
  const phrases = plan?.words.filter((w) => /\s/.test(w.text)).length ?? 0;
  const total = count + (sent ? (plan?.sentences.length ?? 0) : 0);
  const calls =
    (mode === 'full' ? count : Math.ceil(count / batchSize)) +
    (sent ? (plan?.sentences.length ?? 0) : 0);
  return (
    <div className='space-y-3 text-sm'>
      <div className='flex items-center justify-between'>
        <button type='button' className='btn btn-ghost btn-sm' onClick={onBack}>
          ‹ 返回
        </button>
        <b className='text-base'>章节预读</b>
        <button type='button' className='btn btn-ghost btn-sm' onClick={onClose}>
          关闭
        </button>
      </div>
      {job ? (
        <div className='space-y-3' data-testid='chapter-progress'>
          <div className='max-h-24 overflow-auto font-medium'>{job.label}</div>
          <div className='bg-base-100 space-y-2 rounded-xl p-4'>
            <div className='flex justify-between'>
              <b>{job.message}</b>
              <span className='whitespace-nowrap tabular-nums'>
                {job.done} / {job.total}
              </span>
            </div>
            <progress
              className='progress progress-primary w-full'
              max={job.total}
              value={job.done}
            />
            <div>
              本任务新增 {job.saved} 条
              {job.done > job.saved
                ? ' · 跳过已有或已移除 ' + (job.done - job.saved) + ' 条'
                : ' · 保留已有答案'}
            </div>
          </div>
          {job.status === 'running' || job.status === 'pausing' ? (
            <>
              <p>关闭面板后继续预读，可正常翻页和查词。暂停会等当前批次结束。</p>
              <div className='flex gap-2'>
                <button
                  className='btn flex-1'
                  disabled={job.status === 'pausing'}
                  onClick={() => pauseChapter(book)}
                >
                  暂停
                </button>
                <button className='btn btn-primary flex-1' onClick={onClose}>
                  继续阅读
                </button>
              </div>
            </>
          ) : (
            <>
              {job.status !== 'complete' && (
                <button
                  className='btn btn-primary w-full'
                  onClick={() => void continueChapter(book)}
                >
                  继续预读
                </button>
              )}
              <button
                className='btn w-full'
                onClick={() => {
                  clearChapter(book);
                  setPlan(undefined);
                }}
              >
                {job.status === 'complete' ? '选择其他章节' : '结束任务并保留结果'}
              </button>
            </>
          )}
        </div>
      ) : !ctx ? (
        <p>请先打开可重排的 EPUB 正文。</p>
      ) : (
        <>
          <div className='bg-base-100 rounded-xl p-3'>
            <ReadingHelp label='个人词库' tip={screeningTip}>
              <button
                type='button'
                className='btn btn-sm btn-ghost'
                onClick={() => {
                  onClose();
                  void openVocabBook();
                }}
              >
                生词本 ›
              </button>
            </ReadingHelp>
            <p className='mt-1 font-semibold'>{ctx.rows[index]?.label || ctx.label}</p>
          </div>
          <fieldset disabled={busy}>
            <ReadingHelp
              label='预读范围'
              tip={
                '当前整章：按目录从本章开头读到下一目录项之前。\n从当前阅读位置到章末：从当前阅读位置所在的完整句子开始，跳过本章前面的内容。\n选择章节：按目录勾选一章或多章。\n按正文文件预读：读取 EPUB 内当前这一整个文件。它可能只包含半章，也可能包含多章。目录缺失或分章不准时可用。'
              }
            />
            {(
              [
                ['whole', '当前整章'],
                ['rest', '从当前阅读位置到章末'],
                ['select', '选择章节'],
                ['file', '按正文文件预读'],
              ] as const
            ).map(([v, label]) => {
              if (
                (index < 0 && (v === 'whole' || v === 'rest')) ||
                (v === 'select' && !ctx.rows.length)
              )
                return null;
              const option = (
                <label key={v} className='flex min-h-10 cursor-pointer items-center gap-3'>
                  <input
                    type='radio'
                    name='scope'
                    className='radio radio-sm radio-primary'
                    checked={scope === v}
                    onChange={() => {
                      setScope(v);
                      setPlan(undefined);
                      setMsg('');
                    }}
                  />
                  {label}
                </label>
              );
              return v === 'file' && index >= 0 ? (
                <details key={v} className='py-2'>
                  <summary className='cursor-pointer'>
                    高级选项{scope === 'file' ? ' · 按正文文件预读' : ''}
                  </summary>
                  {option}
                </details>
              ) : (
                option
              );
            })}
            {scope === 'select' && (
              <div
                className='bg-base-100 mt-2 max-h-44 overflow-y-auto overscroll-contain rounded-lg p-2'
                ref={(el) => {
                  if (el && !el.dataset['ready']) {
                    el.dataset['ready'] = '1';
                    el.scrollTop = Math.max(
                      0,
                      (el.querySelector<HTMLElement>('[aria-current]')?.offsetTop ?? 0) -
                        el.offsetTop -
                        44,
                    );
                  }
                }}
              >
                {ctx.rows.map((row, i) => (
                  <label
                    key={i}
                    aria-current={index === i ? 'location' : undefined}
                    className='flex min-h-11 cursor-pointer items-center gap-2'
                    style={{ paddingLeft: Math.min(row.depth, 3) * 12 }}
                  >
                    <input
                      type='checkbox'
                      className='checkbox checkbox-sm checkbox-primary'
                      checked={ids.includes(i)}
                      onChange={() => {
                        setIds(ids.includes(i) ? ids.filter((n) => n !== i) : [...ids, i]);
                        setPlan(undefined);
                      }}
                    />
                    {row.label}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          {scope === 'select' && !ids.length ? (
            <p>请勾选章节</p>
          ) : (
            <div
              className='rounded-xl bg-base-100 p-3 space-y-2'
              data-testid='range-preview'
              key={scope + ids.join(',')}
            >
              {(plan?.edges ?? edges)?.map(({ para, sentence }, i) => (
                <details key={i + sentence}>
                  <summary className='cursor-pointer'>
                    <span className='text-xs text-base-content/70'>
                      {i ? '结束位置' : '开始位置'} · 点开看段落
                    </span>
                    <span className='mt-1 line-clamp-2 break-words' lang='en'>
                      {sentence.length > 175
                        ? i
                          ? '…' + sentence.slice(-170)
                          : sentence.slice(0, 170) + '…'
                        : sentence}
                    </span>
                  </summary>
                  <p className='mt-2 max-h-44 overflow-auto break-words border-l-2 pl-2 leading-relaxed'>
                    {para}
                  </p>
                </details>
              )) ??
                (edgeError || '正在读取原文…')}
            </div>
          )}
          <div className='text-base-content/70 text-xs'>
            {scope === 'file'
              ? '仅扫描当前 EPUB 正文文件，可能与目录章节不同。'
              : '按目录条目划分，子章节可单独勾选。'}{' '}
            扫描不调用 AI。
          </div>
          <button
            className='btn btn-outline w-full'
            type='button'
            disabled={busy || (scope === 'select' && !ids.length)}
            onClick={scan}
          >
            {busy ? '扫描中…' : plan ? '重新扫描' : '扫描本章'}
          </button>
          {msg && <p role='alert'>{msg}</p>}
          {plan && (
            <div className='space-y-3 border-t border-base-300 pt-3'>
              <div className='max-h-16 overflow-auto font-medium'>{plan.label}</div>
              <div className='grid grid-cols-3 gap-1 rounded-xl bg-base-100 p-3 text-center'>
                {['待补单词', '待补短语', '已有答案'].map((v, i) => (
                  <div key={v}>
                    <div className='text-xl font-semibold tabular-nums'>
                      {[count - phrases, phrases, plan.ready][i]}
                    </div>
                    <span className='text-xs'>{v}</span>
                  </div>
                ))}
              </div>
              <ReadingHelp
                label='词卡内容'
                tip={cardTip + '\n逐词完整：每个位置单独请求完整解释，适合少量细查，通常较慢。'}
              />
              <select
                aria-label='词卡内容'
                className='select select-bordered w-full'
                value={mode}
                onChange={(e) => setMode(e.target.value as typeof mode)}
              >
                <option value='batch'>批量完整 · 每批最多 10 处</option>
                <option value='short'>批量简答 · 每批最多 10 处</option>
                <option value='full'>逐词完整 · 每处单独查询</option>
              </select>
              {mode === 'batch' && (
                <ReadingHelp
                  label='同时预读'
                  tip='一次并行发送几批。选 3 批最多同时查 30 处，通常更快。手动查词优先，已发出的批次会继续。'
                >
                  <select
                    className='select select-bordered w-36'
                    aria-label='并发批次'
                    value={parallel}
                    onChange={(e) => setParallel(Number(e.target.value))}
                  >
                    {[1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {n} 批
                      </option>
                    ))}
                  </select>
                </ReadingHelp>
              )}
              <label className='flex min-h-10 items-center gap-2'>
                <input
                  type='checkbox'
                  className='checkbox checkbox-sm'
                  checked={sent}
                  onChange={(e) => setSent(e.target.checked)}
                />
                另备整句翻译（{plan.sentences.length} 句）
              </label>
              <p className='text-base-content/75 text-xs'>
                {plan.model || '未配置模型'} · 预计 {calls} 次请求
                {mode === 'batch' && !sent && calls > 0
                  ? ' · 约 ' + Math.ceil(Math.ceil(calls / parallel) * 0.55) + ' 分钟（参考）'
                  : ''}
                。保留已有答案。
              </p>
              <button
                className='btn btn-primary w-full'
                disabled={!total || busy || !plan.model}
                onClick={() => startChapter(plan, mode, sent, parallel)}
              >
                开始预读
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
