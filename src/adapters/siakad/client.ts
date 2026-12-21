import type { RunnerAdapter } from '../../core/runner';
import {
  decodeWindows1252,
  detectAuthState,
  parseAccountContext,
  parseCourseList,
  parseQuestionnaireForm,
  resolveLecturerRefs,
} from './parser';
import type { AccountContext, Course, LecturerRef, ParsedForm } from './types';

export const SIAKAD_HOST = 'akademik.its.ac.id';
export const SIAKAD_MK_URL = `https://${SIAKAD_HOST}/ipd_kuesionermk.php`;

function typedError(name: 'AuthError' | 'TransientError', message: string): Error {
  const err = new Error(message);
  err.name = name;
  return err;
}

async function fetchHtml(url: string, init?: RequestInit): Promise<string> {
  let res: Response;
  try {
    // Same-origin PRG redirects occur on SIMPAN and on ipd_kuesionerdosen.php?nip=...
    res = await fetch(url, { credentials: 'same-origin', redirect: 'follow', ...init });
  } catch {
    // Cross-origin SSO redirects surface as CORS TypeError under redirect: 'follow'.
    try {
      const probe = await fetch(SIAKAD_MK_URL, { credentials: 'same-origin', redirect: 'manual' });
      if (probe.type === 'opaqueredirect' || (probe.status >= 300 && probe.status < 400)) {
        throw typedError('AuthError', 'Sesi SIAKAD berakhir. Silakan login ulang di tab SIAKAD.');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AuthError') throw err;
    }
    throw typedError('TransientError', 'Koneksi ke SIAKAD terputus sementara.');
  }

  if (res.url) {
    try {
      if (new URL(res.url).hostname !== SIAKAD_HOST) {
        throw typedError('AuthError', 'Sesi SIAKAD dialihkan ke halaman login.');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AuthError') throw err;
    }
  }

  const html = decodeWindows1252(await res.arrayBuffer());
  const auth = detectAuthState(html);
  if (auth === 'sso_expired') throw typedError('AuthError', 'Sesi SSO berakhir.');
  if (auth === 'verification_required') {
    throw typedError('AuthError', 'Halaman meminta verifikasi manual di tab SIAKAD.');
  }
  if (res.status === 401 || res.status === 403) {
    throw typedError('AuthError', `Akses ditolak sementara (HTTP ${res.status}). Cek tab SIAKAD.`);
  }
  if (res.status >= 500) {
    throw typedError('TransientError', `SIAKAD merespons HTTP ${res.status}.`);
  }
  if (!res.ok) {
    throw new Error(`Permintaan gagal dengan status HTTP ${res.status}.`);
  }
  return html;
}

export interface LiveScan {
  context: AccountContext;
  courses: Course[];
}

export async function scanCurrentPage(html: string): Promise<LiveScan> {
  const auth = detectAuthState(html);
  if (auth === 'sso_expired') throw typedError('AuthError', 'Sesi SSO berakhir.');
  if (auth === 'verification_required') {
    throw typedError('AuthError', 'Halaman meminta verifikasi manual di tab SIAKAD.');
  }
  if (auth === 'wrong_page') {
    throw typedError('AuthError', 'Buka halaman Kuesioner Evaluasi Matakuliah (IPM) terlebih dahulu.');
  }
  return {
    context: parseAccountContext(html),
    courses: parseCourseList(html),
  };
}

function buildSelectBody(ctx: AccountContext, optionValue: string): URLSearchParams {
  const params = new URLSearchParams();
  params.set('semesterTerm', ctx.semesterTerm);
  params.set('thnAjaran', ctx.year);
  params.set('act', 'mkchange');
  params.set('key', '');
  params.set('scroll', '');
  params.set('page', '1');
  params.set('sort', '1');
  params.set('filter', '1');
  params.set('mk_kuesioner', optionValue);
  return params;
}

function buildSubmitBody(
  form: ParsedForm,
  scores: Record<string, number>,
  comment: string,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(form.hiddenFields)) params.set(k, v);
  params.set('act', 'inputKuesioner');

  for (const name of form.radioNames) {
    const value = scores[name];
    if (value === undefined) throw new Error(`Jawaban ${name} belum terisi.`);
    params.set(name, String(value));
  }

  if (!comment.trim()) throw new Error('Komentar wajib diisi.');
  params.set('txtKomentar', comment);
  params.set('chkPermanent', '1');
  params.set('button', 'SIMPAN');
  return params;
}

export function createSiakadAdapter(ctx: AccountContext): RunnerAdapter {
  const postForm = (url: string, body: URLSearchParams) =>
    fetchHtml(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

  return {
    async openCourse(course: Course): Promise<ParsedForm> {
      const html = await postForm(SIAKAD_MK_URL, buildSelectBody(ctx, course.optionValue));
      return parseQuestionnaireForm(html, 'course');
    },

    async submitCourse(form: ParsedForm, scores: Record<string, number>, comment: string): Promise<void> {
      await postForm(SIAKAD_MK_URL, buildSubmitBody(form, scores, comment));
    },

    async listLecturers(course: Course, filledForm: ParsedForm): Promise<LecturerRef[]> {
      if (!filledForm.lecturerLinks?.length) return course.lecturers;
      return resolveLecturerRefs(filledForm.lecturerLinks, course.lecturers, SIAKAD_MK_URL);
    },

    async openLecturer(url: string): Promise<ParsedForm> {
      const html = await fetchHtml(url);
      return parseQuestionnaireForm(html, 'lecturer');
    },

    async submitLecturer(
      url: string,
      form: ParsedForm,
      scores: Record<string, number>,
      comment: string,
    ): Promise<void> {
      // Preserve ?mk=...&nip=... on the action URL because the form has no hidden mk/nip inputs.
      await postForm(url, buildSubmitBody(form, scores, comment));
    },
  };
}
