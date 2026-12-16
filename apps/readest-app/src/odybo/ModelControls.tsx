import { useState, useRef, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import env from '@/services/environment';
import { useCustomTranslatorStore } from '@/store/customTranslatorStore';
import { getContextTranslator } from '@/services/dictionaries/providers/contextProvider';
import { fetchOpenRouterModels } from '@/services/ai/providers/OpenRouterProvider';
import type { CustomTranslator } from '@/types/translation';
import { buildUserPrompt, systemFor } from './prompt';
import { getPrompts } from './remotePrompts';
import { requestVocab, validRow } from './prefetch';
import {
  streamLookup,
  modelWithSuffix,
  recordFailure,
  LookupIssue,
  lookupWarning,
} from './lookupAI';

type Probe = '测试连接' | '测试语境查词' | '测试生词预读';
const tests: Probe[] = ['测试连接', '测试语境查词', '测试生词预读'];
export async function probe(config: CustomTranslator, kind: Probe, signal: AbortSignal) {
  const start = Date.now();
  if (kind === '测试生词预读') {
    const items = ['She sat on the river bank.', 'He put his money in the bank.'].map(
      (sentence) => ({ sentence, text: 'bank', prev: '', next: '' }),
    );
    const rows = await requestVocab(config, 'Test', items, signal);
    if (rows.size !== 2 || ![1, 2].every((i) => validRow(rows.get(i), 'bank')))
      throw new LookupIssue('已返回正文，预读编号、目标词或字段不正确');
    return '解析 2/2 · ' + [1, 2].map((i) => rows.get(i)?.[2]).join(' / ');
  }
  const quick = kind === '测试连接';
  let first = 0;
  const text = await streamLookup(
    config,
    quick ? '只翻译成简体中文。' : systemFor(getPrompts().system, 'full'),
    quick ? 'Hello, world.' : buildUserPrompt('Test', 'bank', 'She sat on the river ⟦bank⟧.'),
    signal,
    () => {
      first ||= Date.now();
    },
  );
  if (
    !quick &&
    (!text.includes('【这里的意思】') ||
      !text.includes('【整句翻译】') ||
      lookupWarning(text) ||
      !/^【原形】\s*bank\s*$/im.test(text))
  )
    throw new LookupIssue('已返回正文，' + (lookupWarning(text) || '未解析到 bank 的原形'));
  return (
    '首字 ' +
    (first - start) +
    ' ms · ' +
    (quick
      ? text.slice(0, 50)
      : '解析成功 · ' + text.match(/【这里的意思】\s*([^\n]+)/)?.[1]?.slice(0, 50))
  );
}

export function ModelControls({
  config,
  onChange,
}: {
  config: CustomTranslator;
  onChange: (model: string) => void;
}) {
  const [models, setModels] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [task, setTask] = useState('');
  const [result, setResult] = useState<{ error: boolean; text: string }>();
  const active = getContextTranslator();
  const pending = useRef<AbortController | null>(null);
  const model = config.model?.trim() ?? '';
  const baseUrl = config.baseUrl?.trim() ?? '';
  const suffix =
    model.match(/\((low|medium|high|xhigh|minimal|none|auto)\)$/i)?.[1]?.toLowerCase() ?? '';
  const base = modelWithSuffix(model, '');
  const matches = models.filter((m) => m.toLowerCase().includes(query.trim().toLowerCase()));
  useEffect(() => {
    setModels([]);
    setOpen(false);
  }, [baseUrl, config.apiKey]);
  useEffect(() => {
    setResult(undefined);
    setTask('');
    return () => {
      pending.current?.abort();
    };
  }, [model, baseUrl, config.apiKey, config.temperature, config.thinking, config.name]);
  async function run(kind: Probe | '刷新模型') {
    const start = Date.now();
    const c = new AbortController();
    pending.current = c;
    const list = kind === '刷新模型';
    const timer = setTimeout(
      () => c.abort(new DOMException('Timeout', 'TimeoutError')),
      list ? 15000 : kind === '测试生词预读' ? 90000 : 60000,
    );
    setTask(kind);
    setResult(undefined);
    const draft = { ...config, model, baseUrl };
    try {
      if (list) {
        const all = await fetchOpenRouterModels(baseUrl, config.apiKey ?? '', c.signal);
        c.signal.throwIfAborted();
        const ids = [
          ...new Set(all.map((m) => m?.id).filter((id) => typeof id === 'string' && id.trim())),
        ].sort();
        if (!ids.length) throw new LookupIssue('未取得模型列表，可继续手填模型名');
        setModels(ids);
        setOpen(true);
        setQuery('');
      } else {
        const text = await probe(draft, kind, c.signal);
        c.signal.throwIfAborted();
        setResult({
          error: false,
          text: kind + '通过 · ' + text + ' · 总计 ' + (Date.now() - start) + ' ms',
        });
      }
    } catch (err) {
      if (c.signal.reason?.name !== 'AbortError')
        setResult({
          error: true,
          text:
            kind +
            ' · ' +
            recordFailure(kind, draft, start, c.signal.reason ?? err) +
            (list ? '。可手填模型名' : ''),
        });
    } finally {
      clearTimeout(timer);
      if (pending.current === c) setTask('');
    }
  }
  return (
    <div className='flex min-w-0 flex-col gap-2 text-sm'>
      <div className='break-words text-xs opacity-75'>
        书内当前使用 {active ? active.name + ' · ' + active.model : '未配置'}
      </div>
      <input
        className='input input-sm w-full'
        aria-label='完整模型名'
        id='ct-model'
        placeholder='完整模型名，可手填'
        value={config.model ?? ''}
        onChange={(e) => onChange(e.target.value)}
      />
      <div className='flex flex-wrap items-center gap-2'>
        <select
          aria-label='模型后缀'
          className='select select-sm w-auto'
          value={suffix}
          disabled={!base}
          onChange={(e) => onChange(modelWithSuffix(model, e.target.value))}
        >
          <option value=''>无后缀</option>
          {['low', 'medium', 'high', 'xhigh', 'minimal', 'none', 'auto'].map((x) => (
            <option value={x} key={x}>
              ({x})
            </option>
          ))}
        </select>
        <button
          className='btn btn-sm btn-outline'
          type='button'
          disabled={!!task || !baseUrl}
          onClick={() => void run('刷新模型')}
        >
          刷新模型
        </button>
        {!!models.length && (
          <button type='button' className='btn btn-sm btn-ghost' onClick={() => setOpen(!open)}>
            {open ? '收起列表' : '选择模型'} ({models.length})
          </button>
        )}
      </div>
      {!!models.length && !!model && !models.includes(model) && (
        <span className='text-xs'>
          {models.includes(base)
            ? '已找到基础名，后缀请实测确认'
            : '列表未包含此模型，已保留输入，请实测确认'}
        </span>
      )}
      {open && (
        <>
          <input
            aria-label='搜索模型'
            placeholder='搜索模型'
            className='input input-sm w-full'
            type='search'
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className='border-base-content/20 max-h-40 overflow-y-auto rounded-lg border'>
            {matches.map((id) => (
              <button
                className='hover:bg-base-200 block w-full px-3 py-2 text-start break-all'
                type='button'
                key={id}
                onClick={() => {
                  onChange(id !== modelWithSuffix(id, '') ? id : modelWithSuffix(id, suffix));
                  setOpen(false);
                }}
              >
                {id}
              </button>
            ))}
            {!matches.length && <div className='p-2'>没有匹配的模型</div>}
          </div>
        </>
      )}
      <div className='break-words text-xs'>
        测试草稿 · {config.name || '未命名'} · {model || '未填模型'}
      </div>
      <div className='flex flex-wrap gap-2'>
        {tests.map((kind) => (
          <button
            key={kind}
            type='button'
            className='btn btn-sm btn-outline'
            disabled={!!task || !baseUrl || !model}
            onClick={() => void run(kind)}
          >
            {kind}
          </button>
        ))}
      </div>
      {(task || result) && (
        <div role='status' className={result?.error ? 'text-error break-words' : 'break-words'}>
          {task ? task + '…' : result?.text}
        </div>
      )}
    </div>
  );
}

function InlineEditor({
  config,
  close,
  retry,
}: {
  config: CustomTranslator;
  close: () => void;
  retry: () => void;
}) {
  const [model, setModel] = useState(config.model ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!useCustomTranslatorStore.getState().loaded)
      await useCustomTranslatorStore.getState().loadCustomTranslators(env);
    const store = useCustomTranslatorStore.getState();
    const active = getContextTranslator();
    if (!store.loaded || active?.id !== config.id || active.updatedAt !== config.updatedAt) {
      setError('翻译器已变更或尚未就绪，请重新打开');
      return;
    }
    setBusy(true);
    try {
      store.updateTranslator(config.id, { model: model.trim() });
      await store.saveCustomTranslators(env);
      close();
      retry();
    } catch {
      setError('保存失败，请在设置中确认模型');
      setBusy(false);
    }
  };
  return (
    <div
      className='flex w-full flex-col gap-2 py-2'
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <ModelControls config={{ ...config, model }} onChange={setModel} />
      <div className='flex flex-wrap gap-2'>
        <button type='button' className='btn btn-sm' disabled={busy} onClick={close}>
          取消
        </button>
        <button
          type='button'
          className='btn btn-sm btn-primary'
          disabled={busy || !model.trim()}
          onClick={() => void save()}
        >
          保存并重查
        </button>
      </div>
      {error && <div className='text-error'>{error}</div>}
    </div>
  );
}

// The provider owns a plain DOM container. Tear down this React island with the lookup.
export function openModelEditor(
  parent: HTMLElement,
  signal: AbortSignal,
  onClose: () => void,
  retry: () => void,
) {
  const config = getContextTranslator();
  if (!config || signal.aborted) {
    onClose();
    return;
  }
  const host = document.createElement('div');
  host.style.width = '100%';
  parent.append(host);
  const root = createRoot(host);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', close);
    host.remove();
    queueMicrotask(() => root.unmount());
    onClose();
  };
  signal.addEventListener('abort', close, { once: true });
  root.render(
    <InlineEditor
      config={config}
      close={close}
      retry={() => {
        if (!signal.aborted) retry();
      }}
    />,
  );
  return close;
}
