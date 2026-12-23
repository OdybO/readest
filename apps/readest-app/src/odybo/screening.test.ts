import { describe, it, expect, afterEach, vi } from 'vitest';
import { importScreening, screening, screenedMatches } from './screening';
import { columnsEnabled } from './columnsToggle';
import { layoutDockedAnswer } from './topDictionary';

const snapshot = JSON.stringify({
  version: 1,
  words: { account: { account: 'no' }, label: { label: 'yes', labeling: 'no' }, of: { of: 'yes' } },
  phrases: { 'account of': 'no', 'of course': 'yes' },
  forms: { accounts: 'account' },
});
afterEach(() => {
  localStorage.removeItem('odybo.screening.v1');
  localStorage.removeItem('odybo.topColumns');
  localStorage.removeItem('odybo.settings');
});
describe('personal screening', () => {
  it('keeps separate word and phrase targets in reading order', () => {
    expect(importScreening(snapshot)).toBe(6);
    expect(
      screenedMatches('Accounts of labeling, label of course.', screening()!, new Set()).map(
        (x) => x.surface,
      ),
    ).toEqual(['Accounts', 'Accounts of', 'labeling']);
  });
  it('respects exclusions and punctuation and keeps the old snapshot on error', () => {
    importScreening(snapshot);
    expect(() => importScreening('{}')).toThrow();
    expect(screenedMatches('Accounts. Of course.', screening()!, new Set(['account']))).toEqual([]);
    expect(screenedMatches('Accounts of', screening()!, new Set(['account']))[0]?.surface).toBe(
      'Accounts of',
    );
  });
  it('allows equal columns even on a narrow screen and a local opt out', () => {
    for (const on of [true, false]) {
      localStorage.setItem('odybo.topColumns', on ? 'on' : 'off');
      expect(columnsEnabled()).toBe(on);
      const panel = document.createElement('div');
      panel.className = 'notebook-container';
      panel.innerHTML =
        '<style data-odybo-top></style><div data-odybo-docked><div data-odybo-answer><div data-odybo-section="意思">test</div><div data-odybo-section="原句">example</div></div></div>';
      layoutDockedAnswer(panel.querySelector('[data-odybo-docked]')!);
      expect(panel.querySelectorAll('[role=region]').length).toBe(on ? 2 : 0);
    }
  });
});
const api = vi.hoisted(() => ({ get: vi.fn(), ask: vi.fn(), put: vi.fn() }));
vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ settings: { webdav: { serverUrl: 'https://example.invalid' } } }),
  },
}));
vi.mock('@/services/sync/providers/webdav/client', () => ({
  listDirectory: async () => [
    { name: 'screening-v1.json', path: '/data/screening-v1.json', size: 100, isDirectory: false },
  ],
  getFile: api.get,
  ensureDirectory: async () => {},
  putFile: vi.fn(),
}));
vi.mock('./history', async (original) => ({
  ...(await original<typeof import('./history')>()),
  listAll: async () => [],
  getRecord: async () => undefined,
  putRecord: api.put,
  addChapterRecord: async (rec: unknown) => {
    api.put('prefetch', rec);
    return true;
  },
}));
vi.mock('./lookupAI', async (original) => ({
  ...(await original<typeof import('./lookupAI')>()),
  batchLookup: api.ask,
}));
vi.mock('./marks', () => ({ remarkOpenDocs: vi.fn() }));
it('merges once without history and requests a fresh reading-order window per book', async () => {
  const { syncNow } = await import('./dataSync');
  const { rollingPrefetch } = await import('./prefetch');
  api.get.mockResolvedValue(snapshot);
  await syncNow();
  await syncNow();
  expect(api.get).toHaveBeenCalledTimes(1);
  expect(screening()?.count).toBe(6);
  expect(api.put).not.toHaveBeenCalled();
  localStorage.setItem('odybo.settings', JSON.stringify({ rollingFull: false }));
  const context = 'Start. Accounts of labeling. Another account of labeling.';
  api.ask.mockResolvedValue(
    ['Accounts of', 'Accounts', 'labeling', 'account of', 'account']
      .map((w, i) => i + 1 + '. ' + w + ' | /a/ | 示例 | ' + w + ' | 无')
      .join('\n'),
  );
  for (const book of ['A', 'B']) {
    await rollingPrefetch({
      book,
      context,
      at: 0,
      selection: 'Start',
      translator: {} as Parameters<typeof rollingPrefetch>[0]['translator'],
      promptVersion: 'test',
    });
  }
  expect(api.ask).toHaveBeenCalledTimes(2);
  expect(api.put).toHaveBeenCalledTimes(10);
  expect(api.put.mock.calls.slice(5).map((c) => [c[1].book, c[1].text])).toEqual(
    ['Accounts of', 'Accounts', 'labeling', 'account of', 'account'].map((w) => ['B', w]),
  );
});
it('takes the longest screened phrase per start while keeping a word at the same position', () => {
  const data = JSON.parse(snapshot);
  data.phrases['account of events'] = 'no';
  importScreening(JSON.stringify(data));
  expect(
    screenedMatches('Accounts of events', screening()!, new Set()).map((h) => h.surface),
  ).toEqual(['Accounts', 'Accounts of events']);
});
