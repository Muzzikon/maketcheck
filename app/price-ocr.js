import {parseRecognizedPrice, readPriceResult} from './price.js';

const assets = new URL('./vendor/tesseract/', import.meta.url);
const resource = name => new URL(name, assets).href;

function priceImage(image, {x, y, w, h}) {
  const crop = document.createElement('canvas');
  crop.width = w;
  crop.height = h;
  const pixels = new ImageData(image.rgba, image.width, image.height);
  crop.getContext('2d').putImageData(pixels, -x, -y, x, y, w, h);
  const scale = Math.min(3, 920 / w, 160 / h);
  const width = Math.max(1, Math.round(w * scale));
  const height = Math.max(1, Math.round(h * scale));
  const margin = 14;
  const padded = document.createElement('canvas');
  padded.width = width + 2 * margin;
  padded.height = height + 2 * margin;
  const ctx = padded.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, padded.width, padded.height);
  ctx.drawImage(crop, margin, margin, width, height);
  crop.width = crop.height = 0;
  return padded;
}

function amountWithoutSuffix(canvas, blocks) {
  const lines = blocks?.flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines)) ?? [];
  const numericLines = lines.filter(line => /[0-9]/u.test(line.text));
  if (numericLines.length !== 1) return null;
  const symbols = numericLines[0].words.flatMap(word => word.symbols);
  const suffix = symbols.at(-1);
  const number = symbols.slice(0, -1);
  const last = number.at(-1);
  if (!last || /[0-9.,]/u.test(suffix.text)) return null;
  const amount = parseRecognizedPrice(number.map(symbol => symbol.text).join(''));
  if (amount === null) return null;

  const gap = suffix.bbox.x0 - last.bbox.x1;
  const height = last.bbox.y1 - last.bbox.y0;
  const innerGap = Math.max(0, ...number.slice(1).map((symbol, i) => symbol.bbox.x0 - number[i].bbox.x1));
  if (gap < Math.max(height * .22, innerGap * 1.6)) return null;

  const left = number[0].bbox.x0;
  const top = Math.min(...number.map(symbol => symbol.bbox.y0));
  const bottom = Math.max(...number.map(symbol => symbol.bbox.y1));
  const w = last.bbox.x1 - left;
  const h = bottom - top;
  if (w < 1 || h < 1) return null;
  const crop = document.createElement('canvas');
  crop.width = w + 28;
  crop.height = h + 28;
  const ctx = crop.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, crop.width, crop.height);
  ctx.drawImage(canvas, left, top, w, h, 14, 14, w, h);
  return {crop, amount};
}

export async function recognizePrices(image, regions, signal, record) {
  let worker;
  let stopped = signal.aborted;
  let timer;
  let stop;
  const canceled = new Promise(resolve => {
    stop = () => { stopped = true; resolve(); };
    signal.addEventListener('abort', stop, {once: true});
    timer = setTimeout(stop, 25000);
  });

  const recognize = async () => {
    if (stopped) return;
    await import('./vendor/tesseract/tesseract.min.js');
    if (stopped) return;
    const {createWorker, PSM} = globalThis.Tesseract;
    const ready = await createWorker('rus', 1, {
      workerPath: resource('worker.min.js'), corePath: assets.href,
      langPath: assets.href.replace(/\/$/, ''), workerBlobURL: false,
      errorHandler: stop,
    });
    if (stopped) {
      await ready.terminate();
      return;
    }
    worker = ready;
    for (const region of regions) {
      if (stopped) break;
      const crop = priceImage(image, region);
      try {
        await worker.setParameters({tessedit_pageseg_mode: PSM.SINGLE_BLOCK});
        const {data} = await worker.recognize(crop, {}, {text: true, blocks: true});
        let amount = readPriceResult(data);
        // Re-read the numeric part when OCR found a visibly separate non-numeric suffix.
        const isolated = !stopped && amount === null ? amountWithoutSuffix(crop, data.blocks) : null;
        if (isolated) {
          try {
            await worker.setParameters({tessedit_pageseg_mode: PSM.SINGLE_LINE});
            const reread = readPriceResult((await worker.recognize(isolated.crop)).data);
            if (reread === isolated.amount) amount = reread;
          } finally {
            isolated.crop.width = isolated.crop.height = 0;
          }
        }
        // A single low-confidence amount sometimes reads better as a line. Ambiguous crops stay manual.
        if (!stopped && amount === null && parseRecognizedPrice(data.text) !== null) {
          await worker.setParameters({tessedit_pageseg_mode: PSM.SINGLE_LINE});
          amount = readPriceResult((await worker.recognize(crop)).data);
        }
        if (!stopped) record(region.id, amount);
      } finally {
        crop.width = crop.height = 0;
      }
    }
  };

  try {
    await Promise.race([recognize(), canceled]);
  } finally {
    stop();
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    await worker?.terminate();
  }
}
