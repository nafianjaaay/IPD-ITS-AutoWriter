import { describe, expect, it, vi } from 'vitest';
import { buildQueue, runQueue, syncLiveStatuses, type RunnerAdapter } from '../src/core/runner';
import { DEFAULT_CONFIG, emptyDraft, lecturerKey, type Course, type ParsedForm } from '../src/adapters/siakad/types';

const makeCourse = (code: string, opt: string, lecturers: string[]): Course => ({
  optionValue: opt,
  code,
  name: `Course ${code}`,
  classCode: 'A',
  courseDone: false,
  lecturers: lecturers.map((name) => ({ name, done: false })),
});

const makeForm = (kind: 'course' | 'lecturer', heading: string, prefix: 'MK' | 'DO', alreadyFilled = false): ParsedForm => ({
  kind,
  heading,
  alreadyFilled,
  commentMaxLength: 1000,
  hiddenFields: { act: 'inputKuesioner' },
  hasPermanentCheck: true,
  radioNames: [`${prefix}1`, `${prefix}2`],
  questions: [
    {
      name: `${prefix}1`,
      text: 'Q1',
      factual: false,
      options: [
        { value: '1', label: '1' },
        { value: '2', label: '2' },
        { value: '3', label: '3' },
        { value: '4', label: '4' },
      ],
    },
    {
      name: `${prefix}2`,
      text: 'Q2',
      factual: false,
      options: [
        { value: '1', label: '1' },
        { value: '2', label: '2' },
        { value: '3', label: '3' },
        { value: '4', label: '4' },
      ],
    },
  ],
});

describe('buildQueue', () => {
  it('orders course before its lecturers and excludes skipped or completed items', () => {
    const courses = [makeCourse('IT101', 'OPT1', ['Dosen A', 'Dosen B'])];
    const draft = emptyDraft();
    draft.tones[lecturerKey('OPT1', 'Dosen B')] = 'skip';
    const queue = buildQueue(courses, draft, false);
    expect(queue.map((q) => q.key)).toEqual(['OPT1', lecturerKey('OPT1', 'Dosen A')]);
  });

  it('limits canary queue to the first course and its active lecturers', () => {
    const courses = [
      makeCourse('IT101', 'OPT1', ['Dosen A', 'Dosen B']),
      makeCourse('IT102', 'OPT2', ['Dosen C']),
    ];
    const queue = buildQueue(courses, emptyDraft(), true);
    expect(queue.map((q) => q.courseOption)).toEqual(['OPT1', 'OPT1', 'OPT1']);
  });

  it('skips an entire course and its lecturers when course tone is skip', () => {
    const courses = [
      makeCourse('IT101', 'OPT1', ['Dosen A']),
      makeCourse('IT102', 'OPT2', ['Dosen B']),
    ];
    const draft = emptyDraft();
    draft.tones.OPT1 = 'skip';
    const queue = buildQueue(courses, draft, false);
    expect(queue.map((q) => q.courseOption)).toEqual(['OPT2', 'OPT2']);
  });

  it('filters queue by targetMode (course only vs lecturer only for already-filled courses)', () => {
    const c1 = makeCourse('IT101', 'OPT1', ['Dosen A']);
    const c2 = makeCourse('IT102', 'OPT2', ['Dosen B']);
    c2.courseDone = true;
    const mkOnly = buildQueue([c1, c2], emptyDraft(), false, true, 'course');
    expect(mkOnly.map((q) => q.key)).toEqual(['OPT1']);
    const dosenOnly = buildQueue([c1, c2], emptyDraft(), false, true, 'lecturer');
    expect(dosenOnly.map((q) => q.key)).toEqual([lecturerKey('OPT2', 'Dosen B')]);
  });
});

