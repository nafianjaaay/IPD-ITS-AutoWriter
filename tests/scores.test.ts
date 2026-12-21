import { describe, expect, it } from 'vitest';
import { pickScore, resolveScores, seededRng } from '../src/core/scores';
import type { FormQuestion } from '../src/adapters/siakad/types';

const makeQuestions = (count = 10, withFactual = true): FormQuestion[] =>
  Array.from({ length: count }, (_, idx) => {
    const num = idx + 1;
    const factual = withFactual && num === 10;
    return {
      name: `MK${num}`,
      text: factual ? 'Berapa kali dosen memberikan tes?' : `Pertanyaan ${num}`,
      factual,
      options: factual
        ? [
            { value: '1', label: '1 (satu) kali' },
            { value: '2', label: '2 (dua) kali' },
            { value: '3', label: '3 (tiga) kali' },
            { value: '4', label: 'Lebih dari 3 (tiga) kali' },
          ]
        : [
            { value: '1', label: 'Kurang' },
            { value: '2', label: 'Cukup' },
            { value: '3', label: 'Baik' },
            { value: '4', label: 'Sangat baik' },
          ],
    };
  });

describe('seededRng', () => {
  it('returns identical sequences for the same seed', () => {
    const a = seededRng(4129);
    const b = seededRng(4129);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});

describe('resolveScores', () => {
  const qs = makeQuestions();

  it('gives 4 for excellent preset and preserves factual default', () => {
    const scores = resolveScores(qs, { preset: 'excellent', tone: 'default', mk10Value: 2, seed: 10 });
    expect(scores.MK1).toBe(4);
    expect(scores.MK9).toBe(4);
    expect(scores.MK10).toBe(2);
  });

  it('keeps realistic preset within 3..4 and deterministic by seed', () => {
    const first = resolveScores(qs, { preset: 'realistic', tone: 'default', mk10Value: 3, seed: 4129 });
    const second = resolveScores(qs, { preset: 'realistic', tone: 'default', mk10Value: 3, seed: 4129 });
    expect(first).toEqual(second);
    for (let i = 1; i <= 9; i++) {
      expect([3, 4]).toContain(first[`MK${i}`]);
    }
    expect(first.MK10).toBe(3);
  });

  it('gives all 4 for fav lecturer tone regardless of global preset', () => {
    const scores = resolveScores(makeQuestions(10, false), {
      preset: 'balanced',
      tone: 'fav',
      mk10Value: 1,
      seed: 7,
    });
    expect(Object.values(scores).every((v) => v === 4)).toBe(true);
  });

  it('gives 1..2 for bad lecturer tone regardless of global preset', () => {
    const scores = resolveScores(makeQuestions(10, false), {
      preset: 'excellent',
      tone: 'bad',
      mk10Value: 1,
      seed: 99,
    });
    expect(Object.values(scores).every((v) => v === 1 || v === 2)).toBe(true);
  });

  it('applies per-question overrides above preset and factual defaults', () => {
    const scores = resolveScores(qs, {
      preset: 'excellent',
      tone: 'default',
      mk10Value: 3,
      seed: 12,
      overrides: { MK4: 2, MK10: 4 },
    });
    expect(scores.MK4).toBe(2);
    expect(scores.MK10).toBe(4);
  });

  it('clamps out-of-range values to valid option bounds', () => {
    expect(pickScore(99, 1, 4)).toBe(4);
    expect(pickScore(0, 1, 4)).toBe(1);
  });
});
