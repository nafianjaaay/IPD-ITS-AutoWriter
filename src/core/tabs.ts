export const SIAKAD_ORIGIN = 'https://akademik.its.ac.id/';

export interface TabLike {
  id?: number;
  url?: string;
  active?: boolean;
}

export function isSiakadUrl(url: string | undefined): boolean {
  return !!url && url.startsWith(SIAKAD_ORIGIN);
}

export function selectSiakadTab<T extends TabLike>(
  currentActive: T | undefined,
  lastFocusedActive: T | undefined,
  siakadTabs: T[],
): T | undefined {
  if (isSiakadUrl(currentActive?.url)) return currentActive;
  if (isSiakadUrl(lastFocusedActive?.url)) return lastFocusedActive;

  const valid = siakadTabs.filter((t) => isSiakadUrl(t.url));
  return (
    valid.find((t) => t.active && t.url?.includes('ipd_kuesionermk.php')) ??
    valid.find((t) => t.url?.includes('ipd_kuesionermk.php')) ??
    valid.find((t) => t.active) ??
    valid[0]
  );
}
