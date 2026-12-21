import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SIAKAD_MK_URL } from '../../adapters/siakad/client';
import {
  DEFAULT_CONFIG,
  emptyDraft,
  lecturerKey,
  type AccountContext,
  type Course,
  type CourseDraft,
  type LecturerTone,
  type ParsedForm,
  type Preset,
  type QueueItem,
  type RunnerPhase,
  type UserConfig,
} from '../../adapters/siakad/types';
import {
  MAX_COMMENT_LENGTH,
  generateComment,
  isAsciiSafe,
  sanitizeComment,
  suggestCommentTone,
} from '../../core/comments';
import { buildQueue, resolveLecturerTone } from '../../core/runner';
import { resolveScores } from '../../core/scores';
import { isSiakadUrl, selectSiakadTab } from '../../core/tabs';
import {
  buildSanitizedDiagnostics,
  clearDraft,
  exportPresetJson,
  loadConfig,
  loadDraft,
  parsePresetJson,
  saveConfig,
  saveDraft,
} from '../../core/storage';
import { buildBevelMapUrl } from './glass';
import {
  IconCheck,
  IconChevron,
  IconLock,
  IconMore,
  IconPause,
  IconPlay,
  IconRefresh,
  IconWarning,
} from './icons';

type OverlayKind = 'none' | 'confirm' | 'dryrun' | 'inspector' | 'settings';

const PRESETS: Array<{ id: Preset; label: string }> = [
  { id: 'excellent', label: 'Sangat Baik' },
  { id: 'realistic', label: 'Realistis' },
  { id: 'balanced', label: 'Seimbang' },
];

const TONES: Array<{ id: LecturerTone; label: string }> = [
  { id: 'default', label: 'Ikut' },
  { id: 'fav', label: 'Terbaik' },
  { id: 'bad', label: 'Kurang' },
  { id: 'skip', label: 'Lewati' },
];

interface ScanResponse {
  ok: boolean;
  context?: AccountContext;
  courses?: Course[];
  errorName?: string;
  error?: string;
}

interface StatusResponse {
  ok: boolean;
  activeRun?: boolean;
  progress?: { index: number; total: number; courseOption: string; label: string } | null;
}

interface StartResponse {
  ok: boolean;
  phase?: RunnerPhase;
  completedCount?: number;
  error?: string;
}

interface SyncResponse {
  ok: boolean;
  phase?: RunnerPhase;
  courses?: Course[];
  completedKeys?: string[];
  error?: string;
}

async function findSiakadTab(): Promise<chrome.tabs.Tab | undefined> {
  const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (isSiakadUrl(current?.url)) return current;
  const [focused] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (isSiakadUrl(focused?.url)) return focused;
  const matches = await chrome.tabs.query({ url: 'https://akademik.its.ac.id/*' });
  return selectSiakadTab(current, focused, matches);
}

async function sendToTab<T>(tabId: number, message: unknown): Promise<T> {
  return (await chrome.tabs.sendMessage(tabId, message)) as T;
}

