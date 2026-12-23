import { it, expect, vi, afterEach } from 'vitest';
import { cardInput, parseCards, fetchCards, saveBatch } from './batchCards';
import { batchLookup } from './lookupAI';
import { addChapterRecord, getRecord } from './history';
vi.mock('./lookupAI', async (original) => ({
  ...(await original<typeof import('./lookupAI')>()),
  batchLookup: vi.fn(),
}));
vi.mock('./history', async (original) => ({
  ...(await original<typeof import('./history')>()),
  getRecord: vi.fn(),
  addChapterRecord: vi.fn(),
}));
const config = {} as Parameters<typeof fetchCards>[0];
const item = (text: string, sentence: string) => ({
  text,
  sentence,
  para: sentence,
  prev: '',
  next: '',
  nth: 1,
});
const row = (id: number, word: string, type = 'other') => [
  id,
  word,
  'test',
  'test',
  '动词',
  '解释',
  '上下文线索',
  '无',
  '无',
  '无',
  word,
  type,
  '无',
];
const encode = (cards: unknown[], translations = ['译文甲', '译文乙']) =>
  JSON.stringify({ cards, translations });
const a = item('play', 'They play.');
const b = item('play', 'A play.');
afterEach(() => vi.resetAllMocks());
it('uses positional sentence translations even for repeated targets and reordered results', () => {
  const items = [a, b, item('A', 'A play.')];
  expect(cardInput('demo', items).sentences.length).toBe(2);
  const result = parseCards(encode([row(3, 'A'), row(2, 'play'), row(1, 'play')]), items);
  expect(result.get(1)?.answer).toContain('【整句翻译】译文甲');
  expect(result.get(3)?.answer).toContain('【整句翻译】译文乙');
  expect(result.get(2)?.answer).toContain('【为什么】上下文线索');
});
it('rejects duplicate identifiers, wrong terms and incomplete rows', () => {
  const bad = row(2, 'play');
  bad[10] = '无';
  expect(parseCards(encode([row(1, 'play'), row(1, 'play'), bad]), [a, b]).size).toBe(0);
  expect(parseCards(encode([row(1, 'other'), row(2, 'play').slice(0, 6)]), [a, b]).size).toBe(0);
  expect(() => parseCards(encode([], ['句']), [a, b])).toThrow();
  expect(() => parseCards('not json', [a])).toThrow();
});
it('does not turn a multiword expression into a single word', () => {
  const bad = row(1, 'agree with');
  bad[10] = 'agree';
  expect(
    parseCards(encode([bad], ['译文']), [item('agree with', 'I agree with you.')]).get(1)?.answer,
  ).toContain('【原形】agree with');
});
it('reuses confirmed names but never the earlier sentence translation', async () => {
  const names = new Map<string, string>();
  vi.mocked(batchLookup).mockResolvedValueOnce(encode([row(1, 'Alex', 'person')], ['首句译文']));
  const answers = await fetchCards(
    config,
    'same',
    [item('Alex', 'Alex spoke.'), item('Alex', 'Meet Alex.')],
    names,
  );
  expect(answers.get(1)?.reused).toBe(true);
  expect(answers.get(1)?.answer).not.toContain('首句译文');
  await fetchCards(config, 'same', [item('Alex', 'Alex laughed.')], names);
  expect(batchLookup).toHaveBeenCalledTimes(1);
});
it('queries the other context for an ordinary capitalized term', async () => {
  vi.mocked(batchLookup)
    .mockResolvedValueOnce(encode([row(1, 'Play')], ['首句']))
    .mockResolvedValueOnce(encode([row(1, 'Play')], ['另句']));
  const ans = await fetchCards(
    config,
    'demo',
    [item('Play', 'Play it.'), item('Play', 'Play outside.')],
    new Map(),
  );
  expect(ans.get(1)?.answer).toContain('另句');
  expect(batchLookup).toHaveBeenCalledTimes(2);
});
it('never sends already saved terms, and does not count a lost insert race', async () => {
  vi.mocked(getRecord).mockResolvedValueOnce({ key: 'existing' });
  await saveBatch(config, 'demo', [a], new Map());
  expect(batchLookup).not.toHaveBeenCalled();
  vi.mocked(batchLookup).mockResolvedValueOnce(encode([row(1, 'play')], ['译文']));
  vi.mocked(addChapterRecord).mockResolvedValueOnce(false);
  expect((await saveBatch(config, 'demo', [b], new Map())).added).toBe(0);
});

it('keeps distant sentence contexts separate', () => {
  const data = cardInput('test', [
    { ...a, prev: 'First section' },
    { ...b, prev: 'Last section' },
  ]);
  expect(data.sentences.map((s) => s.before)).toEqual(['First section', 'Last section']);
});

it.each([
  ['n.', '名词'],
  ['V', '动词'],
  ['adj.', '形容词'],
  ['adv.', '副词'],
  ['vt.', '及物动词'],
  ['noun phrase', '名词短语'],
])('normalizes %s without changing the rest of the card', (pos, expected) => {
  const card = row(1, 'play');
  card[7] = 'play a role 发挥作用';
  card[4] = expected;
  const parse = () => parseCards(encode([card], ['整句译文']), [a]).get(1)?.answer;
  const original = parse();
  expect(original).toContain('play a role 发挥作用');
  card[4] = pos;
  expect(parse()).toBe(original);
});
it('still rejects unknown tags, missing reasons and invalid phrase fields', () => {
  for (const [index, value] of [
    [4, 'xyz.'],
    [4, null],
    [6, '无'],
    [7, ''],
  ] as const) {
    const card: unknown[] = row(1, 'play');
    card[4] = 'n.';
    card[index] = value;
    expect(parseCards(encode([card], ['译文']), [a]).size).toBe(0);
  }
});
