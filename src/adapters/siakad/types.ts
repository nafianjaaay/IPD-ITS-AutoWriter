export type Preset = 'excellent' | 'realistic' | 'balanced';
export type LecturerTone = 'default' | 'fav' | 'bad' | 'skip';
export type CommentLang = 'id' | 'en';
export type SpeedPreset = 'fast' | 'normal' | 'calm';
export type ThemeMode = 'auto' | 'light' | 'dark';
export type TargetMode = 'all' | 'course' | 'lecturer';

export type AuthState = 'ok' | 'sso_expired' | 'verification_required' | 'wrong_page';

export type RunnerPhase =
  | 'idle'
  | 'scanning'
  | 'running'
  | 'paused'
  | 'completed'
  | 'halted_auth'
  | 'halted_error';

export interface AccountContext {
  nrp: string;
  name: string;
  role: string;
  faculty: string;
  program: string;
  programCode: string;
  semesterTerm: string;
  year: string;
  periodLabel: string;
}

export interface QuestionOption {
  value: string;
  label: string;
}

export interface FormQuestion {
  name: string;
  text: string;
  options: QuestionOption[];
  factual: boolean;
}

export interface LecturerRef {
  name: string;
  nip?: string;
  url?: string | null;
  done: boolean;
}

export interface Course {
  optionValue: string;
  code: string;
  name: string;
  classCode: string;
  courseDone: boolean;
  lecturers: LecturerRef[];
}

export interface ParsedForm {
  kind: 'course' | 'lecturer';
  heading: string;
  questions: FormQuestion[];
  radioNames: string[];
  alreadyFilled: boolean;
  commentMaxLength: number;
  hiddenFields: Record<string, string>;
  hasPermanentCheck: boolean;
  lecturerLinks?: Array<{ text: string; href: string | null }>;
}

export interface QueueItem {
  key: string;
  kind: 'course' | 'lecturer';
  courseOption: string;
  courseCode: string;
  courseName: string;
  lecturerName?: string;
  lecturerNip?: string;
  lecturerUrl?: string;
  label: string;
}

export interface UserConfig {
  preset: Preset;
  lang: CommentLang;
  mk10Value: number;
  speed: SpeedPreset;
  targetMode: TargetMode;
  canary: boolean;
  theme: ThemeMode;
  rememberLecturers: boolean;
  seed: number;
  customComments: string[];
}

export interface CourseDraft {
  tones: Record<string, LecturerTone>;
  overrides: Record<string, Record<string, number>>;
  comments: Record<string, string>;
  completed: Record<string, boolean>;
  lecturerMemory: Record<string, LecturerTone>;
}

export const DEFAULT_CONFIG: UserConfig = {
  preset: 'realistic',
  lang: 'id',
  mk10Value: 3,
  speed: 'normal',
  targetMode: 'all',
  canary: false,
  theme: 'auto',
  rememberLecturers: true,
  seed: 4129,
  customComments: [],
};

export function emptyDraft(): CourseDraft {
  return {
    tones: {},
    overrides: {},
    comments: {},
    completed: {},
    lecturerMemory: {},
  };
}

export function lecturerKey(courseOption: string, lecturerName: string): string {
  return `${courseOption}::${lecturerName}`;
}

export function speedRangeMs(speed: SpeedPreset): [number, number] {
  if (speed === 'fast') return [800, 1200];
  if (speed === 'calm') return [3000, 5000];
  return [1500, 2500];
}
