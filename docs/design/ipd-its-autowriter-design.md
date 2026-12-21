# IPD ITS AutoWriter: Design Spec

Status: approved

## Goal
Open-source (MIT) Chrome/Edge Manifest V3 extension that automates ITS course (IPM) and lecturer (IPD) evaluations directly inside the user's logged-in `akademik.its.ac.id` tab.

## Scope (v1.0)
- One-click automation from Side Panel: scan live form status, pick profile (`Sangat Baik`, `Realistis`, `Seimbang`), click `Start`, confirm permanent submit, run end-to-end sequentially.
- Per-lecturer exception tagging (`Ikut`, `Terbaik`, `Kurang`, `Lewati`) with auto-matched respectful comments and drill-down overrides (`MK1–MK10` / `DO1–DO10`).
- Smart Comment Studio: natural combinatorial ID/EN generator, tone sync, custom comment pool rotation, uniqueness check, printable-ASCII normalization (safe for `windows-1252`), 1000-char limit.
- Factual question protection (`MK10` and count-style questions excluded from randomization).
- Compact Dry-Run preview (`Lihat ringkasan`) inside the confirmation dialog.
- Bottom floating Liquid Glass HUD + click shield on the SIAKAD tab via Shadow DOM during active runs.
- Persistent checkpoint/resume across tab reloads or expired SSO sessions, transient 5xx/timeout retry, post-submit readback verification, quick jump for `Lewati` lecturers.
- Optional local lecturer memory by NIP, speed presets (`Cepat`, `Normal`, `Santai`), Canary mode (1 course first), preset JSON import/export, sanitized diagnostic copy, keyboard shortcuts (`Ctrl/Cmd+Enter`, `Space`, `Esc`).

## Non-Goals
- No automatic login, no password/cookie storage, no CAPTCHA or anti-bot bypass.
- No telemetry, analytics, external APIs, or AI API keys.
- No fake server-side draft mode (SIAKAD requires `#chkPermanent` and makes submissions permanent).

## Verified SIAKAD Facts (Dec 2026)
- Charset `windows-1252`, Quirks Mode, duplicate `id="act"` across `#sipform` and `#form2`.
- Radio labels live inside `<label for="...">` inside unclosed nested `<div>` elements.
- `window.radioNames` lists expected radio names per form.
- `#txtKomentar` is mandatory (`trim() !== ""`, `maxLength: 1000`).
- `#chkPermanent` (*"Data yang saya isikan sudah benar"*) is mandatory; submission is irreversible.
- History table lags up to 1 hour; real status must be read directly from each form.
- Course dropdown `option.value` differs from `courseCode` (e.g., `IT5101202591201` vs `IT255101`).
- Lecturer forms open only after the parent course (IPM) questionnaire is submitted; names in `#form2 table.FilterBox` omit academic titles and may be shortened.

## UI Surface Contract
- Layer separation: solid inset-grouped lists for content; Liquid Glass (`feDisplacementMap` + inset specular rim + concentric radii) exclusively on floating control layer (bottom dock and tab HUD). No glass-on-glass.
- Zero unnecessary labels, badges, footnotes, stat boxes, or duplicate buttons.
