import type { FormQuestion, LecturerTone, Preset } from '../adapters/siakad/types';

export function seededRng(seed: number): () => number {
  let state = Math.abs(Math.trunc(seed)) % 2147483647;
  if (state === 0) state = 1;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

export function pickScore(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return max;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function nearestAllowed(target: number, allowed: number[]): number {
  let best = allowed[allowed.length - 1];
  let bestDiff = Math.abs(best - target);
  for (const val of allowed) {
    const diff = Math.abs(val - target);
    if (diff < bestDiff) {
      best = val;
      bestDiff = diff;
    }
  }
  return best;
}

export interface ScoreOptions {
  preset: Preset;
  tone: LecturerTone;
  mk10Value: number;
  seed: number;
  overrides?: Record<string, number>;
}

export function resolveScores(questions: FormQuestion[], opts: ScoreOptions): Record<string, number> {
  const rng = seededRng(opts.seed);
  const result: Record<string, number> = {};

  for (const q of questions) {
    const allowed = [...new Set(q.options.map((o) => Number(o.value)).filter((n) => Number.isFinite(n)))].sort(
      (a, b) => a - b,
    );
    const values = allowed.length ? allowed : [1, 2, 3, 4];
    const min = values[0];
    const max = values[values.length - 1];

    const manual = opts.overrides?.[q.name];
    if (manual !== undefined && Number.isFinite(manual)) {
      result[q.name] = nearestAllowed(manual, values);
      continue;
    }

    if (q.factual) {
      result[q.name] = nearestAllowed(pickScore(opts.mk10Value, min, max), values);
      continue;
    }

    if (opts.tone === 'fav') {
      result[q.name] = max;
    } else if (opts.tone === 'bad') {
      const idx = rng() > 0.45 ? 0 : Math.min(1, values.length - 1);
      result[q.name] = values[idx];
    } else if (opts.preset === 'excellent') {
      result[q.name] = max;
    } else if (opts.preset === 'realistic') {
      const idx = rng() > 0.36 ? values.length - 1 : Math.max(0, values.length - 2);
      result[q.name] = values[idx];
    } else {
      const r = rng();
      const offset = r > 0.72 ? 1 : r > 0.25 ? 2 : 3;
      result[q.name] = values[Math.max(0, values.length - offset)];
    }
  }

  return result;
}
