import { describe, it, expect } from 'vitest';
import { phraseSlots, relatedPhrase } from './relatedPhrase';
describe('旧查词短语', () => {
  it.each([
    ['get caught in', 'got caught in', 'caught'],
    ['get caught in', 'getting caught in', 'caught'],
    ['account of', 'accounts of', 'accounts'],
    ['assign a role to', 'assign a larger role to', 'assign'],
    ['identify … as', 'identifies depression as', 'identifies'],
    ['put sb. down', 'putting ourselves down', 'putting'],
  ])('%s → %s', (lemma, s, word) => {
    expect(
      relatedPhrase('【词组短语】\nbased on —— 基于\n' + lemma + ' —— 释义', s, s.indexOf(word))
        ?.text,
    ).toBe(s);
  });
  it('只取选中位置，排除无关解释', () => {
    const s = 'caught it based on advice and got caught in traffic';
    const a = '【词组短语】based on —— 基于\nget caught in —— 陷入\n【原形】get caught in';
    expect(relatedPhrase(a, s, 0)).toBeUndefined();
    const span = relatedPhrase(a, s, s.lastIndexOf('caught'));
    expect(span?.start).toBe(s.indexOf('got'));
    expect(span?.answer).not.toContain('基于');
  });
  it('不跨标点，不以插入词为锚点', () => {
    const a = '【原形】put … down【这里的意思】贬低';
    expect(relatedPhrase(a, 'put it, down', 0)).toBeUndefined();
    expect(relatedPhrase(a, 'put ourselves down', 4)).toBeUndefined();
    expect(relatedPhrase(a, 'put ourselves down', 0)?.text).toBe('put ourselves down');
  });
  it('兼容预读短语格式：空格释义、中文括号释义、弯直撇号', () => {
    const s1 = 'we can learn to handle it much better—to “unhook” from it, rise above it';
    expect(relatedPhrase('【词组短语】rise above 超越，克服', s1, s1.indexOf('rise'))?.text).toBe(
      'rise above',
    );
    const s2 = 'skills to rapidly take the impact out of painful thoughts';
    expect(
      relatedPhrase('【词组短语】take the impact out of 消除……的冲击', s2, s2.indexOf('impact'))
        ?.text,
    ).toBe('take the impact out of');
    const s3 = 'You’ll learn how to drain away their power';
    expect(
      relatedPhrase('【词组短语】drain away their power 削弱它们的力量', s3, s3.indexOf('power'))
        ?.text,
    ).toBe('drain away their power');
    const s4 = 'It is an ancient Greek idea.';
    const r4 = relatedPhrase('【词组短语】ancient Greek（古希腊的）', s4, s4.indexOf('ancient'));
    expect(r4?.text).toBe('ancient Greek');
    expect(r4?.answer).toContain('【这里的意思】古希腊的');
    const s5 = 'There’s no escaping this fact.';
    expect(
      relatedPhrase("【词组短语】There's no escaping 无法逃避", s5, s5.indexOf('escaping'))?.text,
    ).toBe('There’s no escaping');
  });
  it('剥离尾部占位符并支持常见不规则动词变体', () => {
    const s1 = 'we get dragged back into the past and lose touch with the present.';
    expect(
      relatedPhrase('【词组短语】lose touch with sb./sth. —— 与……失去联系', s1, s1.indexOf('touch'))
        ?.text,
    ).toBe('lose touch with');
    const s2 = 'We lost touch with the old team years ago.';
    expect(
      relatedPhrase('【词组短语】lose touch with … —— 与……失去联系', s2, s2.indexOf('lost'))?.text,
    ).toBe('lost touch with');
    const s3 = 'This gave rise to a deep sense of vitality.';
    expect(relatedPhrase('【词组短语】give rise to sth. 引起', s3, s3.indexOf('rise'))?.text).toBe(
      'gave rise to',
    );
    const s4 = 'It took it out of the box.';
    expect(
      relatedPhrase('【词组短语】take ... out of ... 取出', s4, s4.indexOf('took'))?.text,
    ).toBe('took it out of');
  });
});

it.each([
  ['identify … as', 'identifies depression as', 'depression'],
  ['put sb. down', 'putting ourselves down', 'ourselves'],
  ['putting ourselves down', 'putting ourselves down', 'ourselves'],
  ['classify sth. as', 'classifies   fatigue as', 'fatigue'],
  ['assign a role to', 'assign a larger role to', 'larger'],
  ['get caught in', 'get caught in', ''],
  ['account of', 'accounts of', ''],
])('固定与可替换部分分色 %s', (lemma, text, slot) => {
  expect(
    phraseSlots('【原形】' + lemma, text)
      .map((x) => text.slice(x.start, x.end))
      .join(''),
  ).toBe(slot);
});
