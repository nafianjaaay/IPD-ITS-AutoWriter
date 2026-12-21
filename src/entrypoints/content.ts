import { defineContentScript } from 'wxt/sandbox';
import { createSiakadAdapter, scanCurrentPage, SIAKAD_MK_URL } from '../adapters/siakad/client';
import { buildQueue, runQueue, syncLiveStatuses } from '../core/runner';
import { loadDraft, saveDraft } from '../core/storage';
import type { AccountContext, Course, CourseDraft, ParsedForm, QueueItem, UserConfig } from '../adapters/siakad/types';

export type ContentRequest =
  | { type: 'IPD_STATUS' }
  | { type: 'IPD_SCAN' }
  | { type: 'IPD_SYNC_STATUS'; context: AccountContext; courses: Course[]; config: UserConfig }
  | { type: 'IPD_PREVIEW_COURSE'; context: AccountContext; course: Course }
  | { type: 'IPD_PREVIEW_LECTURER'; context: AccountContext; course: Course; lecturerName: string }
  | { type: 'IPD_START'; context: AccountContext; courses: Course[]; config: UserConfig; draft: CourseDraft; ignoreCanary?: boolean }
  | { type: 'IPD_PAUSE' }
  | { type: 'IPD_OPEN_LECTURER'; context: AccountContext; course: Course; lecturerName: string };

let activeRun = false;
let pauseFlag = false;
let activeProgress: { index: number; total: number; courseOption: string; label: string } | null = null;
let sleepAbort: AbortController | null = null;

let hudHost: HTMLDivElement | null = null;
let hudTitle: HTMLDivElement | null = null;
let hudSub: HTMLDivElement | null = null;
let hudArc: SVGCircleElement | null = null;

function interruptibleSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const ctrl = new AbortController();
    sleepAbort = ctrl;
    const timer = window.setTimeout(() => {
      if (sleepAbort === ctrl) sleepAbort = null;
      resolve();
    }, ms);
    ctrl.signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        if (sleepAbort === ctrl) sleepAbort = null;
        resolve();
      },
      { once: true },
    );
  });
}

function requestPause() {
  pauseFlag = true;
  sleepAbort?.abort();
  if (hudSub) hudSub.textContent = 'Menjeda...';
}

function blockPageKeys(e: KeyboardEvent) {
  if (!activeRun) return;
  const target = e.target as Node | null;
  if (hudHost && target && hudHost.contains(target)) return;
  if (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    e.stopPropagation();
  }
}

function ensureHud() {
  if (hudHost) return;
  hudHost = document.createElement('div');
  hudHost.id = 'ipd-autowriter-hud';
  const shadow = hudHost.attachShadow({ mode: 'open' });

  shadow.innerHTML = `
    <style>
      .shield {
        position: fixed;
        inset: 0;
        background: rgba(255, 255, 255, 0.08);
        z-index: 2147483640;
      }
      .wrap {
        position: fixed;
        bottom: 24px;
        left: 50%;
        transform: translateX(-50%);
        z-index: 2147483645;
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
      }
      .pill {
        display: flex;
        align-items: center;
        gap: 12px;
        min-width: 260px;
        max-width: 400px;
        padding: 8px 10px 8px 12px;
        border-radius: 9999px;
        color: #141824;
        background: rgba(255, 255, 255, 0.72);
        -webkit-backdrop-filter: blur(20px) saturate(190%);
        backdrop-filter: blur(20px) saturate(190%);
        box-shadow:
          inset 0 1px 0.5px rgba(255, 255, 255, 0.92),
          inset 0 -0.75px 0.5px rgba(0, 0, 0, 0.08),
          inset 0 0 0 0.5px rgba(255, 255, 255, 0.7),
          0 14px 34px rgba(15, 23, 42, 0.16),
          0 2px 6px rgba(15, 23, 42, 0.06);
      }
      .text { flex: 1; min-width: 0; }
      .title {
        font-size: 12.5px;
        font-weight: 600;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .sub {
        font-size: 11px;
        color: rgba(20, 24, 36, 0.58);
        font-variant-numeric: tabular-nums;
      }
      button {
        width: 28px;
        height: 28px;
        border-radius: 50%;
        border: 0;
        background: rgba(15, 23, 42, 0.09);
        color: #141824;
        display: grid;
        place-items: center;
        cursor: pointer;
        flex-shrink: 0;
      }
      button:hover { background: rgba(15, 23, 42, 0.16); }
      button:focus-visible { outline: 2px solid #0A4D9C; outline-offset: 2px; }
    </style>
    <div class="shield"></div>
    <div class="wrap" role="status" aria-live="polite">
      <div class="pill">
        <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="rgba(10,77,156,0.18)" stroke-width="2.6" />
          <circle id="arc" cx="12" cy="12" r="9" fill="none" stroke="#0A4D9C" stroke-width="2.6"
            stroke-linecap="round" stroke-dasharray="56.55" stroke-dashoffset="56.55"
            transform="rotate(-90 12 12)" style="transition: stroke-dashoffset 280ms ease;" />
        </svg>
        <div class="text">
          <div class="title" id="title"></div>
          <div class="sub" id="sub"></div>
        </div>
        <button id="pause" type="button" aria-label="Jeda">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" rx="1" />
            <rect x="14" y="4" width="4" height="16" rx="1" />
          </svg>
        </button>
      </div>
    </div>
  `;

  hudTitle = shadow.querySelector('#title');
  hudSub = shadow.querySelector('#sub');
  hudArc = shadow.querySelector('#arc');
  shadow.querySelector('#pause')?.addEventListener('click', requestPause);
  window.addEventListener('keydown', blockPageKeys, true);
  document.documentElement.appendChild(hudHost);
}

