import assert from 'node:assert/strict';
import test from 'node:test';
import {isPriceLabel, parsePrice, readPriceResult, priceResultText} from '../app/price.js';

test('prices use integer kopecks with optional grouping and currency', () => {
  assert.equal(parsePrice('1 250,50 ₽'), 125050);
  assert.equal(parsePrice('400'), 40000);
  assert.equal(parsePrice('350 р.'), 35000);
  assert.equal(parsePrice('40.5'), 4050);
  assert.equal(parsePrice('0'), 0);
  assert.equal(parsePrice('35O ₽'), null);
  assert.equal(parsePrice('400–450 ₽'), null);
  assert.equal(parsePrice('2026-12-19'), null);
});

test('only confidently recognized single amounts produce a verdict', () => {
  assert.equal(readPriceResult({confidence:79,text:'400 ₽'}), null);
  assert.equal(readPriceResult({confidence:93,text:'БИЛЕТ\n350 ₽\n'}), 35000);
  assert.equal(readPriceResult({confidence:95,text:'Взрослый 400 ₽\nДетский 200 ₽'}), null);
  assert.match(priceResultText(40000, 45000), /Цена отличается/);
  assert.match(priceResultText(40000, 40000), /Цена совпадает/);
  assert.match(priceResultText(40000, null), /Проверьте цену вручную/);
  assert.match(priceResultText(null, 45000), /Распознано/);
  assert.equal(isPriceLabel('Цена билета'), true);
  assert.equal(isPriceLabel('Дата'), false);
});
