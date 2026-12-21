# DESIGN.md: IPD ITS AutoWriter

Direction supplied and approved by the user through iterative prototypes.

## Identity & Tone
A quiet, Apple-inspired browser utility (macOS Tahoe / iOS 26 style) built for ITS students who want IPD/IPM evaluations done quickly without clutter. Plain Indonesian UI copy; no buzzwords, no em dashes, no decorative badges or emoji.

## Palette & Contrast
- Light canvas `#F2F2F7`, grouped surface `#FFFFFF`, primary label `#1D1D1F`, secondary label `rgba(60,60,67,0.72)`, separator `rgba(60,60,67,0.12)`, accent ITS Navy `#0A4D9C`.
- Dark canvas `#14161B`, grouped surface `#1E2027`, primary label `#F5F5F7`, secondary label `rgba(235,235,245,0.68)`, accent `#3B82F6`.
- Semantic tones (only for real lecturer/status states): positive `#248A3D` / `#30D158`, warning `#B25E00` / `#FF9F0A`, negative `#C92A2A` / `#FF453A`.

## Typography
System native stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", system-ui, sans-serif`) so the extension feels native on macOS and clean on Windows. `font-variant-numeric: tabular-nums` only on numeric counters and codes.

## Materials & Dose Caps (antislop R-10, R-11, R-12, R-13)
- Liquid Glass (`backdrop-filter: url(#lg-refract-*) blur(...) saturate(...)` + specular inset rim) is used **only** on the floating bottom dock inside the Side Panel and the floating HUD pill on the SIAKAD tab (2 elements total).
- Content lists and modal sheets use solid grouped surfaces (never glass-on-glass).
- Radii: shell `22px`, grouped list `16px`, inner controls `8px–10px`, floating capsule controls `9999px`.
- Motion: single spring curve `cubic-bezier(0.22, 1, 0.36, 1)` for state changes (sheet slide, segmented knob, HUD reveal). No endless loops. Respects `prefers-reduced-motion`.

## Dials
ENERGY 1 / RHYTHM 2 / MOTION 2 (calm utility, clear hierarchy, purposeful spring feedback).
