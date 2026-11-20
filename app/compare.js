import pixelmatch from './vendor/pixelmatch.js';
import {diffOptions, limits} from './config.js';

export function validDimensions(width, height) {
  return [width, height].every(n => Number.isInteger(n) && n >= 1 && n <= limits.side) && width * height <= limits.pixels;
}

export function validRegion(region, width, height) {
  const {id, label, x, y, w, h} = region;
  return Number.isSafeInteger(id) && id > 0 && typeof label === 'string' && label === label.trim()
    && [...label].length > 0 && [...label].length <= limits.label && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(label)
    && [x, y, w, h].every(Number.isInteger) && x >= 0 && y >= 0
    && w > 0 && h > 0 && x + w <= width && y + h <= height;
}

export function comparePair({revision, width, height, baseRGBA, candidateRGBA, regions}) {
  const size = width * height;
  if (!validDimensions(width, height) || ![baseRGBA, candidateRGBA].every(a =>
    a instanceof Uint8ClampedArray && a.length === size * 4)) throw new Error('Invalid images');
  if (!Array.isArray(regions) || regions.length < 1 || regions.length > limits.regions
    || !regions.every(region => validRegion(region, width, height))
    || new Set(regions.map(r => r.id)).size !== regions.length) throw new Error('Invalid regions');

  const mask = new Uint8ClampedArray(size * 4);
  const totalChanged = pixelmatch(baseRGBA, candidateRGBA, mask, width, height, diffOptions);
  const difference = new Uint8Array(size);
  for (let i = 0; i < size; i++) difference[i] = mask[i * 4 + 3] ? 2 : 0;
  let outsideChanged = totalChanged;
  const verdicts = regions.map(({id, x, y, w, h}) => {
    let changed = false;
    for (let row = y; row < y + h; row++) {
      for (let i = row * width + x, end = i + w; i < end; i++) {
        if (difference[i] === 0) continue;
        if (difference[i] === 2) outsideChanged--;
        difference[i] = 1;
        changed = true;
      }
    }
    return {id, changed};
  });
  return {revision, difference, totalChanged, outsideChanged, regions: verdicts};
}
