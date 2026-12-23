import { create } from 'zustand';
import { prepare, type Plan } from './chapter';
import { remarkOpenDocs } from './marks';

type Mode = Parameters<typeof prepare>[1];
type Job = {
  label: string;
  total: number;
  done: number;
  saved: number;
  status: 'running' | 'pausing' | 'paused' | 'error' | 'complete';
  message: string;
};
type Work = { plan: Plan; mode: Mode; parallel: number; sent: boolean; stop: boolean };
const work = new Map<string, Work>();
const useJobs = create<Record<string, Job>>(() => ({}));
export const useChapterJob = (book: string) => useJobs((s) => s[book]);
function publish(book: string, state: Job) {
  useJobs.setState({ [book]: state });
}
export function pauseChapter(book: string) {
  const job = useJobs.getState()[book],
    w = work.get(book);
  if (!job || !w || job.status !== 'running') return;
  w.stop = true;
  publish(book, { ...job, status: 'pausing', message: '本批结束后暂停' });
}
export function clearChapter(book: string) {
  const job = useJobs.getState()[book];
  if (job?.status === 'running' || job?.status === 'pausing') return;
  work.delete(book);
  const next = { ...useJobs.getState() };
  delete next[book];
  useJobs.setState(next, true);
}
export function startChapter(plan: Plan, mode: Mode, sent: boolean, parallel = 1) {
  if (work.has(plan.book)) return;
  work.set(plan.book, { plan, mode, sent, parallel, stop: false });
  publish(plan.book, {
    label: plan.label,
    total: plan.words.length + (sent ? plan.sentences.length : 0),
    done: 0,
    saved: 0,
    status: 'paused',
    message: '',
  });
  void continueChapter(plan.book);
}
export async function continueChapter(book: string) {
  const task = work.get(book);
  const job = useJobs.getState()[book];
  if (!task || !job || !['paused', 'error'].includes(job.status)) return;
  task.stop = false;
  const { plan, mode, sent } = task;
  let marked = job.saved;
  const refresh = () => {
    if (typeof window !== 'undefined' && window.requestIdleCallback)
      window.requestIdleCallback(() => remarkOpenDocs(book), { timeout: 1500 });
    else setTimeout(() => remarkOpenDocs(book), 80);
  };
  let current: Job = { ...job, status: 'running', message: '后台预读中' };
  publish(book, current);
  try {
    const result = await prepare(
      plan,
      mode,
      sent,
      () => task.stop,
      (saved, done) => {
        current = {
          ...current,
          done,
          saved,
          status: task.stop ? 'pausing' : 'running',
          message: task.stop ? '本批结束后暂停' : '后台预读中',
        };
        publish(book, current);
        if (saved > marked && done < job.total && !task.stop) {
          marked = saved;
          refresh();
        }
      },
      job.done,
      job.saved,
      task.parallel,
    );
    const complete = result.done === job.total;
    if (complete) work.delete(book);
    publish(book, {
      ...current,
      status: complete ? 'complete' : 'paused',
      message: complete ? '预读完成' : '已暂停',
    });
  } catch (err) {
    publish(book, {
      ...current,
      status: 'error',
      message: err instanceof Error ? err.message : '预读中断，可继续补缺',
    });
  } finally {
    refresh();
  }
}
