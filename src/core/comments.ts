import type { CommentLang, LecturerTone } from '../adapters/siakad/types';

export const MAX_COMMENT_LENGTH = 1000;

const BANK: Record<CommentLang, Record<Exclude<LecturerTone, 'skip'>, string[][]>> = {
  id: {
    default: [
      ['Perkuliahan', 'Proses belajar pada', 'Kelas', 'Materi dan diskusi pada', 'Pelaksanaan'],
      [
        'berjalan terstruktur dan mudah diikuti',
        'tersampaikan dengan jelas dan relevan',
        'membantu memahami konsep utama dengan baik',
        'dilengkapi contoh dan studi kasus yang sesuai',
        'selaras dengan capaian pembelajaran mata kuliah',
      ],
      [
        'Terima kasih atas bimbingannya.',
        'Semoga metode ini tetap dipertahankan.',
        'Sangat bermanfaat untuk penerapan ke depan.',
        'Apresiasi untuk suasana kelas yang kondusif.',
        'Terima kasih atas arahan selama satu semester.',
      ],
    ],
    fav: [
      ['Pengajaran {who} pada {mk}', '{who} membawakan {mk}', 'Kelas {mk} bersama {who}'],
      [
        'sangat jelas, komunikatif, dan suportif',
        'terstruktur dengan sangat baik dan mudah dipahami',
        'penuh contoh praktis yang relevan serta membangun diskusi aktif',
      ],
      [
        'Terima kasih banyak atas bimbingannya.',
        'Apresiasi tinggi untuk konsistensi dan umpan baliknya.',
        'Sangat membantu pendalaman materi semester ini.',
      ],
    ],
    bad: [
      ['Penyampaian materi {mk} oleh {who}', 'Pelaksanaan kelas {mk} bersama {who}', 'Koordinasi dan arahan pada {mk} oleh {who}'],
      [
        'masih perlu peningkatan agar lebih jelas dan terstruktur',
        'memerlukan evaluasi terkait komunikasi dan umpan balik tugas',
        'belum konsisten dalam mendukung pemahaman mahasiswa',
      ],
      [
        'Mohon menjadi bahan perbaikan untuk semester berikutnya.',
        'Diharapkan ada perbaikan pada kejelasan arahan dan evaluasi kelas.',
        'Semoga ke depannya proses pembelajaran bisa lebih baik.',
      ],
    ],
  },
  en: {
    default: [
      ['The course', 'Sessions for', 'Lectures in', 'Materials in', 'Activities in'],
      [
        'were well structured and easy to follow',
        'connected theory to practical examples clearly',
        'helped strengthen core understanding effectively',
        'maintained a clear and steady pace',
        'aligned well with the intended learning outcomes',
      ],
      [
        'Thank you for the guidance.',
        'Please keep up this clear approach.',
        'Very helpful for future practice.',
        'Appreciated the constructive class atmosphere.',
        'Thank you for a productive semester.',
      ],
    ],
    fav: [
      ['{who} taught {mk}', 'Learning {mk} with {who}'],
      [
        'exceptionally well with clear explanations and timely feedback',
        'in an engaging, structured, and genuinely supportive way',
      ],
      [
        'Thank you very much for the dedication.',
        'Truly appreciated throughout the semester.',
      ],
    ],
    bad: [
      ['Instruction for {mk} by {who}', 'Communication and feedback from {who} in {mk}'],
      [
        'need significant improvement in clarity and consistency',
        'should be evaluated to better support student understanding',
      ],
      [
        'Please consider improvements for future classes.',
        'Clearer guidance and timely feedback would help a lot.',
      ],
    ],
  },
};

export function sanitizeComment(input: string, maxLength = MAX_COMMENT_LENGTH): string {
  // Normalize to printable ASCII so Windows-1252 form POST never garbles characters.
  const limit = Math.max(1, Math.min(MAX_COMMENT_LENGTH, maxLength));
  return input
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\x20-\x7E\n]/g, '')
    .trim()
    .slice(0, limit);
}

export function isAsciiSafe(input: string): boolean {
  return /^[\x20-\x7E\n]*$/.test(input);
}

export function suggestCommentTone(scores: Record<string, number>): Exclude<LecturerTone, 'skip'> {
  const vals = Object.values(scores);
  if (!vals.length) return 'default';
  const avg = vals.reduce((sum, n) => sum + n, 0) / vals.length;
  if (avg <= 2.2) return 'bad';
  if (avg >= 3.85) return 'fav';
  return 'default';
}

export interface CommentOptions {
  lang: CommentLang;
  tone: Exclude<LecturerTone, 'skip'>;
  courseName: string;
  lecturerName?: string;
  index: number;
  customComments?: string[];
  used?: Set<string>;
}

export function generateComment(opts: CommentOptions): string {
  const who = opts.lecturerName || (opts.lang === 'en' ? 'the teaching team' : 'tim dosen');
  const applyTokens = (tpl: string) =>
    sanitizeComment(tpl.replace(/\{mk\}/g, opts.courseName).replace(/\{who\}/g, who).replace(/\{dosen\}/g, who));

  const custom = (opts.customComments ?? []).map((s) => s.trim()).filter(Boolean);
  if (opts.tone === 'default' && custom.length > 0) {
    for (let step = 0; step < custom.length; step++) {
      const candidate = applyTokens(custom[(opts.index + step) % custom.length]);
      if (candidate && !opts.used?.has(candidate)) return candidate;
    }
  }

  const [openers, bodies, closers] = BANK[opts.lang][opts.tone];
  const totalCombos = openers.length * bodies.length * closers.length;

  for (let step = 0; step < totalCombos; step++) {
    const pick = opts.index + step;
    const o = openers[pick % openers.length];
    const b = bodies[Math.floor(pick / openers.length + step) % bodies.length];
    const c = closers[(pick * 2 + Math.floor(step / bodies.length)) % closers.length];
    const sentence = opts.tone === 'default' ? `${o} ${opts.courseName} ${b}. ${c}` : `${o} ${b}. ${c}`;
    const candidate = applyTokens(sentence);
    if (candidate && !opts.used?.has(candidate)) return candidate;
  }

  return applyTokens(`${openers[0]} ${opts.courseName} ${bodies[0]}. ${closers[0]}`);
}
