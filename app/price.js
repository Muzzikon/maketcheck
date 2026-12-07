const amountPattern = /^([0-9]{1,3}(?:[ \u00a0\u202f][0-9]{3})+|[0-9]{1,9})(?:[.,]([0-9]{1,2}))?(?:[ \t]*(?:₽|руб(?:лей|ля|\.)?|[рp]\.?))?$/iu;
const rubles = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', minimumFractionDigits: 0, maximumFractionDigits: 2,
});

export function parsePrice(value) {
  const match = value.trim().match(amountPattern);
  if (!match) return null;
  const whole = Number(match[1].replace(/\s/gu, ''));
  if (whole > 999_999_999) return null;
  return whole * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export const formatPrice = kopecks => rubles.format(kopecks / 100);
export const isPriceLabel = label => /(?:^|[^\p{L}\p{N}])(?:цена|стоимость)(?=$|[^\p{L}\p{N}])/iu.test(label);

export function parseRecognizedPrice(text) {
  const lines = text.split(/\r?\n/u).filter(line => /[0-9]/u.test(line));
  if (lines.length !== 1) return null;
  return parsePrice(lines[0].replace(/^\s*(?:цена|билет|стоимость)\s*:?\s+/iu, ''));
}

export function readPriceResult({confidence, text}) {
  // The OCR confidence score is a heuristic, so the recognized amount also stays visible.
  return confidence >= 80 ? parseRecognizedPrice(text) : null;
}

export function priceResultText(expected, actual) {
  if (actual === undefined) return 'Распознаём цену…';
  if (expected === null) return actual === null ? 'Проверьте цену вручную.' : 'Распознано ' + formatPrice(actual) + '.';
  const target = 'Ожидалось ' + formatPrice(expected);
  if (actual === null) return target + '. Проверьте цену вручную.';
  const verdict = actual === expected ? 'Цена совпадает' : 'Цена отличается';
  return verdict + '. ' + target + ', распознано ' + formatPrice(actual) + '.';
}
