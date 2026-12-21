import {
  lecturerKey,
  speedRangeMs,
  type Course,
  type CourseDraft,
  type LecturerRef,
  type LecturerTone,
  type ParsedForm,
  type QueueItem,
  type RunnerPhase,
  type TargetMode,
  type UserConfig,
} from '../adapters/siakad/types';
import { generateComment, sanitizeComment } from './comments';
import { resolveScores } from './scores';

export interface RunnerAdapter {
  openCourse(course: Course): Promise<ParsedForm>;
  submitCourse(form: ParsedForm, scores: Record<string, number>, comment: string): Promise<void>;
  listLecturers(course: Course, filledForm: ParsedForm): Promise<LecturerRef[]>;
  openLecturer(url: string): Promise<ParsedForm>;
  submitLecturer(url: string, form: ParsedForm, scores: Record<string, number>, comment: string): Promise<void>;
}

export function resolveLecturerTone(
  draft: CourseDraft,
  courseOption: string,
  lecturer: LecturerRef,
  rememberLecturers = true,
): LecturerTone {
  const key = lecturerKey(courseOption, lecturer.name);
  if (draft.tones[key]) return draft.tones[key];
  if (rememberLecturers) {
    if (lecturer.nip && draft.lecturerMemory[lecturer.nip]) return draft.lecturerMemory[lecturer.nip];
    if (draft.lecturerMemory[lecturer.name]) return draft.lecturerMemory[lecturer.name];
  }
  return 'default';
}

export function buildQueue(
  courses: Course[],
  draft: CourseDraft,
  canary: boolean,
  rememberLecturers = true,
  targetMode: TargetMode = 'all',
): QueueItem[] {
  const targetCourses = canary ? courses.slice(0, 1) : courses;
  const items: QueueItem[] = [];

  for (const c of targetCourses) {
    if (draft.tones[c.optionValue] === 'skip') continue;

    const courseDone = c.courseDone || !!draft.completed[c.optionValue];
    if (targetMode !== 'lecturer' && !courseDone) {
      items.push({
        key: c.optionValue,
        kind: 'course',
        courseOption: c.optionValue,
        courseCode: c.code,
        courseName: c.name,
        label: c.name,
      });
    }

    if (targetMode === 'course') continue;
    if (targetMode === 'lecturer' && !courseDone) continue;

    for (const lec of c.lecturers) {
      const key = lecturerKey(c.optionValue, lec.name);
      const tone = resolveLecturerTone(draft, c.optionValue, lec, rememberLecturers);
      if (tone === 'skip' || lec.done || draft.completed[key]) continue;
      items.push({
        key,
        kind: 'lecturer',
        courseOption: c.optionValue,
        courseCode: c.code,
        courseName: c.name,
        lecturerName: lec.name,
        lecturerNip: lec.nip,
        lecturerUrl: lec.url ?? undefined,
        label: `${c.code} · ${lec.name}`,
      });
    }
  }
  return items;
}

function isAuthError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AuthError';
}

function isTransientError(err: unknown): boolean {
  return err instanceof Error && err.name === 'TransientError';
}

function hasCourseCode(heading: string, expectedCode: string): boolean {
  return heading.split(/\s+/).includes(expectedCode);
}

async function withRetry<T>(
  fn: () => Promise<T>,
  sleep: (ms: number) => Promise<void>,
  maxRetries = 2,
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientError(err) || attempt === maxRetries) throw err;
      await sleep(attempt === 0 ? 500 : 1500);
    }
  }
  throw lastErr;
}

function validateFormReady(form: ParsedForm, label: string): void {
  if (!form.radioNames.length || !form.questions.length) {
    throw new Error(`Struktur pertanyaan ${label} tidak dikenali.`);
  }
  if (!form.hasPermanentCheck) {
    throw new Error(`Checkbox persetujuan permanen tidak ditemukan pada ${label}.`);
  }
}

function verifyHeading(
  form: ParsedForm,
  expectedCode: string,
  expectedName?: string,
  expectedNip?: string,
): void {
  if (form.kind === 'course') {
    if (!hasCourseCode(form.heading, expectedCode)) {
      throw new Error(`Form tidak sesuai kode mata kuliah ${expectedCode}.`);
    }
    return;
  }
  // Lecturer pages print the short code (e.g. IT5101) instead of IT255101, so check name + [NIP].
  const matchesCourse =
    hasCourseCode(form.heading, expectedCode) ||
    (!!expectedName && form.heading.toLowerCase().includes(expectedName.toLowerCase()));
  if (!matchesCourse) {
    throw new Error(`Form dosen tidak sesuai mata kuliah ${expectedCode}.`);
  }
  if (expectedNip && !form.heading.includes(`[${expectedNip}]`)) {
    throw new Error('Form dosen tidak sesuai dengan NIP yang dipilih.');
  }
}

