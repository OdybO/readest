import { useState } from 'react';
import { screening } from './screening';

export function ScreeningSummary() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('no');
  const [limit, setLimit] = useState(40);
  const db = screening();
  if (!db)
    return <p className='text-sm'>个人筛选词库尚未载入。请在「同步到 WebDAV」中点「合并」。</p>;
  const needle = query.toLowerCase().trim();
  const words = [...db.words.values()].flatMap((group) => [...group.entries()]);
  const phrases = [...db.decisions.entries()];
  const rows = [...words, ...phrases].filter(
    ([term, state]) => (filter === 'all' || filter === state) && term.includes(needle),
  );
  const unknown = words.filter(([, v]) => v === 'no').length;
  const phrasesNo = phrases.filter(([, v]) => v === 'no').length;
  return (
    <details className='border-base-300 rounded-lg border p-3 text-sm'>
      <summary className='cursor-pointer font-semibold'>个人筛选词库 · {db.count} 条判断</summary>
      <div className='mt-2 space-y-2'>
        <p>
          不认识的单词 {unknown} 条、短语 {phrasesNo} 条。按原始判断计数，预读时合并词形。
        </p>
        <div className='flex gap-2'>
          <input
            className='input input-bordered input-sm min-w-0 flex-1'
            aria-label='搜索筛选词库'
            placeholder='搜索单词或短语'
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(40);
            }}
          />
          <select
            aria-label='筛选状态'
            className='select select-sm select-bordered'
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setLimit(40);
            }}
          >
            <option value='no'>不认识</option>
            <option value='yes'>认识</option>
            <option value='all'>全部</option>
          </select>
        </div>
        <div className='max-h-52 overflow-y-auto'>
          {rows.slice(0, limit).map(([w, v]) => (
            <div className='flex justify-between gap-2 py-1' key={w}>
              <span>{w}</span>
              <span className='text-base-content/60'>{v === 'yes' ? '认识' : '不认识'}</span>
            </div>
          ))}
          {rows.length === 0 && '没有符合条件的词项'}
          {limit < rows.length && (
            <button type='button' className='btn btn-sm' onClick={() => setLimit(limit + 40)}>
              更多（共 {rows.length} 条）
            </button>
          )}
        </div>
      </div>
    </details>
  );
}
