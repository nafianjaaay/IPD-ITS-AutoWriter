import { describe, expect, it } from 'vitest';
import {
  buildSanitizedDiagnostics,
  draftStorageKey,
  exportPresetJson,
  parsePresetJson,
} from '../src/core/storage';
import { DEFAULT_CONFIG, type AccountContext } from '../src/adapters/siakad/types';

const ctx: AccountContext = {
  nrp: '6032000001',
  name: 'Mahasiswa Contoh',
  role: 'Mahasiswa',
  faculty: 'SIMT',
  program: 'S-2 MANAJEMEN TEKNOLOGI',
  programCode: '91210',
  semesterTerm: '1',
  year: '2026',
  periodLabel: 'Gasal 2026',
};

describe('storage helpers', () => {
  it('scopes draft keys by NRP, program, and period', () => {
    expect(draftStorageKey(ctx)).toBe('ipd:draft:6032000001:91210:2026-1');
  });

  it('round-trips valid preset JSON and ignores unknown or invalid fields', () => {
    const raw = exportPresetJson({ ...DEFAULT_CONFIG, preset: 'balanced', mk10Value: 2, lang: 'en' });
    const parsed = parsePresetJson(raw);
    expect(parsed.preset).toBe('balanced');
    expect(parsed.mk10Value).toBe(2);
    expect(parsed.lang).toBe('en');

    const bad = parsePresetJson(JSON.stringify({ preset: 'hacker', mk10Value: 99, cookie: 'secret' }));
    expect(bad.preset).toBeUndefined();
    expect(bad.mk10Value).toBeUndefined();
    expect('cookie' in bad).toBe(false);
  });

  it('produces sanitized diagnostics without student identifiers or raw error PII', () => {
    const diag = buildSanitizedDiagnostics({
      extensionVersion: '1.0.0',
      programLevel: 'S-2',
      courseCount: 5,
      questionCounts: [10],
      lastError: 'Mismatch [19800101] "Budi Santoso" NRP 6032000001',
    });
    expect(diag).not.toContain('6032000001');
    expect(diag).not.toContain('19800101');
    expect(diag).not.toContain('Budi Santoso');
    expect(diag).toContain('S-2');
  });
});