export function App() {
  const [config, setConfig] = useState<UserConfig>(DEFAULT_CONFIG);
  const [context, setContext] = useState<AccountContext | null>(null);
  const [courses, setCourses] = useState<Course[]>([]);
  const [draft, setDraft] = useState<CourseDraft>(emptyDraft());
  const [phase, setPhase] = useState<RunnerPhase>('scanning');
  const [pausing, setPausing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeCourseOpt, setActiveCourseOpt] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ current: number; total: number }>({ current: 0, total: 0 });
  const [wrongPage, setWrongPage] = useState(false);

  const [overlay, setOverlay] = useState<OverlayKind>('none');
  const [inspCourseOpt, setInspCourseOpt] = useState<string | null>(null);
  const [inspDetailKey, setInspDetailKey] = useState<string | null>(null);
  const [previewForm, setPreviewForm] = useState<ParsedForm | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewNote, setPreviewNote] = useState<string | null>(null);
  const [customPoolText, setCustomPoolText] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [bevelUrl, setBevelUrl] = useState('');

  const toastTimer = useRef<number | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const targetTabIdRef = useRef<number | null>(null);
  const phaseRef = useRef<RunnerPhase>('scanning');
  const pausingRef = useRef(false);

  phaseRef.current = phase;
  pausingRef.current = pausing;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  const openOverlay = useCallback((next: OverlayKind) => {
    if (overlay === 'none' && next !== 'none') {
      prevFocusRef.current = document.activeElement as HTMLElement | null;
    }
    setOverlay(next);
  }, [overlay]);

  const closeOverlays = useCallback(() => {
    setOverlay('none');
    setInspDetailKey(null);
    setPreviewForm(null);
    setPreviewNote(null);
    window.setTimeout(() => prevFocusRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    setBevelUrl(buildBevelMapUrl(360, 58, 29, 18));
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dark =
        config.theme === 'dark' ||
        (config.theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.setAttribute('data-theme', dark ? 'dark' : 'light');
    };
    apply();
    if (config.theme !== 'auto') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [config.theme]);

  const persistDraft = useCallback(
    (next: CourseDraft) => {
      setDraft(next);
      if (context) {
        saveDraft(context, next, config.rememberLecturers).catch(() => {
          showToast('Gagal menyimpan draft lokal.');
        });
      }
    },
    [context, config.rememberLecturers, showToast],
  );

  const persistConfig = useCallback(
    (next: UserConfig) => {
      setConfig(next);
      saveConfig(next).catch(() => {
        showToast('Gagal menyimpan pengaturan.');
      });
    },
    [showToast],
  );

  const scanTab = useCallback(async (rememberFlag?: boolean) => {
    setPhase('scanning');
    setErrorMsg(null);
    setWrongPage(false);

    const tab = await findSiakadTab();
    if (!tab?.id || !isSiakadUrl(tab.url)) {
      targetTabIdRef.current = null;
      setWrongPage(true);
      setPhase('idle');
      return;
    }
    targetTabIdRef.current = tab.id;

    try {
      const status = await sendToTab<StatusResponse>(tab.id, { type: 'IPD_STATUS' });
      const res = await sendToTab<ScanResponse>(tab.id, { type: 'IPD_SCAN' });
      if (!res?.ok || !res.context || !res.courses) {
        if (res?.errorName === 'AuthError') {
          setPhase('halted_auth');
          setErrorMsg(res.error ?? 'Sesi SIAKAD berakhir.');
        } else {
          setPhase('halted_error');
          setErrorMsg(res?.error ?? 'Halaman kuesioner belum dapat dibaca.');
        }
        return;
      }

      const loadedDraft = await loadDraft(res.context, rememberFlag ?? config.rememberLecturers);
      setContext(res.context);
      setCourses(res.courses);
      setDraft(loadedDraft);
      if (status?.activeRun) {
        setPhase('running');
        if (status.progress) {
          setActiveCourseOpt(status.progress.courseOption);
          setProgress({ current: status.progress.index, total: status.progress.total });
        }
      } else {
        setPhase('idle');
      }
    } catch {
      setPhase('halted_error');
      setErrorMsg('Muat ulang halaman SIAKAD lalu tekan Pindai Ulang.');
    }
  }, [config.rememberLecturers]);

  useEffect(() => {
    loadConfig()
      .then((cfg) => {
        setConfig(cfg);
        setCustomPoolText(cfg.customComments.join('\n'));
        return scanTab(cfg.rememberLecturers);
      })
      .catch(() => {
        scanTab();
      });
  }, [scanTab]);

  useEffect(() => {
    const listener = (msg: { type?: string; index?: number; total?: number; item?: QueueItem }) => {
      if (msg.type === 'IPD_PROGRESS' && msg.item) {
        setActiveCourseOpt(msg.item.courseOption);
        setProgress({ current: msg.index ?? 0, total: msg.total ?? 0 });
      }
      if (msg.type === 'IPD_ITEM_DONE' && msg.item) {
        const key = msg.item.key;
        setDraft((prev) => ({ ...prev, completed: { ...prev.completed, [key]: true } }));
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  useEffect(() => {
    const maybeRescan = () => {
      if (phaseRef.current === 'running' || pausingRef.current) return;
      scanTab();
    };
    const onUpdated = (_tabId: number, info: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab) => {
      if (info.status === 'complete' && isSiakadUrl(tab.url)) maybeRescan();
    };
    chrome.tabs.onActivated?.addListener(maybeRescan);
    chrome.tabs.onUpdated?.addListener(onUpdated);
    return () => {
      chrome.tabs.onActivated?.removeListener(maybeRescan);
      chrome.tabs.onUpdated?.removeListener(onUpdated);
    };
  }, [scanTab]);

  const queue = useMemo(
    () => buildQueue(courses, draft, config.canary, config.rememberLecturers, config.targetMode),
    [courses, draft, config.canary, config.rememberLecturers, config.targetMode],
  );
  const fullQueue = useMemo(
    () => buildQueue(courses, draft, false, config.rememberLecturers, config.targetMode),
    [courses, draft, config.rememberLecturers, config.targetMode],
  );

  const summary = useMemo(() => {
    let fav = 0;
    let bad = 0;
    let skip = 0;
    for (const c of courses) {
      for (const lec of c.lecturers) {
        const t = resolveLecturerTone(draft, c.optionValue, lec, config.rememberLecturers);
        if (t === 'fav') fav++;
        if (t === 'bad') bad++;
        if (t === 'skip') skip++;
      }
    }
    return { fav, bad, skip };
  }, [courses, draft, config.rememberLecturers]);

  const skippedPending = useMemo(() => {
    const list: Array<{ course: Course; lecturerName: string }> = [];
    for (const c of courses) {
      if (draft.tones[c.optionValue] === 'skip') continue;
      if (!c.courseDone && !draft.completed[c.optionValue]) continue;
      for (const lec of c.lecturers) {
        const k = lecturerKey(c.optionValue, lec.name);
        const t = resolveLecturerTone(draft, c.optionValue, lec, config.rememberLecturers);
        if (t === 'skip' && !lec.done && !draft.completed[k]) {
          list.push({ course: c, lecturerName: lec.name });
        }
      }
    }
    return list;
  }, [courses, draft, config.rememberLecturers]);

  const sendToTarget = useCallback(async <T,>(message: unknown): Promise<T> => {
    let tabId = targetTabIdRef.current;
    if (!tabId) {
      const tab = await findSiakadTab();
      tabId = tab?.id ?? null;
      targetTabIdRef.current = tabId;
    }
    if (!tabId) throw new Error('Tab SIAKAD tidak ditemukan.');
    return sendToTab<T>(tabId, message);
  }, []);

  const startRun = useCallback(
    async (ignoreCanary = false) => {
      const target = ignoreCanary ? fullQueue : queue;
      if (!context || !target.length || phase === 'running' || pausing) return;
      closeOverlays();
      setPhase('running');
      setErrorMsg(null);
      setProgress({ current: 0, total: target.length });

      try {
        const res = await sendToTarget<StartResponse>({
          type: 'IPD_START',
          context,
          courses,
          config,
          draft,
          ignoreCanary,
        });
        setActiveCourseOpt(null);
        setPausing(false);
        if (!res?.ok) {
          setPhase('halted_error');
          setErrorMsg(res?.error ?? 'Proses terhenti.');
          return;
        }
        const refreshedDraft = await loadDraft(context, config.rememberLecturers);
        setDraft(refreshedDraft);
        const remaining = buildQueue(courses, refreshedDraft, false, config.rememberLecturers, config.targetMode).length;
        if (res.phase === 'completed') {
          setPhase(remaining === 0 ? 'completed' : 'idle');
          if (res.completedCount) showToast(`${res.completedCount} kuesioner terkirim.`);
        } else {
          setPhase(res.phase ?? 'idle');
          if (res.error) setErrorMsg(res.error);
        }
      } catch (err) {
        setActiveCourseOpt(null);
        setPausing(false);
        setPhase('halted_error');
        setErrorMsg(err instanceof Error ? err.message : 'Koneksi ke tab SIAKAD terputus.');
      }
    },
    [context, courses, config, draft, queue, fullQueue, phase, pausing, closeOverlays, showToast, sendToTarget],
  );

  const pauseRun = useCallback(() => {
    setPausing(true);
    sendToTarget({ type: 'IPD_PAUSE' }).catch(() => {});
  }, [sendToTarget]);

  const syncLive = useCallback(async () => {
    if (!context || !courses.length || phase === 'running' || pausing) return;
    closeOverlays();
    setPhase('running');
    setErrorMsg(null);
    setProgress({ current: 0, total: courses.length });
    try {
      const res = await sendToTarget<SyncResponse>({
        type: 'IPD_SYNC_STATUS',
        context,
        courses,
        config,
      });
      setActiveCourseOpt(null);
      setPausing(false);
      if (!res?.ok) {
        setPhase('halted_error');
        setErrorMsg(res?.error ?? 'Gagal memeriksa status live.');
        return;
      }
      if (res.courses) setCourses(res.courses);
      const refreshedDraft = await loadDraft(context, config.rememberLecturers);
      setDraft(refreshedDraft);
      const nextCourses = res.courses ?? courses;
      const remaining = buildQueue(nextCourses, refreshedDraft, false, config.rememberLecturers, config.targetMode).length;
      if (res.phase === 'completed') {
        setPhase(remaining === 0 ? 'completed' : 'idle');
        showToast(`Status diperbarui: ${res.completedKeys?.length ?? 0} selesai.`);
      } else {
        setPhase(res.phase ?? 'idle');
        if (res.error) setErrorMsg(res.error);
      }
    } catch (err) {
      setActiveCourseOpt(null);
      setPausing(false);
      setPhase('halted_error');
      setErrorMsg(err instanceof Error ? err.message : 'Koneksi ke tab SIAKAD terputus.');
    }
  }, [context, courses, config, phase, pausing, closeOverlays, showToast, sendToTarget]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const interactive =
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'INPUT' ||
        target?.tagName === 'SELECT' ||
        target?.tagName === 'BUTTON' ||
        target?.tagName === 'A';
      if (e.key === 'Escape' && overlay !== 'none') {
        closeOverlays();
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && overlay === 'none' && phase !== 'running' && fullQueue.length > 0) {
        e.preventDefault();
        openOverlay('confirm');
      } else if (!interactive && e.code === 'Space' && phase === 'running' && !pausing) {
        e.preventDefault();
        pauseRun();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [overlay, phase, pausing, fullQueue.length, pauseRun, closeOverlays, openOverlay]);

  const openCourseSheet = (course: Course) => {
    if (phase === 'running' || pausing) return;
    setInspCourseOpt(course.optionValue);
    setInspDetailKey(null);
    setPreviewForm(null);
    setPreviewNote(null);
    openOverlay('inspector');
  };

  const openCourseDetail = async (course: Course, key: string) => {
    if (phase === 'running' || pausing) return;
    setInspDetailKey(key);
    setPreviewForm(null);
    setPreviewNote(null);
    if (!context) return;

    const isLect = key.includes('::');
    const lectName = isLect ? key.split('::').slice(1).join('::') : undefined;
    if (isLect && !course.courseDone && !draft.completed[course.optionValue]) {
      setPreviewNote('Pertanyaan dosen tampil setelah kuesioner mata kuliah terisi.');
      return;
    }

    setPreviewLoading(true);
    try {
      const msg = isLect
        ? { type: 'IPD_PREVIEW_LECTURER', context, course, lecturerName: lectName }
        : { type: 'IPD_PREVIEW_COURSE', context, course };
      const res = await sendToTarget<{ ok: boolean; form?: ParsedForm; error?: string }>(msg);
      if (res?.ok && res.form && !res.form.alreadyFilled) {
        setPreviewForm(res.form);
      } else {
        setPreviewNote(res?.error ?? 'Form sudah terisi atau mengikuti profil global.');
      }
    } catch {
      setPreviewNote('Gagal memuat preview form saat ini.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const updateLecturerTone = (course: Course, lecturerName: string, nip: string | undefined, tone: LecturerTone) => {
    const key = lecturerKey(course.optionValue, lecturerName);
    const nextTones = { ...draft.tones, [key]: tone };
    const nextMemory = { ...draft.lecturerMemory };
    if (config.rememberLecturers) {
      const memKey = nip || lecturerName;
      if (tone === 'default') delete nextMemory[memKey];
      else nextMemory[memKey] = tone;
    }
    const nextComments = { ...draft.comments };
    // Preserve custom user comments; only auto-fill when blank.
    if (tone !== 'skip' && !nextComments[key]?.trim()) {
      nextComments[key] = generateComment({
        lang: config.lang,
        tone,
        courseName: course.name,
        lecturerName,
        index: course.lecturers.findIndex((l) => l.name === lecturerName),
        customComments: config.customComments,
      });
    }
    persistDraft({ ...draft, tones: nextTones, comments: nextComments, lecturerMemory: nextMemory });
  };

  const handleOpenSkipped = async (course: Course, lecturerName: string) => {
    if (!context || phase === 'running') return;
    try {
      const res = await sendToTarget<{ ok: boolean; error?: string }>({
        type: 'IPD_OPEN_LECTURER',
        context,
        course,
        lecturerName,
      });
      if (!res?.ok) showToast(res?.error ?? 'Form dosen belum bisa dibuka.');
    } catch {
      showToast('Gagal membuka form dosen.');
    }
  };

  const handleExport = () => {
    const blob = new Blob([exportPresetJson(config)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ipd-autowriter-preset.json';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Preset diekspor.');
  };

  const handleImport = async (file: File) => {
    try {
      const patch = parsePresetJson(await file.text());
      const next = { ...config, ...patch };
      persistConfig(next);
      setCustomPoolText(next.customComments.join('\n'));
      showToast('Preset dimuat.');
    } catch {
      showToast('File preset tidak valid.');
    }
  };

  const handleCopyDiagnostics = async () => {
    try {
      const text = buildSanitizedDiagnostics({
        extensionVersion: chrome.runtime.getManifest().version,
        programLevel: context?.program.match(/[SD]-\d/)?.[0] ?? 'unknown',
        courseCount: courses.length,
        questionCounts: previewForm ? [previewForm.questions.length] : [],
        lastError: errorMsg,
      });
      await navigator.clipboard.writeText(text);
      showToast('Diagnostik disalin.');
    } catch {
      showToast('Gagal menyalin diagnostik.');
    }
  };

  const inspCourse = courses.find((c) => c.optionValue === inspCourseOpt) ?? null;
  const presetIndex = PRESETS.findIndex((p) => p.id === config.preset);
  const runTarget = queue.length > 0 ? queue : fullQueue;
  const isLocked = phase === 'running' || pausing;

  const subtitle = (() => {
    if (wrongPage) return 'Buka menu IPD SIAKAD';
    if (phase === 'scanning') return 'Memindai halaman...';
    if (phase === 'halted_auth') return 'Sesi terhenti';
    if (phase === 'halted_error') return 'Perlu pengecekan';
    if (courses.length === 0) return 'Belum ada mata kuliah';
    if (fullQueue.length === 0) return 'Semua selesai';
    return `${fullQueue.length} belum terisi`;
  })();

  const renderMainBody = () => {
    if (wrongPage) {
      return (
        <div className="center-state">
          <div className="state-icon info">
            <IconLock />
          </div>
          <h2>Buka Halaman IPD</h2>
          <p>Masuk ke SIAKAD ITS dan buka menu Kuesioner Evaluasi Matakuliah terlebih dahulu.</p>
          <button
            type="button"
            className="primary-btn"
            style={{ width: 190, marginTop: 8 }}
            onClick={async () => {
              const existing = await findSiakadTab();
              if (existing?.id) {
                await chrome.tabs.update(existing.id, { active: true });
                if (existing.windowId) await chrome.windows.update(existing.windowId, { focused: true });
                scanTab();
                return;
              }
              chrome.tabs.create({ url: SIAKAD_MK_URL });
            }}
          >
            Buka SIAKAD ITS
          </button>
        </div>
      );
    }

    if (phase === 'halted_auth') {
      return (
        <div className="center-state">
          <div className="state-icon">
            <IconLock />
          </div>
          <h2>Login Ulang SIAKAD</h2>
          <p>{errorMsg ?? 'Selesaikan login atau verifikasi di tab SIAKAD, lalu tekan Cek Ulang.'}</p>
          <button type="button" className="primary-btn" style={{ width: 170, marginTop: 8 }} onClick={() => scanTab()}>
            Cek Ulang
          </button>
        </div>
      );
    }

    if (phase === 'halted_error') {
      return (
        <div className="center-state">
          <div className="state-icon">
            <IconWarning />
          </div>
          <h2>Proses Terhenti</h2>
          <p>{errorMsg ?? 'Terjadi perubahan pada halaman SIAKAD.'}</p>
          <button type="button" className="primary-btn" style={{ width: 170, marginTop: 8 }} onClick={() => scanTab()}>
            Pindai Ulang
          </button>
        </div>
      );
    }

    if (phase === 'scanning') {
      return (
        <div className="center-state">
          <p>Membaca daftar mata kuliah dan status kuesioner...</p>
        </div>
      );
    }

    if (courses.length === 0) {
      return (
        <div className="center-state">
          <h2>Tidak Ada Kuesioner</h2>
          <p>Periode aktif tidak menampilkan mata kuliah yang perlu diisi.</p>
          <button type="button" className="primary-btn" style={{ width: 170, marginTop: 8 }} onClick={() => scanTab()}>
            Pindai Ulang
          </button>
        </div>
      );
    }

    return (
      <>
        <div className="segmented" role="radiogroup" aria-label="Profil nilai">
          <div className="seg-knob" style={{ transform: `translateX(${Math.max(0, presetIndex) * 100}%)` }} />
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={config.preset === p.id}
              disabled={isLocked}
              className={config.preset === p.id ? 'active' : ''}
              onClick={() => persistConfig({ ...config, preset: p.id })}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div>
          <div className="section-label">Mata Kuliah</div>
          <div className="group">
            {courses.map((c) => {
              const mkDone = c.courseDone || !!draft.completed[c.optionValue];
              const activeDots = c.lecturers
                .map((l) => resolveLecturerTone(draft, c.optionValue, l, config.rememberLecturers))
                .filter((t): t is Exclude<LecturerTone, 'default'> => t !== 'default');
              const activeLecturers = c.lecturers.filter(
                (l) => resolveLecturerTone(draft, c.optionValue, l, config.rememberLecturers) !== 'skip',
              );
              const doneLecturers = activeLecturers.filter(
                (l) => l.done || !!draft.completed[lecturerKey(c.optionValue, l.name)],
              ).length;
              const targetCount = 1 + activeLecturers.length;
              const doneCount = (mkDone ? 1 : 0) + doneLecturers;
              const isAct = activeCourseOpt === c.optionValue && phase === 'running';

              const courseSkipped = draft.tones[c.optionValue] === 'skip';
              let statusText = 'Belum';
              let statusClass = '';
              if (isAct) {
                statusText = 'Mengisi...';
                statusClass = 'running';
              } else if (courseSkipped) {
                statusText = 'Dilewati';
                statusClass = '';
              } else if (mkDone && doneCount >= targetCount) {
                statusText = 'Selesai';
                statusClass = 'done';
              } else if (doneCount > 0) {
                statusText = `${doneCount}/${targetCount}`;
                statusClass = 'running';
              }

              return (
                <button
                  key={c.optionValue}
                  type="button"
                  className="row"
                  disabled={isLocked}
                  onClick={() => openCourseSheet(c)}
                >
                  <div className="row-main">
                    <div className="row-title">{c.name}</div>
                    <div className="row-sub tnum">
                      <span>
                        {c.code} · {c.lecturers.length} dosen
                      </span>
                      {activeDots.length > 0 && (
                        <span className="dots">
                          {activeDots.map((t, i) => (
                            <i key={`${c.optionValue}-d-${i}`} className={`dot ${t}`} />
                          ))}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="row-trail">
                    <span className={`status tnum ${statusClass}`}>{statusText}</span>
                    <IconChevron />
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {skippedPending.length > 0 && fullQueue.length === 0 && (
          <div>
            <div className="section-label">Diisi Manual</div>
            <div className="group">
              {skippedPending.map((item) => (
                <button
                  key={lecturerKey(item.course.optionValue, item.lecturerName)}
                  type="button"
                  className="row"
                  disabled={isLocked}
                  onClick={() => handleOpenSkipped(item.course, item.lecturerName)}
                >
                  <div className="row-main">
                    <div className="row-title">{item.lecturerName}</div>
                    <div className="row-sub">{item.course.name}</div>
                  </div>
                  <div className="row-trail">
                    <span className="status running">Buka</span>
                    <IconChevron />
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </>
    );
  };

  const renderDock = () => {
    if (wrongPage || phase === 'halted_auth' || phase === 'halted_error' || phase === 'scanning' || courses.length === 0) {
      return null;
    }
    if (phase === 'running') {
      return (
        <div className="dock-wrap">
          <div className="dock">
            <button type="button" className="primary-btn" disabled={pausing} onClick={pauseRun}>
              <IconPause />
              <span className="tnum">{pausing ? 'Menjeda...' : `Jeda (${progress.current}/${progress.total})`}</span>
            </button>
          </div>
        </div>
      );
    }
    if (phase === 'paused') {
      return (
        <div className="dock-wrap">
          <div className="dock">
            <button type="button" className="primary-btn" onClick={() => startRun(queue.length === 0)}>
              <IconPlay />
              <span className="tnum">Lanjutkan ({runTarget.length})</span>
            </button>
          </div>
        </div>
      );
    }
    if (fullQueue.length === 0) {
      return (
        <div className="dock-wrap">
          <div className="dock">
            <button type="button" className="primary-btn" disabled>
              <IconCheck />
              <span>Selesai</span>
            </button>
          </div>
        </div>
      );
    }
    return (
      <div className="dock-wrap">
        <div className="dock">
          <button type="button" className="primary-btn" onClick={() => openOverlay('confirm')}>
            <IconPlay />
            <span className="tnum">{queue.length > 0 ? `Start (${queue.length})` : `Lanjutkan (${fullQueue.length})`}</span>
          </button>
        </div>
      </div>
    );
  };

  const renderInspectorBody = () => {
    if (!inspCourse) return null;
    if (inspDetailKey) {
      const isLect = inspDetailKey.includes('::');
      const lectName = isLect ? inspDetailKey.split('::').slice(1).join('::') : undefined;
      const lectRef = isLect ? inspCourse.lecturers.find((l) => l.name === lectName) : undefined;
      const tone: LecturerTone =
        isLect && lectRef ? resolveLecturerTone(draft, inspCourse.optionValue, lectRef, config.rememberLecturers) : 'default';
      const comment = draft.comments[inspDetailKey] ?? '';
      const badChars = !isAsciiSafe(comment);
      const qList = previewForm?.questions ?? [];
      const currentScores = qList.length
        ? resolveScores(qList, {
            preset: config.preset,
            tone: isLect ? tone : 'default',
            mk10Value: config.mk10Value,
            seed: config.seed,
            overrides: draft.overrides[inspDetailKey],
          })
        : {};
      const suggestedTone =
        isLect && draft.overrides[inspDetailKey] ? suggestCommentTone(draft.overrides[inspDetailKey]) : tone;
      const maxLen = previewForm?.commentMaxLength ?? MAX_COMMENT_LENGTH;

      return (
        <>
          <div>
            <div className="section-label">Komentar</div>
            <div className="group">
              <textarea
                className="textarea"
                maxLength={maxLen}
                placeholder="Kosongkan untuk dibuat otomatis saat Start."
                value={comment}
                onChange={(e) => {
                  persistDraft({
                    ...draft,
                    comments: { ...draft.comments, [inspDetailKey]: e.target.value },
                  });
                }}
              />
              <div className="char-foot">
                {badChars && (
                  <button
                    type="button"
                    className="text-btn warn-txt"
                    style={{ marginRight: 'auto', fontSize: 11.5 }}
                    onClick={() =>
                      persistDraft({
                        ...draft,
                        comments: { ...draft.comments, [inspDetailKey]: sanitizeComment(comment, maxLen) },
                      })
                    }
                  >
                    Rapikan karakter
                  </button>
                )}
                <span className="tnum">
                  {comment.length} / {maxLen}
                </span>
              </div>
            </div>
            {isLect && suggestedTone !== tone && comment.length > 0 && (
              <button
                type="button"
                className="dlg-link"
                onClick={() => {
                  const idx = inspCourse.lecturers.findIndex((l) => l.name === lectName);
                  persistDraft({
                    ...draft,
                    comments: {
                      ...draft.comments,
                      [inspDetailKey]: generateComment({
                        lang: config.lang,
                        tone: suggestedTone === 'skip' ? 'default' : suggestedTone,
                        courseName: inspCourse.name,
                        lecturerName: lectName,
                        index: Math.max(0, idx),
                        customComments: config.customComments,
                      }),
                    },
                  });
                }}
              >
                Sesuaikan nada komentar ke{' '}
                {suggestedTone === 'bad' ? 'evaluatif' : suggestedTone === 'fav' ? 'apresiatif' : 'netral'}
              </button>
            )}
          </div>

          <div>
            <div className="section-label">Pertanyaan</div>
            <div className="group">
              {previewLoading && (
                <div className="row static">
                  <span className="row-sub">Membaca form SIAKAD...</span>
                </div>
              )}
              {!previewLoading && qList.length === 0 && (
                <div className="row static">
                  <span className="row-sub">{previewNote ?? 'Mengikuti profil global saat Start.'}</span>
                </div>
              )}
              {qList.map((q) => {
                const chosen = currentScores[q.name];
                const optLabel = q.options.find((o) => Number(o.value) === chosen)?.label ?? '';
                return (
                  <div key={q.name} className="q-row">
                    <div className="q-head">
                      <small>{q.name}</small>
                      {q.text}
                    </div>
                    <div className="q-pills">
                      {q.options.map((opt) => {
                        const n = Number(opt.value);
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            className={`q-pill ${chosen === n ? 'active' : ''}`}
                            onClick={() => {
                              const prev = draft.overrides[inspDetailKey] ?? {};
                              persistDraft({
                                ...draft,
                                overrides: {
                                  ...draft.overrides,
                                  [inspDetailKey]: { ...prev, [q.name]: n },
                                },
                              });
                            }}
                          >
                            {opt.value}
                          </button>
                        );
                      })}
                    </div>
                    <div className="q-opt-label">{optLabel}</div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      );
    }

    return (
      <>
        <div>
          <div className="section-label">Dosen</div>
          <div className="group">
            {inspCourse.lecturers.map((lec) => {
              const key = lecturerKey(inspCourse.optionValue, lec.name);
              const tone = resolveLecturerTone(draft, inspCourse.optionValue, lec, config.rememberLecturers);
              return (
                <div key={key} className="lec-row">
                  <div className="lec-top">
                    <div className="lec-name">{lec.name}</div>
                    {tone !== 'skip' && (
                      <button
                        type="button"
                        className="text-btn"
                        style={{ fontSize: 12 }}
                        onClick={() => openCourseDetail(inspCourse, key)}
                      >
                        Detail
                      </button>
                    )}
                  </div>
                  <div className="tone-seg" role="radiogroup" aria-label={lec.name}>
                    {TONES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        role="radio"
                        aria-checked={tone === t.id}
                        className={tone === t.id ? `active ${t.id === 'default' ? '' : t.id}` : ''}
                        onClick={() => updateLecturerTone(inspCourse, lec.name, lec.nip, t.id)}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div>
          <div className="section-label">Mata Kuliah</div>
          <div className="group">
            <button type="button" className="row" onClick={() => openCourseDetail(inspCourse, inspCourse.optionValue)}>
              <div className="row-main">
                <div className="row-title">{inspCourse.code} · Kuesioner MK</div>
              </div>
              <div className="row-trail">
                <span className="status">
                  {draft.overrides[inspCourse.optionValue] || draft.comments[inspCourse.optionValue] ? 'Diatur' : 'Ikut'}
                </span>
                <IconChevron />
              </div>
            </button>
            <div className="row static">
              <div className="row-main"><div className="row-title">Lewati mata kuliah ini</div></div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={draft.tones[inspCourse.optionValue] === 'skip'}
                  onChange={(e) => {
                    const nextTones = { ...draft.tones };
                    if (e.target.checked) nextTones[inspCourse.optionValue] = 'skip';
                    else delete nextTones[inspCourse.optionValue];
                    persistDraft({ ...draft, tones: nextTones });
                  }}
                />
                <span />
              </label>
            </div>
          </div>
        </div>
      </>
    );
  };

  return (
    <div className="app">
      <svg width="0" height="0" style={{ position: 'absolute', pointerEvents: 'none' }} aria-hidden="true">
        <defs>
          <filter id="lg-refract-dock" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feImage href={bevelUrl} result="dispMap" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" />
            <feDisplacementMap in="SourceGraphic" in2="dispMap" scale="8" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>

      <header className="header">
        <div>
          <h1 className="title">IPD AutoWriter</h1>
          <p className="subtitle tnum">{subtitle}</p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className={`icon-btn ${phase === 'scanning' ? 'spinning' : ''}`}
            aria-label="Pindai ulang"
            disabled={isLocked}
            onClick={() => scanTab()}
          >
            <IconRefresh />
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label="Pengaturan"
            disabled={isLocked}
            onClick={() => openOverlay('settings')}
          >
            <IconMore />
          </button>
        </div>
      </header>

      <main className="scroll">{renderMainBody()}</main>

      {renderDock()}

      <div className={`scrim ${overlay !== 'none' ? 'open' : ''}`} onClick={closeOverlays} />

      <div className="dialog-wrap">
        <div
          className={`dialog ${overlay === 'confirm' ? 'open' : ''}`}
          role="alertdialog"
          aria-modal={overlay === 'confirm'}
          aria-hidden={overlay !== 'confirm'}
          inert={overlay !== 'confirm'}
        >
          <h3 className="tnum">Kirim {runTarget.length} kuesioner?</h3>
          <p>
            Profil {PRESETS.find((p) => p.id === config.preset)?.label} · Komentar{' '}
            {config.lang === 'id' ? 'Indonesia' : 'English'}
          </p>
          {(summary.fav > 0 || summary.bad > 0 || summary.skip > 0) && (
            <div className="dlg-tags">
              {summary.fav > 0 && <span className="fav">{summary.fav} terbaik</span>}
              {summary.bad > 0 && <span className="bad">{summary.bad} kurang</span>}
              {summary.skip > 0 && <span className="skip">{summary.skip} dilewati</span>}
            </div>
          )}
          <button type="button" className="dlg-link" onClick={() => setOverlay('dryrun')}>
            Lihat ringkasan
          </button>
          <div className="dlg-note">Data yang dikirim ke SIAKAD tidak dapat diubah.</div>
          <div className="dlg-actions">
            <button type="button" className="d-btn" onClick={closeOverlays}>
              Batal
            </button>
            <button type="button" className="d-btn primary" onClick={() => startRun(queue.length === 0)}>
              Kirim
            </button>
          </div>
        </div>
      </div>

      <section
        className={`sheet ${overlay === 'dryrun' ? 'open' : ''}`}
        role="dialog"
        aria-modal={overlay === 'dryrun'}
        aria-hidden={overlay !== 'dryrun'}
        aria-label="Ringkasan antrean"
        inert={overlay !== 'dryrun'}
      >
        <div className="grabber" />
        <div className="sheet-head">
          <button type="button" className="text-btn" onClick={() => setOverlay('confirm')}>
            Kembali
          </button>
          <h2>Ringkasan</h2>
          <button type="button" className="text-btn bold" onClick={() => startRun(queue.length === 0)}>
            Kirim
          </button>
        </div>
        <div className="sheet-body">
          <div className="group">
            {runTarget.map((item) => {
              const c = courses.find((x) => x.optionValue === item.courseOption);
              const l = c?.lecturers.find((x) => x.name === item.lecturerName);
              const t =
                item.kind === 'lecturer' && l
                  ? resolveLecturerTone(draft, item.courseOption, l, config.rememberLecturers)
                  : 'default';
              const custom = !!draft.comments[item.key] || !!draft.overrides[item.key];
              return (
                <div key={item.key} className="row static">
                  <div className="row-main">
                    <div className="row-title">{item.label}</div>
                    <div className="row-sub">{item.kind === 'course' ? 'Mata kuliah' : 'Dosen'}</div>
                  </div>
                  <div className="row-trail">
                    <span
                      className={`status ${t === 'fav' ? 'done' : ''}`}
                      style={t === 'bad' ? { color: 'var(--bad)' } : undefined}
                    >
                      {t === 'fav' ? 'Terbaik' : t === 'bad' ? 'Kurang' : custom ? 'Diatur' : 'Otomatis'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section
        className={`sheet ${overlay === 'inspector' ? 'open' : ''}`}
        role="dialog"
        aria-modal={overlay === 'inspector'}
        aria-hidden={overlay !== 'inspector'}
        aria-label="Detail mata kuliah"
        inert={overlay !== 'inspector'}
      >
        <div className="grabber" />
        <div className="sheet-head">
          <button
            type="button"
            className="text-btn"
            onClick={() => {
              if (inspDetailKey) {
                setInspDetailKey(null);
                setPreviewForm(null);
                setPreviewNote(null);
              } else {
                closeOverlays();
              }
            }}
          >
            {inspDetailKey ? 'Kembali' : 'Tutup'}
          </button>
          <h2>
            {inspDetailKey
              ? inspDetailKey.includes('::')
                ? inspDetailKey.split('::').slice(1).join('::')
                : inspCourse?.code
              : inspCourse?.name}
          </h2>
          <button type="button" className="text-btn bold" onClick={closeOverlays}>
            Selesai
          </button>
        </div>
        <div className="sheet-body">{renderInspectorBody()}</div>
      </section>

      <section
        className={`sheet ${overlay === 'settings' ? 'open' : ''}`}
        role="dialog"
        aria-modal={overlay === 'settings'}
        aria-hidden={overlay !== 'settings'}
        aria-label="Pengaturan"
        inert={overlay !== 'settings'}
      >
        <div className="grabber" />
        <div className="sheet-head">
          <span style={{ width: 48 }} />
          <h2>Pengaturan</h2>
          <button type="button" className="text-btn bold" onClick={closeOverlays}>
            Selesai
          </button>
        </div>
        <div className="sheet-body">
          <div className="group">
            <div className="row static">
              <div className="row-main"><div className="row-title">Bahasa komentar</div></div>
              <select
                className="select-inline"
                value={config.lang}
                onChange={(e) => persistConfig({ ...config, lang: e.target.value as 'id' | 'en' })}
              >
                <option value="id">Indonesia</option>
                <option value="en">English</option>
              </select>
            </div>
            <div className="row static">
              <div className="row-main"><div className="row-title">Jumlah tes (MK10)</div></div>
              <select
                className="select-inline"
                value={config.mk10Value}
                onChange={(e) => persistConfig({ ...config, mk10Value: Number(e.target.value) })}
              >
                <option value={1}>1 kali</option>
                <option value={2}>2 kali</option>
                <option value={3}>3 kali</option>
                <option value={4}>&gt; 3 kali</option>
              </select>
            </div>
            <div className="row static">
              <div className="row-main"><div className="row-title">Target pengiriman</div></div>
              <select
                className="select-inline"
                value={config.targetMode}
                onChange={(e) => persistConfig({ ...config, targetMode: e.target.value as UserConfig['targetMode'] })}
              >
                <option value="all">Semua</option>
                <option value="course">Mata kuliah saja</option>
                <option value="lecturer">Dosen saja</option>
              </select>
            </div>
            <div className="row static">
              <div className="row-main"><div className="row-title">Kecepatan</div></div>
              <select
                className="select-inline"
                value={config.speed}
                onChange={(e) => persistConfig({ ...config, speed: e.target.value as UserConfig['speed'] })}
              >
                <option value="fast">Cepat</option>
                <option value="normal">Normal</option>
                <option value="calm">Santai</option>
              </select>
            </div>
            <div className="row static">
              <div className="row-main"><div className="row-title">Tampilan</div></div>
              <select
                className="select-inline"
                value={config.theme}
                onChange={(e) => persistConfig({ ...config, theme: e.target.value as UserConfig['theme'] })}
              >
                <option value="auto">Otomatis</option>
                <option value="light">Terang</option>
                <option value="dark">Gelap</option>
              </select>
            </div>
          </div>

          <div className="group">
            <div className="row static">
              <div className="row-main"><div className="row-title">Uji 1 mata kuliah dulu</div></div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={config.canary}
                  onChange={(e) => persistConfig({ ...config, canary: e.target.checked })}
                />
                <span />
              </label>
            </div>
            <div className="row static">
              <div className="row-main"><div className="row-title">Ingat label dosen</div></div>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={config.rememberLecturers}
                  onChange={(e) => persistConfig({ ...config, rememberLecturers: e.target.checked })}
                />
                <span />
              </label>
            </div>
          </div>

          <div>
            <div className="section-label">Template komentar pribadi</div>
            <div className="group">
              <textarea
                className="textarea"
                placeholder="Satu kalimat per baris. Token tersedia: {mk}, {dosen}"
                value={customPoolText}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomPoolText(val);
                  persistConfig({
                    ...config,
                    customComments: val.split('\n').map((s) => s.trim()).filter(Boolean),
                  });
                }}
              />
            </div>
          </div>

          <div className="group">
            <button type="button" className="row" disabled={!courses.length} onClick={syncLive}>
              <div className="row-main"><div className="row-title">Cek status live</div></div>
            </button>
            <button type="button" className="row" onClick={handleExport}>
              <div className="row-main"><div className="row-title">Ekspor preset JSON</div></div>
            </button>
            <button type="button" className="row" onClick={() => importInputRef.current?.click()}>
              <div className="row-main"><div className="row-title">Impor preset JSON</div></div>
            </button>
            <button type="button" className="row" onClick={handleCopyDiagnostics}>
              <div className="row-main"><div className="row-title">Salin diagnostik</div></div>
            </button>
            <button
              type="button"
              className="row"
              onClick={() => {
                if (context) {
                  clearDraft(context).catch(() => {
                    showToast('Gagal menghapus draft lokal.');
                  });
                }
                setDraft(emptyDraft());
                closeOverlays();
                showToast('Draft lokal dihapus.');
              }}
            >
              <div className="row-main"><div className="row-title" style={{ color: 'var(--bad)' }}>Hapus draft lokal</div></div>
            </button>
          </div>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImport(file);
              e.target.value = '';
            }}
          />
        </div>
      </section>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
