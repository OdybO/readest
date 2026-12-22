import { describeFailure, modelWithSuffix, readLookup, lookupWarning } from '../odybo/lookupAI';
import { parseVocabRows, validRow } from '../odybo/prefetch';
import { describe, it, expect, afterEach } from 'vitest';
import { renderAnswer } from '../odybo/render';
import { odyboTapWord } from '../odybo/tapLookup';
import { getSettings, saveSettings } from '../odybo/settings';

describe('odybo reading', () => {
  afterEach(() => {
    document.body.replaceChildren();
    localStorage.clear();
  });

  it('keeps all details and puts the translation immediately before the original', () => {
    const el = document.createElement('div');
    renderAnswer(
      el,
      '【这里的意思】河岸\n【为什么】在河边\n【构词】词根\n【整句翻译】她坐在岸边。',
      { word: 'bank', sentence: 'She sat on the bank.', done: true },
    );
    expect(el.textContent).toMatch(
      /意思河岸.*在河边.*词根.*整句翻译她坐在岸边。原句She sat on the bank/,
    );
  });

  it('allows taps next to docked results but guards popups and selections', () => {
    saveSettings({ ...getSettings(), tapLookup: true });
    document.body.innerHTML =
      '<p>Statistical inference.</p><div data-dict-content data-odybo-docked></div>';
    const p = document.querySelector('p')!;
    const range = document.createRange();
    range.setStart(p.firstChild!, 2);
    range.collapse(true);
    Object.defineProperty(document, 'caretRangeFromPoint', {
      value: () => range,
      configurable: true,
    });
    Object.defineProperty(Range.prototype, 'getClientRects', {
      value: () => [new DOMRect(0, 0, 40, 20)],
      configurable: true,
    });
    const click = () =>
      odyboTapWord({ target: p, clientX: 1, clientY: 1 } as unknown as MouseEvent);
    expect(click()?.word).toBe('Statistical');
    document.getSelection()?.selectAllChildren(p);
    expect(click()).toBeNull();
    document.getSelection()?.removeAllRanges();
    document.querySelector('div')!.removeAttribute('data-odybo-docked');
    expect(click()).toBeNull();
  });
});

describe('odybo AI', () => {
  it('surfaces model errors even inside a retry and never echoes the body', () => {
    const err = describeFailure({
      lastError: { statusCode: 400, responseBody: 'model_not_found Bearer private' },
    });
    expect(err).toContain('model_not_found');
    expect(err).toContain('400');
    expect(err).not.toContain('private');
  });
  it.each([401, 403, 429, 503])('labels HTTP %s', (statusCode) => {
    expect(describeFailure({ statusCode })).toContain(String(statusCode));
  });
  it('does not duplicate a suffix', () => {
    expect(modelWithSuffix('new(low)', 'low')).toBe('new(low)');
    expect(modelWithSuffix('new(low)', 'high')).toBe('new(high)');
    expect(modelWithSuffix('new(low)', '')).toBe('new');
  });
  it('keeps a partial answer out of history', () => {
    expect(lookupWarning('【这里的意思】岸')).toContain('原形');
    expect(lookupWarning('【翻译】河边')).toBe('');
  });
  it('rejects errors, an empty stream, a cut-off answer and reasoning only', async () => {
    async function* parts(type: string) {
      if (type === 'error') yield { type, error: new Error('oops') };
      if (type === 'reasoning-delta') yield { type };
      if (type === 'text-delta') yield { type, text: '【这里的意思】岸' };
      yield { type: 'finish', finishReason: type === 'text-delta' ? 'length' : 'stop' };
    }
    for (const type of ['error', 'empty', 'text-delta', 'reasoning-delta']) {
      await expect(readLookup(parts(type), new AbortController().signal)).rejects.toBeDefined();
    }
  });
});

it('checks prefetch indexes, word and fields before saving', () => {
  const row = 'bank | /bæŋk/ | 河岸 | bank | 无';
  const rows = parseVocabRows(
    '1. ' + row + '\n2. bank | phonetic |  | bank | 无\n3. ' + row + '\n3. ' + row,
  );
  expect(validRow(rows.get(1), 'bank')).toBe(true);
  expect(validRow(rows.get(1), 'river')).toBe(false);
  expect(validRow(rows.get(2), 'bank')).toBe(false);
  expect(rows.has(3)).toBe(false);
});
it('accepts complete streams and distinguishes timeouts from empty answers', async () => {
  async function* parts() {
    yield { type: 'text-delta', text: '【翻译】河边' };
    yield { type: 'finish', finishReason: 'stop' };
  }
  expect(await readLookup(parts(), new AbortController().signal)).toBe('【翻译】河边');
  const timeout = new DOMException('timeout', 'TimeoutError');
  expect(describeFailure(timeout)).toContain('超时');
  await expect(readLookup(parts(), AbortSignal.abort(timeout))).rejects.toThrow('timeout');
  expect(lookupWarning('【翻译】无')).not.toBe('');
});
