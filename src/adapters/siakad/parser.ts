import type {
  AccountContext,
  AuthState,
  Course,
  FormQuestion,
  LecturerRef,
  ParsedForm,
  QuestionOption,
} from './types';

const normalize = (text: string) => text.replace(/\s+/g, ' ').trim();

export function decodeWindows1252(buffer: ArrayBuffer): string {
  return new TextDecoder('windows-1252').decode(buffer);
}

export function detectAuthState(html: string): AuthState {
  if (/human visitor|verify you are human|captcha/i.test(html)) {
    return 'verification_required';
  }
  if (/sign in to your microsoft|login\.microsoftonline\.com|login\.its\.ac\.id|my\.its\.ac\.id\/signin/i.test(html)) {
    return 'sso_expired';
  }
  if (!html.includes('sipform') && !html.includes('form2')) {
    return 'wrong_page';
  }
  return 'ok';
}

function parseDoc(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

export function parseAccountContext(html: string): AccountContext {
  const doc = parseDoc(html);
  const bodyText = normalize(doc.body?.textContent ?? '');
  const userMatch = bodyText.match(/User ID:\s*(\d+),\s*(.*?)\s*(?:Hak Akses|$)/i);
  const nrp = userMatch?.[1] ?? '';
  const name = userMatch?.[2]?.trim() ?? '';

  const selectedText = (selector: string) => {
    const el = doc.querySelector<HTMLSelectElement>(selector);
    return el ? normalize(el.options[el.selectedIndex]?.text ?? '') : '';
  };
  const selectedValue = (selector: string) => {
    const el = doc.querySelector<HTMLSelectElement>(selector);
    return el?.value?.trim() ?? '';
  };

  const term = selectedValue('#semesterTerm');
  const year = selectedValue('#thnAjaran');
  const termName = selectedText('#semesterTerm') || (term === '1' ? 'Gasal' : term === '2' ? 'Genap' : term);

  return {
    nrp,
    name,
    role: selectedText('#sRoles'),
    faculty: selectedText('#sFak'),
    program: selectedText('#sJur'),
    programCode: selectedValue('#sJur'),
    semesterTerm: term,
    year,
    periodLabel: year ? `${termName} ${year}` : termName,
  };
}

export function parseCourseList(html: string): Course[] {
  const doc = parseDoc(html);
  const rows = [...doc.querySelectorAll<HTMLTableRowElement>('table.GridStyle_yudisium tr')];
  const courses: Course[] = [];

  for (const row of rows) {
    const cells = [...row.cells].map((c) => normalize(c.textContent ?? ''));
    if (cells.length !== 6 || cells[0] === 'NO') continue;
    const [, code, name, lecturer, mkStatus, dosenStatus] = cells;
    if (code) {
      courses.push({
        optionValue: '',
        code,
        name,
        classCode: '',
        courseDone: mkStatus.toUpperCase() === 'SUDAH',
        lecturers: [],
      });
    }
    const current = courses[courses.length - 1];
    if (!current) continue;
    if (mkStatus.toUpperCase() === 'SUDAH') current.courseDone = true;
    if (lecturer && lecturer.toUpperCase() !== 'TEAM TEACHING') {
      current.lecturers.push({
        name: lecturer,
        done: dosenStatus.toUpperCase() === 'SUDAH',
      });
    }
  }

  const options = [...doc.querySelectorAll<HTMLOptionElement>('#sipform #mk_kuesioner option')]
    .filter((o) => o.value.trim() !== '')
    .map((o) => ({ value: o.value.trim(), text: normalize(o.textContent ?? '') }));

  for (const course of courses) {
    const matches = options.filter((o) => o.text.startsWith(`${course.code} `));
    if (matches.length !== 1) {
      throw new Error(`${course.code}: ditemukan ${matches.length} opsi dropdown.`);
    }
    course.optionValue = matches[0].value;
    const cls = matches[0].text.match(/\[([^\]]+)\]/);
    course.classCode = cls?.[1] ?? '';
  }

  return courses;
}

export function isFactualQuestion(text: string, optionLabels: string[]): boolean {
  if (/berapa kali|how many times/i.test(text)) return true;
  const countHits = optionLabels.filter((l) => /\b(kali|times)\b/i.test(l)).length;
  return countHits >= 3;
}

function parseRadioNamesFromScript(doc: Document): string[] {
  for (const script of doc.querySelectorAll('script')) {
    const match = script.textContent?.match(/var\s+radioNames\s*=\s*Array\s*\(([^)]*)\)/);
    if (!match) continue;
    return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
  }
  return [];
}

function escapeAttrValue(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/[^a-zA-Z0-9_-]/g, '\\$&');
}

function extractOptionLabel(form: HTMLFormElement, radio: HTMLInputElement): string {
  // SIAKAD nests unclosed <div> wrappers on MK forms and has mismatched for="DO111" typos on lecturer forms.
  if (radio.id) {
    const label = form.querySelector(`label[for="${escapeAttrValue(radio.id)}"]`);
    if (label?.textContent) return normalize(label.textContent);
  }
  const nextEl = radio.nextElementSibling;
  if (nextEl?.tagName === 'LABEL' && nextEl.textContent) {
    return normalize(nextEl.textContent);
  }
  const siblingText = normalize(radio.nextSibling?.textContent ?? '');
  return siblingText || radio.value;
}

