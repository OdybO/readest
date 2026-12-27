import { describe, expect, it } from 'vitest';

import { findVocab } from './prefetch';
import { occurrences } from './prompt';
import { pickSentence } from './render';

describe('2026-12-27 断句与撇号修复', () => {
  it('pickSentence 不把逗号加右引号当句末切断', () => {
    const para =
      'It’s as if we have a “reason-giving machine” inside our head, and it starts cranking out reasons: “That won’t work for me,” “I’m not in the mood,” “I can’t be bothered,” and so on. Next sentence starts here.';
    const sMood = pickSentence(para, 'mood', para.indexOf('mood'));
    const sBothered = pickSentence(para, 'bothered', para.indexOf('bothered'));
    expect(sMood).toContain('That won’t work for me');
    expect(sMood).toContain('I’m not in the mood');
    expect(sMood).toContain('I can’t be bothered');
    expect(sMood).not.toContain('Next sentence');
    expect(sBothered).toBe(sMood);
  });

  it('pickSentence 保留句末标点加右引号和脚注的正常断句', () => {
    const para = 'He said, “Done.”1 Next sentence follows immediately.';
    expect(pickSentence(para, 'Done', para.indexOf('Done'))).toBe('He said, “Done.”1');
    expect(pickSentence(para, 'follows', para.indexOf('follows'))).toBe(
      'Next sentence follows immediately.',
    );
  });

  it('findVocab 与 occurrences 匹配弯直撇号等价', () => {
    const sent = 'Sometimes they say “I can’t be bothered,” and walk away.';
    const hits = findVocab(sent, [
      {
        lemma: "can't be bothered",
        forms: ["can't be bothered"],
        books: ['Test Book'],
        count: 1,
        first: Date.now(),
        last: Date.now(),
        meaning: '懒得',
        lookups: [],
      },
    ]);
    expect(hits).toEqual([{ lemma: "can't be bothered", surface: 'can’t be bothered' }]);
    expect(occurrences(sent, "can't be bothered")).toHaveLength(1);
  });
});
