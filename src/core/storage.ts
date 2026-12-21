import {
  DEFAULT_CONFIG,
  emptyDraft,
  type AccountContext,
  type CourseDraft,
  type LecturerTone,
  type UserConfig,
} from '../adapters/siakad/types';

export const SCHEMA_VERSION = 1;

const CONFIG_KEY = 'ipd:config';
const MEMORY_KEY = 'ipd:lecturer-memory';

export function draftStorageKey(ctx: AccountContext): string {
  return `ipd:draft:${ctx.nrp}:${ctx.programCode}:${ctx.year}-${ctx.semesterTerm}`;
}

export interface StorageBackend {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

const chromeStorage: StorageBackend = {
  async get(key) {
    const data = await chrome.storage.local.get(key);
    return data[key];
  },
  async set(key, value) {
    await chrome.storage.local.set({ [key]: value });
  },
  async remove(key) {
    await chrome.storage.local.remove(key);
  },
};

export async function loadConfig(store: StorageBackend = chromeStorage): Promise<UserConfig> {
  const raw = (await store.get(CONFIG_KEY)) as Partial<UserConfig> | undefined;
  return raw ? { ...DEFAULT_CONFIG, ...raw } : { ...DEFAULT_CONFIG };
}

export async function saveConfig(config: UserConfig, store: StorageBackend = chromeStorage): Promise<void> {
  await store.set(CONFIG_KEY, { ...config, schemaVersion: SCHEMA_VERSION });
}

export async function loadDraft(
  ctx: AccountContext,
  rememberLecturers = true,
  store: StorageBackend = chromeStorage,
): Promise<CourseDraft> {
  const raw = (await store.get(draftStorageKey(ctx))) as Partial<CourseDraft> | undefined;
  const memory = rememberLecturers
    ? ((await store.get(MEMORY_KEY)) as Record<string, LecturerTone> | undefined) ?? {}
    : {};
  return {
    ...emptyDraft(),
    ...(raw ?? {}),
    lecturerMemory: { ...memory, ...(raw?.lecturerMemory ?? {}) },
  };
}

export async function saveDraft(
  ctx: AccountContext,
  draft: CourseDraft,
  rememberLecturers: boolean,
  store: StorageBackend = chromeStorage,
): Promise<void> {
  await store.set(draftStorageKey(ctx), { ...draft, schemaVersion: SCHEMA_VERSION });
  if (rememberLecturers) {
    await store.set(MEMORY_KEY, draft.lecturerMemory);
  }
}

export async function clearDraft(ctx: AccountContext, store: StorageBackend = chromeStorage): Promise<void> {
  await store.remove(draftStorageKey(ctx));
  await store.remove(MEMORY_KEY);
}

export function exportPresetJson(config: UserConfig): string {
  const payload = {
    schemaVersion: SCHEMA_VERSION,
    preset: config.preset,
    lang: config.lang,
    mk10Value: config.mk10Value,
    speed: config.speed,
    targetMode: config.targetMode,
    canary: config.canary,
    rememberLecturers: config.rememberLecturers,
    seed: config.seed,
    customComments: config.customComments,
  };
  return JSON.stringify(payload, null, 2);
}

export function parsePresetJson(raw: string): Partial<UserConfig> {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const out: Partial<UserConfig> = {};
  if (parsed.preset === 'excellent' || parsed.preset === 'realistic' || parsed.preset === 'balanced') {
    out.preset = parsed.preset;
  }
  if (parsed.lang === 'id' || parsed.lang === 'en') out.lang = parsed.lang;
  if (typeof parsed.mk10Value === 'number' && parsed.mk10Value >= 1 && parsed.mk10Value <= 4) {
    out.mk10Value = Math.round(parsed.mk10Value);
  }
  if (parsed.speed === 'fast' || parsed.speed === 'normal' || parsed.speed === 'calm') out.speed = parsed.speed;
  if (parsed.targetMode === 'all' || parsed.targetMode === 'course' || parsed.targetMode === 'lecturer') {
    out.targetMode = parsed.targetMode;
  }
  if (typeof parsed.canary === 'boolean') out.canary = parsed.canary;
  if (typeof parsed.rememberLecturers === 'boolean') out.rememberLecturers = parsed.rememberLecturers;
  if (typeof parsed.seed === 'number' && Number.isFinite(parsed.seed)) out.seed = Math.round(parsed.seed);
  if (Array.isArray(parsed.customComments)) {
    out.customComments = parsed.customComments.filter((s): s is string => typeof s === 'string');
  }
  return out;
}

function redactErrorText(msg: string | null | undefined): string | null {
  if (!msg) return null;
  return msg
    .replace(/\b\d{6,}\b/g, '[ID]')
    .replace(/\[[^\]]+\]/g, '[REDACTED]')
    .replace(/"[^"]*"/g, '"[TEXT]"')
    .slice(0, 200);
}

export function buildSanitizedDiagnostics(input: {
  extensionVersion: string;
  programLevel: string;
  courseCount: number;
  questionCounts: number[];
  lastError?: string | null;
}): string {
  // Never include NRP, student name, NIP, lecturer names, comments, or cookies.
  return JSON.stringify(
    {
      extension: `ipd-its-autowriter/${input.extensionVersion}`,
      programLevel: input.programLevel,
      courseCount: input.courseCount,
      questionCounts: input.questionCounts,
      lastError: redactErrorText(input.lastError),
    },
    null,
    2,
  );
}
