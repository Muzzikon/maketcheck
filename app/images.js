import {limits, palette} from './config.js';
import {validDimensions} from './compare.js';
import {isPriceLabel, priceResultText} from './price.js';

function fail(code) { throw Object.assign(new Error(code), {code}); }

export async function readImage(file, role) {
  if (file.size > limits.bytes) fail('FILE_LIMIT');
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength < 45) fail('INVALID_PNG');
  const png = new DataView(bytes);
  if (png.getUint32(0) !== 0x89504E47 || png.getUint32(4) !== 0x0D0A1A0A
      || png.getUint32(8) !== 13 || png.getUint32(12) !== 0x49484452) fail('INVALID_PNG');
  const width = png.getUint32(16), height = png.getUint32(20);
  if (!validDimensions(width, height)) fail('FILE_LIMIT');
  let foundEnd = false;
  for (let offset = 8; offset <= bytes.byteLength - 12;) {
    const length = png.getUint32(offset);
    const type = png.getUint32(offset + 4);
    const end = offset + 12 + length;
    if (end > bytes.byteLength || type === 0x6163544C) fail('INVALID_PNG');
    if (type === 0x49454E44) {
      foundEnd = length === 0 && end === bytes.byteLength;
      break;
    }
    offset = end;
  }
  if (!foundEnd) fail('INVALID_PNG');
  let bitmap;
  const canvas = document.createElement('canvas');
  try {
    bitmap = await createImageBitmap(new Blob([bytes], {type: 'image/png'}));
    if (bitmap.width !== width || bitmap.height !== height) fail('DECODE_FAILED');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', {colorSpace: 'srgb', willReadFrequently: true});
    ctx.drawImage(bitmap, 0, 0);
    const data = ctx.getImageData(0, 0, width, height);
    for (let i = 3; i < data.data.length; i += 4) if (data.data[i] !== 255) fail('TRANSPARENCY');
    return {role, name: file.name, width, height, rgba: data.data};
  } finally {
    bitmap?.close();
    canvas.width = canvas.height = 0;
  }
}

function fitted(image, side) {
  const scale = Math.min(1, side / Math.max(image.width, image.height));
  return [Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale))];
}

export function drawImage(canvas, image, maxSide = limits.reportSide) {
  [canvas.width, canvas.height] = fitted(image, maxSide);
  const ctx = canvas.getContext('2d');
  const source = document.createElement('canvas');
  Object.assign(source, {width: image.width, height: image.height});
  try {
    source.getContext('2d').putImageData(new ImageData(image.rgba, image.width, image.height), 0, 0);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  } finally {
    source.width = source.height = 0;
  }
  return ctx;
}

export function overlay(ctx, width, height, image, difference, outsideOnly = false) {
  const layer = ctx.createImageData(width, height);
  for (let y = 0; y < image.height; y++) {
    const row = Math.floor(y * height / image.height) * width;
    for (let x = 0; x < image.width; x++) {
      const kind = difference[y * image.width + x];
      if (!kind || (outsideOnly && kind === 1)) continue;
      const out = 4 * (row + Math.floor(x * width / image.width));
      if (kind === 1 && layer.data[out + 3] === palette.outside[3]) continue;
      layer.data.set(kind === 2 ? palette.outside : palette.expected, out);
    }
  }
  const canvas = document.createElement('canvas');
  Object.assign(canvas, {width, height});
  canvas.getContext('2d').putImageData(layer, 0, 0);
  ctx.drawImage(canvas, 0, 0);
  canvas.width = canvas.height = 0;
}

export function drawFrames(ctx, width, height, image, regions, pending) {
  const sx = width / image.width, sy = height / image.height;
  const tagSize = Math.max(12, Math.round(Math.max(width, height) / 47));
  ctx.save();
  ctx.lineWidth = Math.max(1.5, tagSize / 11);
  ctx.strokeStyle = palette.frame;
  ctx.font = 'bold ' + tagSize + 'px Arial';
  for (const {id, x, y, w, h} of regions) {
    ctx.strokeRect(x * sx, y * sy, w * sx, h * sy);
    const tag = String(id);
    const tagWidth = ctx.measureText(tag).width + 10;
    const left = Math.min(x * sx, Math.max(0, width - tagWidth));
    const top = Math.min(y * sy, Math.max(0, height - tagSize - 6));
    ctx.fillStyle = palette.frame;
    ctx.fillRect(left, top, tagWidth, tagSize + 6);
    ctx.fillStyle = '#fff';
    ctx.fillText(tag, left + 5, top + tagSize + 1);
  }
  if (pending) {
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(pending.x * sx, pending.y * sy, pending.w * sx, pending.h * sy);
  }
  ctx.restore();
}

export const verdictLabel = changed => changed ? 'Есть изменения' : 'Изменений не обнаружено';

function shorten(ctx, value, maxWidth) {
  const chars = [...value];
  let truncated = false;
  while (chars.length && ctx.measureText(chars.join('') + (truncated ? '…' : '')).width > maxWidth) {
    chars.pop();
    truncated = true;
  }
  return chars.join('') + (truncated ? '…' : '');
}

export async function exportReport({base, candidate, regions, result}) {
  const art = document.createElement('canvas');
  const artwork = drawImage(art, candidate);
  overlay(artwork, art.width, art.height, candidate, result.difference, true);
  drawFrames(artwork, art.width, art.height, candidate, regions);
  const canvas = document.createElement('canvas');
  const pad = 26, artTop = 152, line = 31;
  const verdictRows = regions.flatMap(({id, label, expectedPrice = null}, i) => {
    const verdict = id + '. ' + label + ' · ' + verdictLabel(result.regions[i].changed);
    if (!isPriceLabel(label)) return [verdict];
    const actual = result.prices?.[id];
    const price = actual === undefined ? 'Скачано до завершения распознавания цены.' : priceResultText(expectedPrice, actual);
    return [verdict, '    ' + price];
  });
  canvas.width = Math.max(700, art.width + pad * 2);
  canvas.height = artTop + art.height + 73 + verdictRows.length * line;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#172630';
  ctx.font = 'bold 26px Arial';
  ctx.fillText('МакетЧек · Отчёт о проверке', pad, 41);
  ctx.font = '17px Arial';
  const rows = ['Исходная: ' + base.name, 'Новая: ' + candidate.name, 'Оранжевым отмечены различия вне рамок'];
  rows.forEach((row, i) => ctx.fillText(shorten(ctx, row, canvas.width - 2 * pad), pad, 72 + 25 * i));
  ctx.drawImage(art, pad, artTop);
  art.width = art.height = 0;
  const first = artTop + fitted(candidate, limits.reportSide)[1] + 29;
  verdictRows.forEach((value, i) => {
    ctx.fillText(shorten(ctx, value, canvas.width - 2 * pad), pad, first + line * i);
  });
  ctx.fillStyle = '#a34825';
  ctx.fillText('Различающихся пикселей вне рамок: ' + result.outsideChanged.toLocaleString('ru-RU'), pad, first + line * verdictRows.length + 8);
  try {
    return await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG')), 'image/png');
    });
  } finally {
    canvas.width = canvas.height = 0;
  }
}
