import { describe, expect, it } from 'vitest';
import { containsBinaryData, findEmoji } from '../../scripts/conventions/emoji';

describe('findEmoji', () => {
  it.each([
    ['a pictograph', 'Ship it \u{1F680}'],
    ['a check mark emoji', 'Done \u{2705}'],
    ['a text symbol forced to emoji presentation', 'Careful \u{26A0}\u{FE0F}'],
    ['a keycap', 'Step 1\u{FE0F}\u{20E3}'],
    ['a flag', 'Cabo Verde \u{1F1E8}\u{1F1FB}'],
  ])('flags %s', (_, text) => {
    expect(findEmoji('README.md', `Title\n${text}\n`)).toEqual([
      { location: 'README.md:2', message: 'emoji not allowed' },
    ]);
  });

  it.each([
    ['plain text', 'Payments for Cabo Verde'],
    ['digits and hash signs', '# 1. Install 2 packages'],
    ['legal symbols', 'Copyright \u{00A9} 2026, Product\u{2122}, Brand\u{00AE}'],
    ['arrows and check marks without emoji presentation', 'pending \u{2192} completed \u{2713}'],
    ['accented Portuguese', 'Transa\u{00E7}\u{00E3}o conclu\u{00ED}da'],
  ])('accepts %s', (_, text) => {
    expect(findEmoji('README.md', text)).toEqual([]);
  });
});

describe('containsBinaryData', () => {
  it('detects null bytes and accepts text', () => {
    expect(containsBinaryData(Buffer.from([0x89, 0x50, 0x00, 0x47]))).toBe(true);
    expect(containsBinaryData(Buffer.from('plain text'))).toBe(false);
  });
});
