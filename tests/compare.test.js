import assert from 'node:assert/strict';
import test from 'node:test';
import {comparePair} from '../app/compare.js';

const size = {width: 16, height: 16};
const revision = 4;
const white = new Uint8ClampedArray(size.width * size.height * 4).fill(255);
const regions = [
  {id: 1, label: 'Дата', x: 1, y: 1, w: 5, h: 5},
  {id: 2, label: 'Перекрытие', x: 3, y: 3, w: 2, h: 2},
];

function compare(candidateRGBA, areas = regions) {
  return comparePair({...size, revision, baseRGBA: white, candidateRGBA, regions: areas});
}

function setGray(image, x, y, shade) {
  const index = (y * size.width + x) * 4;
  image.fill(shade, index, index + 3);
}

test('identical images have an empty difference map', () => {
  const result = compare(white.slice());
  assert.equal(result.revision, revision);
  assert.equal(result.totalChanged, 0);
  assert.equal(result.outsideChanged, 0);
  assert.ok(result.difference.every(value => value === 0));
  assert.deepEqual(result.regions, regions.map(({id}) => ({id, changed: false})));
});

test('a one-level gray difference is detected', () => {
  const candidate = white.slice();
  setGray(candidate, 1, 1, 254);
  const result = compare(candidate);
  assert.equal(result.totalChanged, 1);
  assert.equal(result.outsideChanged, 0);
  assert.deepEqual(result.regions.map(region => region.changed), [true, false]);
});

test('overlapping regions share a pixel but the right boundary is outside', () => {
  const candidate = white.slice();
  setGray(candidate, 3, 3, 0);
  setGray(candidate, 6, 3, 0);
  const result = compare(candidate);
  assert.equal(result.totalChanged, 2);
  assert.equal(result.outsideChanged, 1);
  assert.deepEqual(result.regions.map(region => region.changed), [true, true]);
  assert.equal(result.difference[3 * size.width + 3], 1);
  assert.equal(result.difference[3 * size.width + 6], 2);
});

test('rejects incomplete buffers, empty regions and duplicate identifiers', () => {
  assert.throws(() => compare(white.slice(4)), /Invalid images/);
  assert.throws(() => compare(white, []), /Invalid regions/);
  assert.throws(() => compare(white, [regions[0], regions[0]]), /Invalid regions/);
  assert.throws(() => compare(white, [{...regions[0], x: 14}]), /Invalid regions/);
});
