import { describe, expect, it } from 'vitest';
import { selectSiakadTab } from '../src/core/tabs';

describe('selectSiakadTab', () => {
  it('prefers the active SIAKAD tab in the current window', () => {
    const current = { id: 1, url: 'https://akademik.its.ac.id/ipd_kuesionermk.php', active: true };
    const other = { id: 2, url: 'https://akademik.its.ac.id/ipd_kuesionermk.php', active: false };
    expect(selectSiakadTab(current, other, [current, other])?.id).toBe(1);
  });

  it('falls back to last focused window or open IPD tab when currentWindow resolves to another site or undefined', () => {
    const github = { id: 10, url: 'https://github.com/nafianjaaay/IPD-ITS-AutoWriter', active: true };
    const home = { id: 11, url: 'https://akademik.its.ac.id/home.php', active: false };
    const ipd = { id: 12, url: 'https://akademik.its.ac.id/ipd_kuesionermk.php', active: false };
    expect(selectSiakadTab(github, undefined, [home, ipd])?.id).toBe(12);
    expect(selectSiakadTab(undefined, ipd, [home, ipd])?.id).toBe(12);
  });

  it('returns undefined when no SIAKAD tab is open', () => {
    expect(selectSiakadTab({ id: 1, url: 'https://example.com', active: true }, undefined, [])).toBeUndefined();
  });
});
