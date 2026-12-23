import { ReadingHelp, screeningTip } from './ReadingHelp';
import { screening } from './screening';
export function ScreeningSummary({ count }: { count?: number }) {
  return (
    <ReadingHelp
      label={count === undefined ? '正在载入…' : '个人词库 · ' + count + ' 项'}
      tip={screeningTip + (!screening() ? ' 尚未载入筛选结果，请在 WebDAV 同步中点“合并”。' : '')}
    />
  );
}
