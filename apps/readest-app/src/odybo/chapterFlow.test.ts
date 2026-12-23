import { it, expect, vi, afterEach } from 'vitest';
import { reserve } from './pending';
import { readSections } from './chapterRanges';
import { saveBatch } from './batchCards';
import { batchLookup } from './lookupAI';
import { rollingPrefetch } from './prefetch';
import { importScreening } from './screening';
const store = vi.hoisted(() => ({
  current: 0,
  docs: [] as Document[],
  range: null as Range | null,
  records: new Map<string, unknown>(),
}));
vi.mock('@/store/readerStore', () => ({
  useReaderStore: {
    getState: () => ({
      getProgress: () => ({ range: store.range, index: store.current }),
      getView: () => ({
        renderer: { getContents: () => [{ doc: store.docs[store.current], index: store.current }] },
      }),
    }),
  },
}));
vi.mock('@/store/bookDataStore', () => ({
  useBookDataStore: {
    getState: () => ({
      getBookData: () => ({
        bookDoc: {
          toc: ['0#a', '0#b', '2#c'].map((href) => ({ href, label: href })),
          splitTOCHref: (v: string) => v.split('#'),
          sections: store.docs.map((doc, i) => ({
            id: String(i),
            createDocument: async () => doc,
          })),
        },
      }),
    }),
  },
}));
vi.mock('./history', async (original) => ({
  ...(await original<typeof import('./history')>()),
  listAll: async () => [],
  listByBook: async () => [],
  getRecord: async (_: string, k: string) => store.records.get(k),
  addChapterRecord: async (r: { key: string }) => {
    store.records.set(r.key, r);
    return true;
  },
}));
vi.mock('./lookupAI', async (original) => ({
  ...(await original<typeof import('./lookupAI')>()),
  batchLookup: vi.fn(),
}));
vi.mock('./marks', () => ({ remarkOpenDocs: vi.fn() }));
afterEach(() => {
  store.records.clear();
  localStorage.clear();
  vi.resetAllMocks();
});
it('scans same-file anchors, split chapters, remainder and multiple choices', async () => {
  store.docs = [
    '<p id="a">A</p><p id="b">B</p>',
    '<p>Part two</p><p>Here</p>',
    '<p>Last</p><p id="c">Next</p>',
  ].map((x) => new DOMParser().parseFromString(x, 'text/html'));
  store.current = 1;
  store.range = store.docs[1]!.createRange();
  store.range.selectNodeContents(store.docs[1]!.querySelectorAll('p')[1]!);
  expect((await readSections('book')).blocks).toEqual(['B', 'Part two', 'Here', 'Last']);
  expect((await readSections('book', { scope: 'rest', selected: [] })).blocks).toEqual([
    'Here',
    'Last',
  ]);
  expect((await readSections('book', { scope: 'select', selected: [0, 2] })).blocks).toEqual([
    'A',
    'Next',
  ]);
});
it('does not hold unrelated words or books while waiting', async () => {
  const release = await reserve(['one', 'two']);
  const pending = reserve(['two', 'three']);
  const other = await reserve(['four']);
  other();
  release();
  (await pending)();
});
it.each([
  true,
  false,
])('rolling mode %s waits for an overlapping chapter request and reuses its answer', async (rollingFull) => {
  localStorage.setItem('odybo.settings', JSON.stringify({ rollingFull, vocabPrefetch: true }));
  importScreening(
    JSON.stringify({ version: 1, words: { account: { account: 'no' } }, phrases: {}, forms: {} }),
  );
  const t = {} as Parameters<typeof saveBatch>[0];
  const item = {
    text: 'account',
    sentence: 'An account.',
    nth: 1,
    para: 'An account.',
    prev: '',
    next: '',
  };
  let resolve!: (s: string) => void;
  vi.mocked(batchLookup).mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const first = saveBatch(t, 'demo', [item], new Map());
  await vi.waitFor(() => expect(batchLookup).toHaveBeenCalledOnce());
  const second = rollingPrefetch({
    book: 'demo',
    context: 'Start. An account.',
    at: 0,
    selection: 'Start',
    translator: t,
    promptVersion: 'test',
  });
  await new Promise((r) => setTimeout(r, 20));
  resolve(
    JSON.stringify({
      translations: ['说明'],
      cards: [
        [1, 'account', 'a', 'a', 'n.', '描述', '语境', '无', '无', '无', 'account', 'other', '无'],
      ],
    }),
  );
  await Promise.all([first, second]);
  expect(batchLookup).toHaveBeenCalledOnce();
  expect(store.records.size).toBe(1);
});
