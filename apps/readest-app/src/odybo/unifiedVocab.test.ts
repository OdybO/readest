import { it, afterEach, expect, vi } from 'vitest';
import { importScreening, exportScreening, screenedMatches } from './screening';
import {
  loadVocab,
  vocabForPrefetch,
  ignoreVocab,
  resumeLearning,
  deleteVocab,
  exportFlags,
  importFlags,
} from './vocab';
const fake = vi.hoisted(() => ({ rows: [] as object[] }));
vi.mock('./history', async (original) => ({
  ...(await original<typeof import('./history')>()),
  listAll: async () => fake.rows,
}));
const initial = JSON.stringify({
  version: 1,
  words: { keep: { keep: 'no' }, cat: { cat: 'yes' } },
  forms: { kept: 'keep' },
  phrases: { 'keep up': 'no' },
});
afterEach(() => {
  localStorage.clear();
  fake.rows = [];
});
it('unifies historical lookups, inflections, flags and independent phrases across books', async () => {
  importScreening(initial);
  fake.rows = ['A', 'B'].map((book, i) => ({
    word: 'kept',
    answer: '【原形】keep',
    createdAt: 10 + i,
    book,
    sentence: 'She kept up.',
  }));
  const original = JSON.stringify(fake.rows);
  const status = async () => (await loadVocab()).find((x) => x.lemma === 'keep');
  expect((await status())?.count).toBe(2);
  ignoreVocab('kept');
  expect((await status())?.status).toBe('mastered');
  expect(
    screenedMatches('Kept up', (await vocabForPrefetch(1, 30)).db!, new Set()).map(
      (x) => x.surface,
    ),
  ).toEqual(['Kept up']);
  deleteVocab('keep');
  expect((await status())?.status).toBe('deleted');
  const flags = exportFlags();
  localStorage.clear();
  importScreening(initial);
  importFlags(flags);
  expect((await status())?.status).toBe('deleted');
  resumeLearning('keep');
  expect((await status())?.status).toBe('learning');
  expect(JSON.stringify(fake.rows)).toBe(original);
});
it('merges only tested terms, keeps a backup and resists stale device snapshots', async () => {
  importScreening(initial);
  const old = exportScreening();
  const partial = JSON.stringify({
    version: 1,
    words: { keep: { keep: 'yes' }, dog: { dog: 'no' } },
    phrases: {},
    forms: {},
    updatedAt: 500,
  });
  importScreening(partial);
  expect(JSON.parse(localStorage.getItem('odybo.screening.v1.backup')!).snapshot).toEqual(old);
  const updated = exportScreening();
  importScreening(JSON.stringify(old), 0, true);
  expect((await loadVocab()).map((e) => e.lemma).sort()).toEqual(['cat', 'dog', 'keep', 'keep up']);
  expect((await loadVocab()).find((x) => x.lemma === 'keep')?.status).toBe('mastered');
  localStorage.clear();
  importScreening(initial);
  importScreening(JSON.stringify(updated), 0, true);
  expect((await loadVocab()).find((x) => x.lemma === 'keep')?.status).toBe('mastered');
  expect(() => importScreening('{}')).toThrow();
  expect(exportScreening()).toEqual(updated);
});
