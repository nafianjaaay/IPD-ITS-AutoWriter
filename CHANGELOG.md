# Changelog

## 1.1.1 - 2026-12-21

- Fixed Side Panel showing "Buka Halaman IPD" when multiple Chrome windows are open by falling back across focused and open SIAKAD tabs.
- Added automatic rescan on tab activation and SIAKAD page load completion.
- Focused an existing SIAKAD tab instead of opening a duplicate tab when clicking "Buka SIAKAD ITS".

## 1.1.0 - 2026-12-21

- Added strict lecturer-set equality verification between history table and course page.
- Added pre-submit form checks ensuring radio questions and `#chkPermanent` exist before posting.
- Added `targetMode` setting (`all`, `course`, `lecturer`) and per-course skip toggle.
- Added read-only `Cek status live` sync to check real-time completion directly from each form.
- Added unit tests for S1 bilingual lecturer forms, strict lecturer mismatch, course skip, target filtering, pre-submit guards, and live sync.
- Tightened Dependabot config to skip noisy major version bumps.

## 1.0.0 - 2026-12-21

- First public release of IPD ITS AutoWriter (Chrome/Edge Manifest V3).
- Side Panel UI with one-click automation, light/dark themes, and Shadow DOM progress HUD.
- Per-lecturer exception overrides (`Ikut`, `Terbaik`, `Kurang`, `Lewati`) with tone-matched comments.
- Dynamic `windows-1252` HTML parser handling duplicate `id="act"`, unclosed `<div>` option markup, short lecturer heading codes, and mismatched `label[for]` typos.
- Factual question protection (`MK10` and count-style items), ASCII comment sanitization, custom comment pool, preset JSON import/export, checkpoint/resume storage, and redacted diagnostics.
