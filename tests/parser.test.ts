import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectAuthState,
  isFactualQuestion,
  matchLecturerName,
  parseAccountContext,
  parseCourseList,
  parseQuestionnaireForm,
  resolveLecturerRefs,
} from '../src/adapters/siakad/parser';

const fixture = (name: string) =>
  readFileSync(resolve(process.cwd(), 'tests/fixtures', name), 'utf8');

describe('detectAuthState', () => {
  it('detects SSO redirect and human verification pages', () => {
    expect(detectAuthState('<html>Sign in to your Microsoft account</html>')).toBe('sso_expired');
    expect(detectAuthState('<html><a href="https://login.its.ac.id/cas">Login</a></html>')).toBe('sso_expired');
    expect(detectAuthState('<html>Please verify you are a human visitor</html>')).toBe('verification_required');
    expect(detectAuthState(fixture('ipd-list.html'))).toBe('ok');
  });
});

describe('parseAccountContext and parseCourseList', () => {
  it('extracts account context, team teaching courses, and unique option values', () => {
    const html = fixture('ipd-list.html');
    const ctx = parseAccountContext(html);
    expect(ctx.nrp).toBe('6032000001');
    expect(ctx.semesterTerm).toBe('1');
    expect(ctx.year).toBe('2026');
    expect(ctx.program).toContain('S-2');

    const courses = parseCourseList(html);
    expect(courses).toHaveLength(2);
    expect(courses[0].optionValue).toBe('IT5101202591201');
    expect(courses[0].classCode).toBe('A');
    expect(courses[0].lecturers.map((l) => l.name)).toEqual([
      'Budi Santoso, S.Si., M.Si., Ph.D.',
      'Prof. Dr. Andi Pratama, S.Si., M.Si.',
    ]);
    expect(courses[1].courseDone).toBe(true);
    expect(courses[1].lecturers).toHaveLength(1);
  });
});

describe('parseQuestionnaireForm', () => {
  it('extracts clean option labels despite unclosed nested divs and scopes hidden act', () => {
    const form = parseQuestionnaireForm(fixture('ipd-form-mk.html'), 'course');
    expect(form.alreadyFilled).toBe(false);
    expect(form.hiddenFields.act).toBe('inputKuesioner');
    expect(form.radioNames).toEqual(['MK1', 'MK2']);
    expect(form.questions).toHaveLength(2);
    expect(form.questions[0].options[0].label).toBe('1. Tidak - No');
    expect(form.questions[0].options[3].label).toBe('4. Sudah dan sangat jelas');
    expect(form.questions[0].factual).toBe(false);
    expect(form.questions[1].factual).toBe(true);
    expect(form.commentMaxLength).toBe(1000);
    expect(form.hasPermanentCheck).toBe(true);
  });

  it('detects filled course form and extracts lecturer links', () => {
    const form = parseQuestionnaireForm(fixture('ipd-form-mk-filled.html'), 'course');
    expect(form.alreadyFilled).toBe(true);
    expect(form.lecturerLinks).toHaveLength(2);
    expect(form.lecturerLinks?.[0].href).toBe('ipd_kuesionerdosen.php?mk=IT5101&nip=19800101');
    expect(form.lecturerLinks?.[1].href).toBeNull();
  });

  it('parses lecturer form heading with NIP and recovers from SIAKAD mismatched label for="DO111" typo', () => {
    const brokenLabelHtml = fixture('ipd-form-dosen.html').replace('label for="DO11"', 'label for="DO111"');
    const form = parseQuestionnaireForm(brokenLabelHtml, 'lecturer');
    expect(form.heading).toContain('[19800101]');
    expect(form.questions[0].name).toBe('DO1');
    expect(form.questions[0].options[0].label).toBe('1. Kurang');
    expect(form.questions[0].options[3].label).toBe('4. Sangat Baik');
  });
});

describe('matchLecturerName and resolveLecturerRefs', () => {
  it('matches shortened untitled form names without colliding with academic titles', () => {
    const titled = [
      'Budi Santoso, S.Si., M.Si., Ph.D.',
      'Prof. Dr. Andi Pratama, S.Si., M.Sc.',
    ];
    expect(matchLecturerName('Budi S', titled)).toBe(titled[0]);
    expect(matchLecturerName('Andi Pratama', titled)).toBe(titled[1]);
    expect(() => matchLecturerName('Unknown', titled)).toThrow();
  });

  it('maps FilterBox rows to lecturers with NIP and done status', () => {
    const form = parseQuestionnaireForm(fixture('ipd-form-mk-filled.html'), 'course');
    const titled = [
      { name: 'Budi Santoso, S.Si., M.Si., Ph.D.', done: false },
      { name: 'Prof. Dr. Andi Pratama, S.Si., M.Si.', done: false },
    ];
    const resolved = resolveLecturerRefs(form.lecturerLinks ?? [], titled, 'https://akademik.its.ac.id/ipd_kuesionermk.php');
    expect(resolved[0].nip).toBe('19800101');
    expect(resolved[0].done).toBe(false);
    expect(resolved[1].done).toBe(true);
    expect(resolved[1].url).toBeNull();
  });
});

describe('isFactualQuestion', () => {
  it('flags count-based questions regardless of question number', () => {
    expect(isFactualQuestion('Berapa kali kuis diadakan?', ['1 kali', '2 kali', '3 kali', '4 kali'])).toBe(true);
    expect(isFactualQuestion('Apakah dosen menjelaskan RPS?', ['Tidak', 'Kurang', 'Cukup', 'Sangat jelas'])).toBe(false);
  });
});
