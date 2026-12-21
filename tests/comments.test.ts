import { describe, expect, it } from 'vitest';
import {
  MAX_COMMENT_LENGTH,
  generateComment,
  isAsciiSafe,
  sanitizeComment,
  suggestCommentTone,
} from '../src/core/comments';

describe('sanitizeComment', () => {
  it('converts smart punctuation and strips non-ASCII characters', () => {
    const raw = 'Kelas “Bagus” — sangat jelas…\u{1F44D}';
    const clean = sanitizeComment(raw);
    expect(clean).toBe('Kelas "Bagus" - sangat jelas...');
    expect(isAsciiSafe(clean)).toBe(true);
  });

  it('caps output at 1000 characters', () => {
    const clean = sanitizeComment('a'.repeat(1200));
    expect(clean.length).toBe(MAX_COMMENT_LENGTH);
  });
});

describe('suggestCommentTone', () => {
  it('maps low average score to bad tone and high to fav', () => {
    expect(suggestCommentTone({ DO1: 1, DO2: 2, DO3: 1 })).toBe('bad');
    expect(suggestCommentTone({ DO1: 4, DO2: 4, DO3: 4 })).toBe('fav');
    expect(suggestCommentTone({ DO1: 3, DO2: 4, DO3: 3 })).toBe('default');
  });
});

describe('generateComment', () => {
  it('generates distinct ASCII-safe comments across a batch', () => {
    const used = new Set<string>();
    for (let i = 0; i < 12; i++) {
      const text = generateComment({
        lang: 'id',
        tone: 'default',
        courseName: `Mata Kuliah ${i}`,
        lecturerName: i % 2 === 0 ? `Dosen ${i}` : undefined,
        index: i,
        used,
      });
      expect(text.length).toBeGreaterThan(10);
      expect(text.length).toBeLessThanOrEqual(MAX_COMMENT_LENGTH);
      expect(isAsciiSafe(text)).toBe(true);
      expect(used.has(text)).toBe(false);
      used.add(text);
    }
  });

  it('uses critical respectful wording for bad tone and appreciative wording for fav', () => {
    const bad = generateComment({
      lang: 'id',
      tone: 'bad',
      courseName: 'Statistika Bisnis',
      lecturerName: 'Dosen B',
      index: 0,
    });
    const fav = generateComment({
      lang: 'id',
      tone: 'fav',
      courseName: 'Statistika Bisnis',
      lecturerName: 'Dosen A',
      index: 0,
    });
    expect(bad).toMatch(/tingkatkan|evaluasi|perbaikan/i);
    expect(fav).toMatch(/jelas|sangat baik|apresiasi|terima kasih/i);
  });

  it('rotates custom comment pool when supplied for default tone', () => {
    const customComments = ['Mantap untuk {mk}.', 'Sangat baik bersama {dosen}.'];
    const used = new Set<string>();
    const first = generateComment({
      lang: 'id',
      tone: 'default',
      courseName: 'Design Thinking',
      lecturerName: 'Dosen I',
      index: 0,
      customComments,
      used,
    });
    used.add(first);
    const second = generateComment({
      lang: 'id',
      tone: 'default',
      courseName: 'Keuangan',
      lecturerName: 'Dosen G',
      index: 1,
      customComments,
      used,
    });
    expect(first).toBe('Mantap untuk Design Thinking.');
    expect(second).toBe('Sangat baik bersama Dosen G.');
  });
});