function updateHud(label: string, current: number, total: number) {
  ensureHud();
  if (hudTitle) hudTitle.textContent = label;
  if (hudSub) hudSub.textContent = `${current} dari ${total}`;
  if (hudArc) hudArc.style.strokeDashoffset = String(56.55 * (1 - current / Math.max(total, 1)));
}

function removeHud() {
  window.removeEventListener('keydown', blockPageKeys, true);
  hudHost?.remove();
  hudHost = null;
  hudTitle = null;
  hudSub = null;
  hudArc = null;
}

export default defineContentScript({
  matches: ['https://akademik.its.ac.id/*'],
  main(ctx) {
    const onMessage = (
      msg: ContentRequest,
      _sender: chrome.runtime.MessageSender,
      sendResponse: (res: unknown) => void,
    ) => {
      if (!msg?.type?.startsWith('IPD_')) return false;

      (async () => {
        if (msg.type === 'IPD_STATUS') {
          return { ok: true, activeRun, progress: activeProgress };
        }

        if (msg.type === 'IPD_PAUSE') {
          requestPause();
          return { ok: true };
        }

        if (msg.type === 'IPD_SCAN') {
          const live = await scanCurrentPage(document.documentElement.outerHTML);
          return { ok: true, ...live };
        }

        // Prevent PHP session mk_kuesioner collisions while runQueue is active.
        if (activeRun) {
          return { ok: false, error: 'Otomasi sedang berjalan. Jeda terlebih dahulu.' };
        }

        if (msg.type === 'IPD_PREVIEW_COURSE') {
          const adapter = createSiakadAdapter(msg.context);
          const form: ParsedForm = await adapter.openCourse(msg.course);
          return { ok: true, form };
        }

        if (msg.type === 'IPD_PREVIEW_LECTURER') {
          const adapter = createSiakadAdapter(msg.context);
          const coursePage = await adapter.openCourse(msg.course);
          if (!coursePage.alreadyFilled) {
            return { ok: false, error: 'Kuesioner mata kuliah harus terisi lebih dulu.' };
          }
          const refs = await adapter.listLecturers(msg.course, coursePage);
          const match = refs.find((r) => r.name === msg.lecturerName);
          if (!match?.url) return { ok: false, error: 'Form dosen tidak tersedia atau sudah terisi.' };
          const form = await adapter.openLecturer(match.url);
          return { ok: true, form };
        }

        if (msg.type === 'IPD_OPEN_LECTURER') {
          const adapter = createSiakadAdapter(msg.context);
          const coursePage = await adapter.openCourse(msg.course);
          if (!coursePage.alreadyFilled) {
            return { ok: false, error: `Kuesioner mata kuliah ${msg.course.code} belum terisi.` };
          }
          const refs = await adapter.listLecturers(msg.course, coursePage);
          const match = refs.find((r) => r.name === msg.lecturerName);
          if (!match?.url) {
            return { ok: false, error: 'Tautan form dosen tidak tersedia atau sudah terisi.' };
          }
          window.location.href = new URL(match.url, SIAKAD_MK_URL).toString();
          return { ok: true };
        }

        if (msg.type === 'IPD_SYNC_STATUS') {
          const adapter = createSiakadAdapter(msg.context);
          activeRun = true;
          pauseFlag = false;
          updateHud('Memeriksa status...', 1, Math.max(msg.courses.length, 1));
          try {
            const result = await syncLiveStatuses({
              courses: msg.courses,
              adapter,
              sleep: interruptibleSleep,
              shouldPause: () => pauseFlag,
              onProgress: (index, total, label) => {
                activeProgress = { index, total, courseOption: '', label };
                updateHud(label, index, total);
                chrome.runtime.sendMessage({ type: 'IPD_PROGRESS', index, total, item: { label, courseOption: '' } }).catch(() => {});
              },
            });
            if (result.completedKeys.length) {
              const latestDraft = await loadDraft(msg.context, msg.config.rememberLecturers);
              const nextCompleted = { ...latestDraft.completed };
              for (const k of result.completedKeys) nextCompleted[k] = true;
              await saveDraft(msg.context, { ...latestDraft, completed: nextCompleted }, msg.config.rememberLecturers);
            }
            return { ok: true, ...result };
          } finally {
            activeRun = false;
            activeProgress = null;
            sleepAbort = null;
            removeHud();
          }
        }

        if (msg.type === 'IPD_START') {
          const adapter = createSiakadAdapter(msg.context);
          const canary = msg.ignoreCanary ? false : msg.config.canary;
          const queue = buildQueue(msg.courses, msg.draft, canary, msg.config.rememberLecturers, msg.config.targetMode);
          if (!queue.length) return { ok: true, phase: 'completed', completedCount: 0 };

          activeRun = true;
          pauseFlag = false;
          let latestDraft: CourseDraft = await loadDraft(msg.context, msg.config.rememberLecturers);
          latestDraft = {
            ...msg.draft,
            completed: { ...latestDraft.completed, ...msg.draft.completed },
          };

          updateHud(queue[0].label, 1, queue.length);
          try {
            const result = await runQueue({
              courses: msg.courses,
              queue,
              config: msg.config,
              draft: latestDraft,
              adapter,
              sleep: interruptibleSleep,
              shouldPause: () => pauseFlag,
              onProgress: (index, total, item: QueueItem) => {
                activeProgress = { index, total, courseOption: item.courseOption, label: item.label };
                updateHud(item.label, index, total);
                chrome.runtime.sendMessage({ type: 'IPD_PROGRESS', index, total, item }).catch(() => {});
              },
              onCompleteItem: async (item: QueueItem) => {
                latestDraft = {
                  ...latestDraft,
                  completed: { ...latestDraft.completed, [item.key]: true },
                };
                // Persist directly from content script so closing Side Panel never loses progress.
                await saveDraft(msg.context, latestDraft, msg.config.rememberLecturers);
                chrome.runtime.sendMessage({ type: 'IPD_ITEM_DONE', item }).catch(() => {});
              },
            });
            return { ok: true, ...result };
          } finally {
            activeRun = false;
            activeProgress = null;
            sleepAbort = null;
            removeHud();
          }
        }

        return { ok: false, error: 'Perintah tidak dikenal.' };
      })()
        .then(sendResponse)
        .catch((err) => {
          removeHud();
          sendResponse({
            ok: false,
            errorName: err instanceof Error ? err.name : 'Error',
            error: err instanceof Error ? err.message : 'Gagal menghubungi SIAKAD.',
          });
        });

      return true;
    };

    chrome.runtime.onMessage.addListener(onMessage);
    ctx.onInvalidated(() => {
      chrome.runtime.onMessage.removeListener(onMessage);
      requestPause();
      activeRun = false;
      removeHud();
    });
  },
});
