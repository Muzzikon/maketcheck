export const limits = Object.freeze({
  bytes: 20 * 1024 ** 2, side: 4096, pixels: 4_000_000, regions: 10, label: 24,
  loadMs: 8000, compareMs: 5000, exportMs: 5000, reportSide: 1440, urlMs: 30_000,
});
export const diffOptions = Object.freeze({threshold: 0, includeAA: true, diffMask: true});
export const palette = Object.freeze({expected: [3, 181, 157, 192], outside: [232, 81, 32, 209], frame: '#15665a'});