export function parseQuestionnaireForm(html: string, kind: 'course' | 'lecturer'): ParsedForm {
  const doc = parseDoc(html);
  const form = doc.querySelector<HTMLFormElement>('#form2');
  if (!form) {
    throw new Error('Form kuesioner (#form2) tidak ditemukan.');
  }

  const headings = [...form.querySelectorAll('h3')].map((h) => normalize(h.textContent ?? ''));
  const heading = headings.join(' ');
  const text = normalize(form.textContent ?? '');
  const alreadyFilled =
    kind === 'course'
      ? text.includes('Anda sudah mengisi kuesioner untuk matakuliah ini')
      : text.includes('Anda sudah mengisi kuesioner untuk dosen di matakuliah ini');

  // Scope hidden field reads to #form2 because #sipform also defines id="act".
  const hiddenFields: Record<string, string> = {};
  for (const input of form.querySelectorAll<HTMLInputElement>('input[type="hidden"]')) {
    if (input.name) hiddenFields[input.name] = input.value;
  }

  const scriptRadioNames = parseRadioNamesFromScript(doc);
  const grouped = new Map<string, QuestionOption[]>();
  const questionTextByName = new Map<string, string>();

  for (const radio of form.querySelectorAll<HTMLInputElement>('input[type="radio"]')) {
    if (!radio.name) continue;
    const list = grouped.get(radio.name) ?? [];
    list.push({ value: radio.value, label: extractOptionLabel(form, radio) });
    grouped.set(radio.name, list);

    if (!questionTextByName.has(radio.name)) {
      const rowText = radio.closest('tr')?.querySelector('div[style*="bold"]')?.textContent;
      if (rowText) questionTextByName.set(radio.name, normalize(rowText));
    }
  }

  const candidateNames = scriptRadioNames.length ? scriptRadioNames : [...grouped.keys()];
  const radioNames: string[] = [];
  const questions: FormQuestion[] = [];

  for (const name of candidateNames) {
    const options = grouped.get(name) ?? [];
    if (!options.length) continue;
    radioNames.push(name);
    const qText = questionTextByName.get(name) ?? name;
    questions.push({
      name,
      text: qText,
      options,
      factual: isFactualQuestion(qText, options.map((o) => o.label)),
    });
  }

  const textarea = form.querySelector<HTMLTextAreaElement>('#txtKomentar');
  const maxLenAttr = textarea?.getAttribute('maxlength');
  const commentMaxLength = maxLenAttr ? Math.min(1000, Number(maxLenAttr) || 1000) : 1000;
  const hasPermanentCheck = !!form.querySelector('#chkPermanent');

  let lecturerLinks: Array<{ text: string; href: string | null }> | undefined;
  if (kind === 'course' && alreadyFilled) {
    lecturerLinks = [...form.querySelectorAll<HTMLTableRowElement>('table.FilterBox tr')]
      .filter((tr) => tr.cells.length > 0 && !tr.querySelector('th'))
      .map((tr) => ({
        text: normalize(tr.cells[0]?.textContent ?? ''),
        href: tr.querySelector('a')?.getAttribute('href') ?? null,
      }))
      .filter((row) => row.text.length > 0);
  }

  return {
    kind,
    heading,
    questions,
    radioNames,
    alreadyFilled,
    commentMaxLength,
    hiddenFields,
    hasPermanentCheck,
    lecturerLinks,
  };
}

function stripAcademicTitles(name: string): string {
  // Drop comma-separated suffixes (e.g. "S.Si., M.Si., Ph.D.") and common prefixes.
  const withoutSuffix = name.split(',')[0] ?? name;
  return withoutSuffix
    .replace(/\b(prof|dr|ir|h|hj|drs|dra|techn)\.?/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchLecturerName(plain: string, titledNames: string[]): string {
  const words = (s: string) => s.toLowerCase().match(/[^\W_]+/g) ?? [];
  const targetTokens = words(stripAcademicTitles(plain));
  if (!targetTokens.length) {
    throw new Error('Nama dosen kosong pada form.');
  }
  const matches = titledNames.filter((titled) => {
    const candidateTokens = words(stripAcademicTitles(titled));
    return targetTokens.every((tok) => candidateTokens.some((c) => c.startsWith(tok)));
  });
  if (matches.length !== 1) {
    throw new Error(`Nama dosen tidak unik (${matches.length} cocok).`);
  }
  return matches[0];
}

export function resolveLecturerRefs(
  links: Array<{ text: string; href: string | null }>,
  existing: LecturerRef[],
  baseUrl: string,
): LecturerRef[] {
  const titledNames = existing.map((l) => l.name);
  const seen = new Set<string>();
  const resolved: LecturerRef[] = [];

  for (const row of links) {
    const clean = row.text.includes(' - ') ? row.text.split(' - ').slice(1).join(' - ') : row.text;
    const matchedName = matchLecturerName(clean, titledNames);
    if (seen.has(matchedName)) {
      throw new Error('Duplikat baris dosen pada form mata kuliah.');
    }
    seen.add(matchedName);

    const url = row.href ? new URL(row.href, baseUrl).toString() : null;
    const nip = url ? new URL(url).searchParams.get('nip') ?? undefined : undefined;
    resolved.push({
      name: matchedName,
      nip,
      url,
      done: url === null,
    });
  }

  if (resolved.length !== existing.length) {
    throw new Error('Daftar dosen pada halaman mata kuliah tidak cocok dengan tabel riwayat.');
  }

  return resolved;
}
