import React, { useEffect, useMemo, useState } from 'react';
import { ScreeningSummary } from './ScreeningSummary';
import { MdChevronLeft } from 'react-icons/md';
import {
  VOCAB_TABS,
  deleteVocab,
  formatTime,
  resumeLearning,
  ignoreVocab,
  inTab,
  loadVocab,
  type VocabEntry,
} from './vocab';

type SortBy = 'count' | 'last';
const SORT_KEY = 'odybo.vocabSort';
const loadSort = (): SortBy => {
  try {
    return localStorage.getItem(SORT_KEY) === 'last' ? 'last' : 'count';
  } catch {
    return 'count';
  }
};
const SORTS: { id: SortBy; label: string }[] = [
  { id: 'count', label: '次数' },
  { id: 'last', label: '最新' },
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 原句里把查的那个词标粉色加粗。 */
const Sentence: React.FC<{ text: string; word: string }> = ({ text, word }) => {
  if (!text) return null;
  const m = word.trim() ? text.match(new RegExp(esc(word.trim()), 'i')) : null;
  if (!m || m.index === undefined) return <span>{text}</span>;
  return (
    <span>
      {text.slice(0, m.index)}
      <b className='text-pink-500'>{m[0]}</b>
      {text.slice(m.index + m[0].length)}
    </span>
  );
};

const VocabRow: React.FC<{ e: VocabEntry; onDelete: () => void; onIgnore: () => void }> = ({
  e,
  onDelete,
  onIgnore,
}) => {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    const t = setTimeout(() => setConfirming(false), 3000);
    return () => clearTimeout(t);
  }, [confirming]);
  return (
    <div className='pe-4'>
      <button
        type='button'
        className='flex min-h-14 w-full items-center gap-3 text-start'
        onClick={() => setOpen(!open)}
      >
        <span className='min-w-0 flex-1'>
          <span className='font-semibold'>{e.lemma}</span>
          <span className='text-base-content/60 ms-2 text-sm'>{e.count} 次</span>
          <span className='text-base-content/80 block truncate text-sm'>{e.meaning}</span>
        </span>
        <span className='text-base-content/60 shrink-0 text-xs'>
          {e.last ? formatTime(e.last) : '未查过'}
        </span>
      </button>
      {open && (
        <div className='space-y-2 pb-3 text-sm'>
          {e.forms.length > 1 && (
            <div className='text-base-content/70'>写法：{e.forms.join('、')}</div>
          )}
          {e.lookups.map((l) => (
            <div key={l.createdAt + '-' + l.sentence} className='border-base-200 border-s-2 ps-2'>
              <div className='text-base-content/60 text-xs'>
                {l.book || '（未知书名）'}　{formatTime(l.createdAt)}
              </div>
              <div className='italic'>
                <Sentence text={l.sentence} word={l.word} />
              </div>
            </div>
          ))}
          <div className='flex justify-end gap-2'>
            <button type='button' className='btn btn-ghost btn-sm' onClick={onIgnore}>
              {e.status === 'learning' ? '标为已掌握' : '恢复学习'}
            </button>
            <button
              type='button'
              disabled={e.status === 'deleted'}
              className={`btn btn-sm ${confirming ? 'btn-error' : 'btn-ghost'}`}
              onClick={() => (confirming ? onDelete() : setConfirming(true))}
            >
              {confirming ? '再点一次确认删除' : '删除'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

const VocabPage: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const [list, setList] = useState<VocabEntry[] | null>(null);
  const [tab, setTab] = useState('learning');
  const [type, setType] = useState('all');
  const [age, setAge] = useState('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(50);
  const reload = () => {
    void loadVocab().then(setList);
  };
  useEffect(reload, []);
  const tabs = [
    ['learning', '学习中'],
    ['mastered', '已掌握'],
    ['deleted', '已删除'],
  ] as const;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const time = VOCAB_TABS.find((t) => t.id === age);
    return (list ?? []).filter(
      (e) =>
        (type === 'all' || (type === 'phrase') === e.lemma.includes(' ')) &&
        (!time || (e.last && inTab(e, time))) &&
        (!q || [e.lemma, ...e.forms].some((w) => w.toLowerCase().includes(q))),
    );
  }, [list, type, age, query]);
  const [sortBy, setSortBy] = useState<SortBy>(loadSort);
  const chooseSort = (s: SortBy) => {
    setSortBy(s);
    try {
      localStorage.setItem(SORT_KEY, s);
    } catch {}
  };
  const shown = filtered.filter((e) => e.status === tab);
  if (sortBy === 'last') shown.sort((a, b) => b.last - a.last);
  return (
    <div className='my-2 w-full space-y-2'>
      <div className='flex flex-wrap items-center justify-between'>
        <button type='button' className='btn btn-ghost btn-sm gap-1 ps-1' onClick={onBack}>
          <MdChevronLeft className='h-5 w-5' />
          生词本
        </button>
        <ScreeningSummary count={list?.length} />
      </div>
      <input
        aria-label='搜索词库'
        className='input input-bordered w-full'
        placeholder='搜索单词、词形或短语'
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setLimit(50);
        }}
      />
      <div className='grid grid-cols-2 gap-2'>
        <select
          className='select select-sm select-bordered w-full min-w-0'
          aria-label='词项类型'
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setLimit(50);
          }}
        >
          <option value='all'>单词和短语</option>
          <option value='word'>单词</option>
          <option value='phrase'>短语</option>
        </select>
        <select
          className='select select-sm select-bordered w-full min-w-0'
          aria-label='查询时间'
          value={age}
          onChange={(e) => {
            setAge(e.target.value);
            setLimit(50);
          }}
        >
          <option value='all'>全部时间</option>
          {VOCAB_TABS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div role='tablist' className='grid grid-cols-3 rounded-xl bg-base-200 p-1'>
        {tabs.map(([id, name]) => (
          <button
            type='button'
            role='tab'
            aria-selected={tab === id}
            className={tab === id ? 'bg-base-100 rounded-lg p-2 font-semibold' : 'p-2'}
            key={id}
            onClick={() => {
              setTab(id);
              setLimit(50);
            }}
          >
            {name}
            <span className='block text-xs'>{filtered.filter((e) => e.status === id).length}</span>
          </button>
        ))}
      </div>
      <div className='flex items-center justify-between'>
        <span className='text-xs'>排序</span>
        <div role='tablist' className='tabs tabs-boxed tabs-sm w-fit'>
          {SORTS.map((s) => (
            <button
              key={s.id}
              type='button'
              role='tab'
              className={`tab ${sortBy === s.id ? 'tab-active' : ''}`}
              onClick={() => chooseSort(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <div className='card eink-bordered border-base-200 bg-base-100 border'>
        <div className='divide-base-200 divide-y ps-4'>
          {list === null ? '读取中…' : !shown.length ? '没有符合条件的词项' : null}
          {shown.slice(0, limit).map((e) => (
            <VocabRow
              key={e.lemma}
              e={e}
              onDelete={() => {
                deleteVocab(e.lemma);
                reload();
                void import('./marks').then((m) => m.remarkOpenDocs());
              }}
              onIgnore={() => {
                if (e.status === 'learning') ignoreVocab(e.lemma);
                else resumeLearning(e.lemma);
                reload();
                void import('./marks').then((m) => m.remarkOpenDocs());
              }}
            />
          ))}
          {shown.length > limit && (
            <button type='button' className='btn w-full' onClick={() => setLimit(limit + 50)}>
              继续显示（共 {shown.length} 项）
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default VocabPage;