function pickValidComment(opts: {
  raw?: string;
  maxLength: number;
  lang: UserConfig['lang'];
  tone: Exclude<LecturerTone, 'skip'>;
  courseName: string;
  lecturerName?: string;
  index: number;
  customComments: string[];
  used: Set<string>;
}): string {
  const cleaned = opts.raw ? sanitizeComment(opts.raw, opts.maxLength) : '';
  if (cleaned) return cleaned;
  return sanitizeComment(
    generateComment({
      lang: opts.lang,
      tone: opts.tone,
      courseName: opts.courseName,
      lecturerName: opts.lecturerName,
      index: opts.index,
      customComments: opts.customComments,
      used: opts.used,
    }),
    opts.maxLength,
  );
}

export interface RunOptions {
  courses: Course[];
  queue: QueueItem[];
  config: UserConfig;
  draft: CourseDraft;
  adapter: RunnerAdapter;
  sleep?: (ms: number) => Promise<void>;
  shouldPause: () => boolean;
  onProgress: (index: number, total: number, item: QueueItem) => void;
  onCompleteItem: (item: QueueItem) => Promise<void> | void;
}

export interface RunResult {
  phase: RunnerPhase;
  completedCount: number;
  error?: string;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function runQueue(opts: RunOptions): Promise<RunResult> {
  const sleep = opts.sleep ?? defaultSleep;
  const [minDelay, maxDelay] = speedRangeMs(opts.config.speed);
  const usedComments = new Set<string>(
    Object.values(opts.draft.comments)
      .map((s) => sanitizeComment(s))
      .filter(Boolean),
  );
  let completedCount = 0;

  for (let i = 0; i < opts.queue.length; i++) {
    if (opts.shouldPause()) return { phase: 'paused', completedCount };

    const item = opts.queue[i];
    const course = opts.courses.find((c) => c.optionValue === item.courseOption);
    if (!course) {
      return { phase: 'halted_error', completedCount, error: `Mata kuliah ${item.courseCode} tidak ditemukan.` };
    }

    opts.onProgress(i + 1, opts.queue.length, item);
    let submittedNow = false;

    try {
      if (item.kind === 'course') {
        const form = await withRetry(() => opts.adapter.openCourse(course), sleep);
        verifyHeading(form, course.code);

        if (!form.alreadyFilled) {
          const scores = resolveScores(form.questions, {
            preset: opts.config.preset,
            tone: 'default',
            mk10Value: opts.config.mk10Value,
            seed: opts.config.seed + i * 31,
            overrides: opts.draft.overrides[item.key],
          });
          const comment = pickValidComment({
            raw: opts.draft.comments[item.key],
            maxLength: form.commentMaxLength,
            lang: opts.config.lang,
            tone: 'default',
            courseName: course.name,
            index: i,
            customComments: opts.config.customComments,
            used: usedComments,
          });
          if (!comment) throw new Error(`Komentar kosong untuk ${course.code}.`);
          usedComments.add(comment);

          validateFormReady(form, course.code);
          await opts.adapter.submitCourse(form, scores, comment);
          submittedNow = true;
          const verify = await withRetry(() => opts.adapter.openCourse(course), sleep);
          if (!verify.alreadyFilled) {
            throw new Error(`${course.code} sudah dikirim, tetapi belum tercatat terisi.`);
          }
        }
      } else {
        const coursePage = await withRetry(() => opts.adapter.openCourse(course), sleep);
        verifyHeading(coursePage, course.code);
        if (!coursePage.alreadyFilled) {
          throw new Error(`Kuesioner mata kuliah ${course.code} harus terisi sebelum dosen.`);
        }

        const refs = await opts.adapter.listLecturers(course, coursePage);
        const match = refs.find((r) => r.name === item.lecturerName);
        if (!match) throw new Error(`Dosen pada ${course.code} tidak cocok dengan tabel riwayat.`);

        const tone = resolveLecturerTone(opts.draft, course.optionValue, match, opts.config.rememberLecturers);
        if (tone === 'skip') continue;

        if (!match.done && match.url) {
          const form = await withRetry(() => opts.adapter.openLecturer(match.url!), sleep);
          verifyHeading(form, course.code, course.name, match.nip);

          if (!form.alreadyFilled) {
            const scores = resolveScores(form.questions, {
              preset: opts.config.preset,
              tone,
              mk10Value: opts.config.mk10Value,
              seed: opts.config.seed + i * 53,
              overrides: opts.draft.overrides[item.key],
            });
            const comment = pickValidComment({
              raw: opts.draft.comments[item.key],
              maxLength: form.commentMaxLength,
              lang: opts.config.lang,
              tone,
              courseName: course.name,
              lecturerName: match.name,
              index: i,
              customComments: opts.config.customComments,
              used: usedComments,
            });
            if (!comment) throw new Error(`Komentar kosong untuk form dosen ${course.code}.`);
            usedComments.add(comment);

            validateFormReady(form, `form dosen ${course.code}`);
            await opts.adapter.submitLecturer(match.url, form, scores, comment);
            submittedNow = true;
            const verify = await withRetry(() => opts.adapter.openLecturer(match.url!), sleep);
            if (!verify.alreadyFilled) {
              throw new Error(`Form dosen ${course.code} sudah dikirim, tetapi belum tercatat terisi.`);
            }
          }
        }
      }

      await opts.onCompleteItem(item);
      if (submittedNow) completedCount += 1;

      if (submittedNow && i < opts.queue.length - 1 && !opts.shouldPause()) {
        const delay = minDelay + Math.random() * (maxDelay - minDelay);
        await sleep(delay);
      }
    } catch (err) {
      if (isAuthError(err)) {
        return { phase: 'halted_auth', completedCount, error: err instanceof Error ? err.message : 'Sesi berakhir.' };
      }
      return {
        phase: 'halted_error',
        completedCount,
        error: err instanceof Error ? err.message : 'Terjadi kesalahan saat mengisi form.',
      };
    }
  }

  return { phase: 'completed', completedCount };
}

export interface SyncOptions {
  courses: Course[];
  adapter: RunnerAdapter;
  sleep?: (ms: number) => Promise<void>;
  shouldPause: () => boolean;
  onProgress: (index: number, total: number, label: string) => void;
}

export interface SyncResult {
  phase: RunnerPhase;
  courses: Course[];
  completedKeys: string[];
  error?: string;
}

export async function syncLiveStatuses(opts: SyncOptions): Promise<SyncResult> {
  const sleep = opts.sleep ?? defaultSleep;
  const updated: Course[] = opts.courses.map((c) => ({
    ...c,
    lecturers: c.lecturers.map((l) => ({ ...l })),
  }));
  const completedKeys: string[] = [];

  for (let i = 0; i < updated.length; i++) {
    if (opts.shouldPause()) return { phase: 'paused', courses: updated, completedKeys };
    const course = updated[i];
    opts.onProgress(i + 1, updated.length, `Cek ${course.code}`);

    try {
      const form = await withRetry(() => opts.adapter.openCourse(course), sleep);
      verifyHeading(form, course.code);
      course.courseDone = form.alreadyFilled;
      if (!form.alreadyFilled) continue;

      completedKeys.push(course.optionValue);
      const refs = await opts.adapter.listLecturers(course, form);
      for (const ref of refs) {
        if (opts.shouldPause()) return { phase: 'paused', courses: updated, completedKeys };
        const lec = course.lecturers.find((l) => l.name === ref.name);
        if (!lec) continue;
        lec.nip = ref.nip;
        lec.url = ref.url;
        if (ref.done || !ref.url) {
          lec.done = true;
          completedKeys.push(lecturerKey(course.optionValue, lec.name));
          continue;
        }
        const lecForm = await withRetry(() => opts.adapter.openLecturer(ref.url!), sleep);
        verifyHeading(lecForm, course.code, course.name, ref.nip);
        lec.done = lecForm.alreadyFilled;
        if (lecForm.alreadyFilled) {
          completedKeys.push(lecturerKey(course.optionValue, lec.name));
        }
      }
    } catch (err) {
      if (isAuthError(err)) {
        return {
          phase: 'halted_auth',
          courses: updated,
          completedKeys,
          error: err instanceof Error ? err.message : 'Sesi berakhir.',
        };
      }
      return {
        phase: 'halted_error',
        courses: updated,
        completedKeys,
        error: err instanceof Error ? err.message : 'Gagal memeriksa status.',
      };
    }
  }

  return { phase: 'completed', courses: updated, completedKeys };
}