describe('runQueue', () => {
  it('submits course then verifies readback before opening lecturer forms', async () => {
    const events: string[] = [];
    const course = makeCourse('IT101', 'OPT1', ['Dosen A']);
    let courseDone = false;
    let dosenDone = false;

    const adapter: RunnerAdapter = {
      openCourse: async () => {
        events.push('openCourse');
        return makeForm('course', 'IT101 - Course IT101 [A]', 'MK', courseDone);
      },
      submitCourse: async () => {
        events.push('submitCourse');
        courseDone = true;
      },
      listLecturers: async () => [{ name: 'Dosen A', nip: '1980', url: 'ipd_kuesionerdosen.php?nip=1980', done: dosenDone }],
      openLecturer: async () => {
        events.push('openLecturer');
        return makeForm('lecturer', 'Course IT101 [1980] Dosen A', 'DO', dosenDone);
      },
      submitLecturer: async () => {
        events.push('submitLecturer');
        dosenDone = true;
      },
    };

    const queue = buildQueue([course], emptyDraft(), false);
    const result = await runQueue({
      courses: [course],
      queue,
      config: DEFAULT_CONFIG,
      draft: emptyDraft(),
      adapter,
      sleep: async () => {},
      shouldPause: () => false,
      onProgress: () => {},
      onCompleteItem: () => {},
    });

    expect(result.phase).toBe('completed');
    expect(events).toEqual([
      'openCourse',
      'submitCourse',
      'openCourse', // verify MK recorded
      'openCourse', // re-select MK so PHP session and lecturer URLs stay fresh
      'openLecturer',
      'submitLecturer',
      'openLecturer', // verify lecturer recorded
    ]);
  });

  it('retries transient errors before halting', async () => {
    const course = makeCourse('IT101', 'OPT1', []);
    let attempts = 0;
    const adapter: RunnerAdapter = {
      openCourse: async () => {
        attempts += 1;
        if (attempts === 1) {
          const err = new Error('HTTP 502');
          err.name = 'TransientError';
          throw err;
        }
        return makeForm('course', 'IT101 - Course IT101', 'MK', true);
      },
      submitCourse: vi.fn(),
      listLecturers: vi.fn(),
      openLecturer: vi.fn(),
      submitLecturer: vi.fn(),
    };

    const result = await runQueue({
      courses: [course],
      queue: buildQueue([course], emptyDraft(), false),
      config: DEFAULT_CONFIG,
      draft: emptyDraft(),
      adapter,
      sleep: async () => {},
      shouldPause: () => false,
      onProgress: () => {},
      onCompleteItem: () => {},
    });

    expect(result.phase).toBe('completed');
    expect(attempts).toBe(2);
    expect(result.completedCount).toBe(0);
    expect(adapter.submitCourse).not.toHaveBeenCalled();
  });

  it('falls back to generated comment when user comment becomes empty after ASCII sanitizing', async () => {
    const course = makeCourse('IT101', 'OPT1', []);
    let sentComment = '';
    let done = false;
    const draft = emptyDraft();
    draft.comments.OPT1 = '👍   ';

    const adapter: RunnerAdapter = {
      openCourse: async () => makeForm('course', 'IT101 - Course IT101', 'MK', done),
      submitCourse: async (_f, _s, comment) => {
        sentComment = comment;
        done = true;
      },
      listLecturers: vi.fn(),
      openLecturer: vi.fn(),
      submitLecturer: vi.fn(),
    };

    const result = await runQueue({
      courses: [course],
      queue: buildQueue([course], draft, false),
      config: DEFAULT_CONFIG,
      draft,
      adapter,
      sleep: async () => {},
      shouldPause: () => false,
      onProgress: () => {},
      onCompleteItem: () => {},
    });

    expect(result.phase).toBe('completed');
    expect(sentComment.length).toBeGreaterThan(10);
  });

  it('accepts lecturer headings that show short code (IT5101) with matching course name and NIP', async () => {
    const course = makeCourse('IT255101', 'IT5101202591201', ['Budi Santoso']);
    course.courseDone = true;
    let done = false;
    const adapter: RunnerAdapter = {
      openCourse: async () => makeForm('course', 'IT255101 - Course IT255101 [A]', 'MK', true),
      submitCourse: vi.fn(),
      listLecturers: async () => [{ name: 'Budi Santoso', nip: '19800101', url: 'https://akademik.its.ac.id/ipd_kuesionerdosen.php?nip=19800101', done }],
      openLecturer: async () => makeForm('lecturer', 'IT5101 - Course IT255101 [A] Budi Santoso [19800101]', 'DO', done),
      submitLecturer: async () => {
        done = true;
      },
    };

    const result = await runQueue({
      courses: [course],
      queue: buildQueue([course], emptyDraft(), false),
      config: DEFAULT_CONFIG,
      draft: emptyDraft(),
      adapter,
      sleep: async () => {},
      shouldPause: () => false,
      onProgress: () => {},
      onCompleteItem: () => {},
    });

    expect(result.phase).toBe('completed');
    expect(result.completedCount).toBe(1);
    expect(done).toBe(true);
  });

  it('rejects prefix-colliding course codes like IT101 vs IT1010', async () => {
    const course = makeCourse('IT101', 'OPT1', []);
    const adapter: RunnerAdapter = {
      openCourse: async () => makeForm('course', 'IT1010 - Different Course', 'MK', false),
      submitCourse: vi.fn(),
      listLecturers: vi.fn(),
      openLecturer: vi.fn(),
      submitLecturer: vi.fn(),
    };

    const result = await runQueue({
      courses: [course],
      queue: buildQueue([course], emptyDraft(), false),
      config: DEFAULT_CONFIG,
      draft: emptyDraft(),
      adapter,
      sleep: async () => {},
      shouldPause: () => false,
      onProgress: () => {},
      onCompleteItem: vi.fn(),
    });

    expect(result.phase).toBe('halted_error');
    expect(adapter.submitCourse).not.toHaveBeenCalled();
  });

  it('halts with halted_auth when session expires without losing progress', async () => {
    const course = makeCourse('IT101', 'OPT1', ['Dosen A']);
    const adapter: RunnerAdapter = {
      openCourse: async () => {
        const err = new Error('SSO expired');
        err.name = 'AuthError';
        throw err;
      },
      submitCourse: vi.fn(),
      listLecturers: vi.fn(),
      openLecturer: vi.fn(),
      submitLecturer: vi.fn(),
    };

    const result = await runQueue({
      courses: [course],
      queue: buildQueue([course], emptyDraft(), false),
      config: DEFAULT_CONFIG,
      draft: emptyDraft(),
      adapter,
      sleep: async () => {},
      shouldPause: () => false,
      onProgress: () => {},
      onCompleteItem: () => {},
    });

    expect(result.phase).toBe('halted_auth');
    expect(adapter.submitCourse).not.toHaveBeenCalled();
  });

  it('fails closed when server returns a different course heading', async () => {
    const course = makeCourse('IT101', 'OPT1', []);
    const adapter: RunnerAdapter = {
      openCourse: async () => makeForm('course', 'IT999 - Wrong Course', 'MK', false),
      submitCourse: vi.fn(),
      listLecturers: vi.fn(),
      openLecturer: vi.fn(),
      submitLecturer: vi.fn(),
    };

    const result = await runQueue({
      courses: [course],
      queue: buildQueue([course], emptyDraft(), false),
      config: DEFAULT_CONFIG,
      draft: emptyDraft(),
      adapter,
      sleep: async () => {},
      shouldPause: () => false,
      onProgress: () => {},
      onCompleteItem: () => {},
    });

    expect(result.phase).toBe('halted_error');
    expect(adapter.submitCourse).not.toHaveBeenCalled();
  });

  it('halts before submitting if form has no permanent checkbox or no radio questions', async () => {
    const course = makeCourse('IT101', 'OPT1', []);
    const badForm = makeForm('course', 'IT101 - Course IT101', 'MK', false);
    badForm.hasPermanentCheck = false;
    const adapter: RunnerAdapter = {
      openCourse: async () => badForm,
      submitCourse: vi.fn(),
      listLecturers: vi.fn(),
      openLecturer: vi.fn(),
      submitLecturer: vi.fn(),
    };

    const result = await runQueue({
      courses: [course],
      queue: buildQueue([course], emptyDraft(), false),
      config: DEFAULT_CONFIG,
      draft: emptyDraft(),
      adapter,
      sleep: async () => {},
      shouldPause: () => false,
      onProgress: () => {},
      onCompleteItem: vi.fn(),
    });

    expect(result.phase).toBe('halted_error');
    expect(result.error).toMatch(/permanen/i);
    expect(adapter.submitCourse).not.toHaveBeenCalled();
  });
});

