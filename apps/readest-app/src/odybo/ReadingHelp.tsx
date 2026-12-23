import { useId, useState } from 'react';
import { FiInfo } from 'react-icons/fi';

export const screeningTip =
  '筛选结果和查词记录合并为一份跨书词库，词形按原形合并，短语单独记录。学习中的筛选词参与预读，已掌握或已删除的词不再自动查询。恢复学习或主动重查可重新加入。WebDAV 合并时只更新相关词项，保留原句记录。';
export const cardTip =
  '批量完整和批量简答每次最多查 10 处。完整词卡包含语境义、用法理由和整句翻译。简答只看音标、语境义、原形和构词，需要时可点“完整解释”。';
export function ReadingHelp({
  label,
  tip,
  children,
}: {
  label: string;
  tip: string;
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div>
      <div className='flex items-center justify-between gap-2'>
        <button
          type='button'
          aria-label={label + '说明'}
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          className='flex min-h-9 items-center gap-1 text-start'
        >
          <span>{label}</span>
          <FiInfo aria-hidden='true' className='h-4 w-4 shrink-0 text-base-content/60' />
        </button>
        {children}
      </div>
      <p
        id={id}
        hidden={!open}
        className='whitespace-pre-line text-xs leading-relaxed text-base-content/75 py-1'
      >
        {tip}
      </p>
    </div>
  );
}