describe('syncLiveStatuses', () => {
  it('reads real-time course and lecturer completion status without submitting anything', async () => {
    const c1 = makeCourse('IT101', 'OPT1', ['Dosen A', 'Dosen B']);
    const adapter: RunnerAdapter = {
      openCourse: async () => makeForm('course', 'IT101 - Course IT101', 'MK', true),
      submitCourse: vi.fn(),
      listLecturers: async () => [
        { name: 'Dosen A', nip: '111', url: 'https://akademik.its.ac.id/ipd_kuesionerdosen.php?nip=111', done: false },
        { name: 'Dosen B', nip: '222', url: null, done: true },
      ],
      openLecturer: async () => makeForm('lecturer', 'IT101 - Course IT101 Dosen A [111]', 'DO', true),
      submitLecturer: vi.fn(),
    };

    const res = await syncLiveStatuses({
      courses: [c1],
      adapter,
      sleep: async () => {},
      shouldPause: () => false,
      onProgress: () => {},
    });

    expect(res.courses[0].courseDone).toBe(true);
    expect(res.courses[0].lecturers[0].done).toBe(true);
    expect(res.courses[0].lecturers[1].done).toBe(true);
    expect(res.completedKeys).toEqual(['OPT1', lecturerKey('OPT1', 'Dosen A'), lecturerKey('OPT1', 'Dosen B')]);
    expect(adapter.submitCourse).not.toHaveBeenCalled();
    expect(adapter.submitLecturer).not.toHaveBeenCalled();
  });
});
