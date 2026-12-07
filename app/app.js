import {limits} from './config.js';
import {validRegion} from './compare.js';
import {readImage, drawImage, overlay, drawFrames, verdictLabel, exportReport} from './images.js';
import {isPriceLabel, parsePrice, priceResultText} from './price.js';

const $ = selector => document.querySelector(selector);
const ui = {
  status: $('#status'), demo: $('#demo'), toRegions: $('#to-regions'), compare: $('#compare'), export: $('#export'),
  canvas: $('#regions-canvas'), resultCanvas: $('#result-canvas'), regionForm: $('#region-form'),
  label: $('#region-label'), price: $('#region-price'), priceField: $('#region-price-field'),
  regions: $('#region-list'), verdicts: $('#verdicts'), outside: $('#outside'),
};
const stages = [...document.querySelectorAll('[data-step]')];
const views = [...document.querySelectorAll('[data-view]')];
const slots = [...document.querySelectorAll('[data-slot]')];
const messages = {
  INVALID_PNG: 'Откройте исправный статический PNG.',
  DECODE_FAILED: 'Не удалось открыть изображение. Экспортируйте его заново в PNG.',
  FILE_LIMIT: 'Максимум 20 МиБ, 4096 пикселей на сторону и 4 Мп на изображение.',
  TRANSPARENCY: 'Экспортируйте PNG с непрозрачным фоном.',
  INVALID_REGION: 'Введите название до 24 символов и укажите область внутри макета.',
  INVALID_PRICE: 'Введите цену числом, например 400 или 1 250,50.',
  REGION_LIMIT: 'Можно отметить до 10 областей.',
  TIMEOUT: 'Обработка заняла слишком много времени. Попробуйте ещё раз или возьмите PNG меньшего размера.',
  COMPARE_FAILED: 'Не удалось сравнить версии. Попробуйте ещё раз.',
  EXPORT_FAILED: 'Не удалось создать отчёт. Попробуйте скачать его ещё раз.',
  DEMO_FAILED: 'Пример не открылся. Повторите попытку или выберите свои PNG.',
};

const state = {
  base: null, candidate: null, regions: [], result: null, revision: 0, nextRegionId: 1,
  active: null, step: 'files', view: 'diff', demo: false,
};
let nextOperation = 0;
let draft = null;
let gesture = null;
let board = null;
let frameRequest = 0;
let priceRun = null;
let demoPricePrefilled = false;

const readyPair = () => state.base && state.candidate
  && state.base.width === state.candidate.width && state.base.height === state.candidate.height;

function feedback(message = '', error = false) {
  ui.status.textContent = message;
  ui.status.classList.toggle('error', error);
}

function updateControls() {
  const busy = Boolean(state.active);
  for (const button of stages) {
    const step = button.dataset.step;
    button.disabled = busy || (step === 'regions' && !readyPair()) || (step === 'result' && !state.result);
    if (step === state.step) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  }
  ui.demo.disabled = busy;
  slots.forEach(slot => { slot.querySelector('input').disabled = busy; });
  ui.toRegions.disabled = busy || !readyPair();
  ui.compare.disabled = busy || !state.regions.length || Boolean(draft);
  ui.export.disabled = busy || !state.result;
  for (const node of [...ui.regions.querySelectorAll('button,input'), ...views]) node.disabled = busy;
  document.querySelector('main').setAttribute('aria-busy', String(busy));
}

function showStep(step, moveFocus = true) {
  state.step = step;
  stages.forEach(button => { $(('#' + button.dataset.step)).hidden = step !== button.dataset.step; });
  if (step === 'regions') {
    renderRegions();
    if (board) board.width = board.height = 0;
    board = document.createElement('canvas');
    drawImage(board, state.base);
    ui.canvas.width = board.width;
    ui.canvas.height = board.height;
    sizeBoard(ui.canvas);
    $('#region-dims').textContent = state.base.width + ' × ' + state.base.height;
    paintRegions();
  } else {
    if (board) board.width = board.height = 0;
    board = null;
  }
  if (step === 'result') renderResult();
  updateControls();
  if (moveFocus) $('#' + step + ' h1').focus({preventScroll: true});
}

function sizeBoard(canvas) {
  canvas.style.width = 'min(100%, ' + (65 * canvas.width / canvas.height) + 'vh, ' + canvas.width + 'px)';
  canvas.style.height = 'auto';
}

function failureMessage(error, fallback) {
  return messages[error?.code] || messages[fallback];
}

async function run(kind, delay, label, action) {
  if (state.active) throw new Error('Operation already active');
  const operation = {id: ++nextOperation, revision: state.revision, kind};
  state.active = operation;
  updateControls();
  feedback(label);
  let timer;
  try {
    const value = await Promise.race([
      Promise.resolve().then(() => action(operation)),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('Timeout'), {code: 'TIMEOUT'})), delay);
      }),
    ]);
    if (state.active !== operation || state.revision !== operation.revision) throw new Error('Stale operation');
    return value;
  } finally {
    clearTimeout(timer);
    if (state.active === operation) state.active = null;
    updateControls();
  }
}

function resetReview() {
  priceRun?.abort();
  state.revision++;
  state.regions = [];
  state.result = null;
  state.nextRegionId = 1;
  state.demo = false;
  draft = gesture = null;
  ui.regionForm.reset();
  ui.priceField.hidden = true;
  demoPricePrefilled = false;
  ui.resultCanvas.width = ui.resultCanvas.height = 0;
}

function renderFiles() {
  for (const slot of slots) {
    const role = slot.dataset.slot, image = state[role];
    const canvas = slot.querySelector('canvas');
    const source = slot.querySelector('.file-icon');
    canvas.hidden = !image;
    source.hidden = Boolean(image);
    slot.querySelector('.file-meta').textContent = image
      ? image.name + ' · ' + image.width + ' × ' + image.height : 'Перетащите PNG или выберите файл';
    if (image) drawImage(canvas, image, 480);
    else canvas.width = canvas.height = 0;
  }
  updateControls();
}

function indicatePair() {
  if (state.base && state.candidate && !readyPair()) {
    feedback('Размеры версий не совпадают. Экспортируйте оба PNG с одинаковой шириной и высотой.', true);
  } else if (readyPair()) {
    feedback('Обе версии готовы к разметке.');
  } else feedback();
}

async function choose(role, file, fieldError) {
  if (!file || state.active) return;
  resetReview();
  state[role] = null;
  fieldError.hidden = true;
  renderFiles();
  try {
    state[role] = await run('load', limits.loadMs, 'Открываем PNG…', () => readImage(file, role));
    indicatePair();
  } catch (error) {
    feedback();
    fieldError.textContent = failureMessage(error, 'DECODE_FAILED');
    fieldError.hidden = false;
  }
  renderFiles();
}

for (const slot of slots) {
  const input = slot.querySelector('input'), fieldError = slot.querySelector('.field-error');
  input.addEventListener('change', () => {
    const file = input.files[0];
    input.value = '';
    choose(slot.dataset.slot, file, fieldError);
  });
  slot.addEventListener('dragover', event => {
    event.preventDefault();
    if (!state.active && event.dataTransfer.types.includes('Files')) slot.classList.add('dragover');
  });
  slot.addEventListener('dragleave', () => slot.classList.remove('dragover'));
  slot.addEventListener('drop', event => {
    event.preventDefault();
    slot.classList.remove('dragover');
    choose(slot.dataset.slot, event.dataTransfer.files[0], fieldError);
  });
}

ui.demo.addEventListener('click', async () => {
  const loadSample = async (role, name) => {
    const response = await fetch('./demo/' + name);
    if (!response.ok) throw new Error('Demo unavailable');
    return readImage(new File([await response.blob()], name, {type: 'image/png'}), role);
  };
  try {
    const pair = await run('load', limits.loadMs, 'Открываем учебный пример…', async () => [
      await loadSample('base', 'afisha-01.png'), await loadSample('candidate', 'afisha-02.png'),
    ]);
    resetReview();
    [state.base, state.candidate] = pair;
    state.demo = true;
    slots.forEach(slot => { slot.querySelector('.field-error').hidden = true; });
    renderFiles();
    indicatePair();
  } catch (error) {
    feedback(failureMessage(error, 'DEMO_FAILED'), true);
  }
});

for (const button of stages) {
  button.addEventListener('click', () => { feedback(); showStep(button.dataset.step); });
}
ui.toRegions.addEventListener('click', () => { feedback(); showStep('regions'); });
for (const button of views) {
  button.addEventListener('click', () => { state.view = button.dataset.view; renderResult(); });
}

function point(event) {
  const box = ui.canvas.getBoundingClientRect();
  const clamp = (value, max) => Math.max(0, Math.min(max, value));
  return {
    x: clamp((event.clientX - box.left) * state.base.width / box.width, state.base.width),
    y: clamp((event.clientY - box.top) * state.base.height / box.height, state.base.height),
  };
}

function rectangle(start, end) {
  if (start.x === end.x || start.y === end.y) return null;
  const x = Math.floor(Math.min(start.x, end.x)), y = Math.floor(Math.min(start.y, end.y));
  return {x, y, w: Math.ceil(Math.max(start.x, end.x)) - x, h: Math.ceil(Math.max(start.y, end.y)) - y};
}

function paintRegions() {
  frameRequest = 0;
  if (!board || state.step !== 'regions') return;
  const ctx = ui.canvas.getContext('2d');
  ctx.drawImage(board, 0, 0);
  const activeDraft = gesture ? rectangle(gesture.start, gesture.end) : draft;
  drawFrames(ctx, ui.canvas.width, ui.canvas.height, state.base, state.regions, activeDraft);
}

ui.canvas.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0 || state.active || gesture || draft) return;
  if (state.regions.length >= limits.regions) { feedback(messages.REGION_LIMIT, true); return; }
  const start = point(event);
  gesture = {start, end: start, id: event.pointerId};
  ui.canvas.setPointerCapture(event.pointerId);
  feedback();
});
ui.canvas.addEventListener('pointermove', event => {
  if (gesture?.id !== event.pointerId) return;
  gesture.end = point(event);
  if (!frameRequest) frameRequest = requestAnimationFrame(paintRegions);
});
ui.canvas.addEventListener('pointerup', event => {
  if (gesture?.id !== event.pointerId) return;
  draft = rectangle(gesture.start, point(event));
  gesture = null;
  paintRegions();
  renderRegions();
  if (draft) ui.label.focus();
});
function interruptDrawing(event) {
  if (gesture?.id !== event.pointerId) return;
  gesture = null;
  paintRegions();
}
ui.canvas.addEventListener('pointercancel', interruptDrawing);
ui.canvas.addEventListener('lostpointercapture', interruptDrawing);

function invalidate() {
  priceRun?.abort();
  state.revision++;
  state.result = null;
  ui.resultCanvas.width = ui.resultCanvas.height = 0;
}

function clearDraft() {
  draft = null;
  ui.regionForm.reset();
  ui.priceField.hidden = true;
  demoPricePrefilled = false;
  feedback();
  paintRegions();
  renderRegions();
}
$('#cancel-region').addEventListener('click', clearDraft);
ui.label.addEventListener('input', () => {
  ui.priceField.hidden = !isPriceLabel(ui.label.value);
  if (!ui.priceField.hidden && state.demo && !demoPricePrefilled && ui.price.value === '') {
    ui.price.value = '400';
    demoPricePrefilled = true;
  }
});

function priceInputValue(label, input) {
  if (!isPriceLabel(label) || input.value.trim() === '') return null;
  const expected = parsePrice(input.value);
  if (expected !== null) return expected;
  feedback(messages.INVALID_PRICE, true);
  input.focus();
  return undefined;
}

ui.regionForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!draft) return;
  const region = {id: state.nextRegionId, label: ui.label.value.trim(), ...draft};
  if (!validRegion(region, state.base.width, state.base.height)) {
    feedback(messages.INVALID_REGION, true);
    return;
  }
  region.expectedPrice = priceInputValue(region.label, ui.price);
  if (region.expectedPrice === undefined) return;
  state.regions.push(region);
  state.nextRegionId++;
  invalidate();
  clearDraft();
});

function renderRegions() {
  ui.regionForm.hidden = !draft;
  $('#region-hint').hidden = Boolean(draft) || state.regions.length > 0;
  $('#demo-hint').hidden = !state.demo || Boolean(draft) || state.regions.length >= 2;
  ui.regions.replaceChildren();
  for (const region of state.regions) {
    const item = document.createElement('li');
    const title = document.createElement('label');
    title.textContent = 'Область ' + region.id;
    const input = document.createElement('input');
    input.value = region.label;
    title.append(input);
    const priceField = document.createElement('label');
    priceField.className = 'price-field';
    priceField.textContent = 'Ожидаемая цена, ₽';
    priceField.hidden = !isPriceLabel(region.label);
    const price = document.createElement('input');
    price.inputMode = 'decimal';
    price.maxLength = 18;
    price.placeholder = 'Необязательно';
    if (region.expectedPrice !== null) price.value = String(region.expectedPrice / 100).replace('.', ',');
    priceField.append(price);
    const actions = document.createElement('div');
    actions.className = 'actions';
    const rename = document.createElement('button');
    rename.type = 'button';
    rename.className = 'small secondary';
    rename.textContent = priceField.hidden ? 'Сохранить имя' : 'Сохранить';
    input.addEventListener('input', () => {
      priceField.hidden = !isPriceLabel(input.value);
      rename.textContent = priceField.hidden ? 'Сохранить имя' : 'Сохранить';
    });
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'small secondary';
    remove.textContent = 'Удалить';
    rename.addEventListener('click', () => {
      const edited = {...region, label: input.value.trim()};
      if (!validRegion(edited, state.base.width, state.base.height)) {
        feedback(messages.INVALID_REGION, true);
        return;
      }
      edited.expectedPrice = priceInputValue(edited.label, price);
      if (edited.expectedPrice === undefined || (region.label === edited.label && region.expectedPrice === edited.expectedPrice)) return;
      Object.assign(region, edited);
      if (!isPriceLabel(edited.label)) price.value = '';
      invalidate();
      feedback('Область сохранена.');
      updateControls();
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') rename.click();
    });
    price.addEventListener('keydown', event => {
      if (event.key === 'Enter') rename.click();
    });
    remove.addEventListener('click', () => {
      state.regions = state.regions.filter(value => value.id !== region.id);
      invalidate();
      feedback();
      paintRegions();
      renderRegions();
    });
    actions.append(rename, remove);
    item.append(title, priceField, actions);
    ui.regions.append(item);
  }
  updateControls();
}

ui.compare.addEventListener('click', async () => {
  if (!readyPair() || !state.regions.length || draft || state.active) return;
  let worker;
  try {
    priceRun?.abort();
    state.result = await run('compare', limits.compareMs, 'Сравниваем изображения…', operation => new Promise((resolve, reject) => {
      worker = new Worker(new URL('./compare-worker.js', import.meta.url), {type: 'module'});
      worker.addEventListener('message', ({data}) => {
        if (data.requestId !== operation.id || data.revision !== operation.revision) return;
        if (data.result.ok) resolve(data.result.data);
        else reject(new Error('Comparison failed'));
      });
      worker.addEventListener('error', () => reject(new Error('Worker failed')));
      worker.addEventListener('messageerror', () => reject(new Error('Worker message failed')));
      worker.postMessage({
        type: 'compare', requestId: operation.id, revision: operation.revision,
        width: state.base.width, height: state.base.height, regions: state.regions,
        baseRGBA: state.base.rgba, candidateRGBA: state.candidate.rgba,
      });
    }));
    state.view = 'diff';
    feedback();
    showStep('result');
    const regions = state.regions.filter(region => isPriceLabel(region.label));
    if (regions.length) void checkPrices(state.result, state.candidate, regions);
  } catch (error) {
    feedback(failureMessage(error, 'COMPARE_FAILED'), true);
  } finally {
    worker?.terminate();
  }
});

async function checkPrices(result, image, regions) {
  const controller = new AbortController();
  priceRun = controller;
  const refresh = () => {
    if (state.result === result && state.step === 'result') renderVerdicts();
  };
  result.prices = Object.create(null);
  try {
    const {recognizePrices} = await import('./price-ocr.js');
    await recognizePrices(image, regions, controller.signal, (id, value) => {
      result.prices[id] = value;
      refresh();
    });
  } catch {
    // The pixel-by-pixel result remains usable if the model cannot load or run.
  } finally {
    for (const {id} of regions) result.prices[id] ??= null;
    if (priceRun === controller) priceRun = null;
    refresh();
  }
}

function renderResult() {
  const image = state.view === 'base' ? state.base : state.candidate;
  const ctx = drawImage(ui.resultCanvas, image);
  sizeBoard(ui.resultCanvas);
  const {width, height} = ui.resultCanvas;
  if (state.view === 'diff') overlay(ctx, width, height, image, state.result.difference);
  drawFrames(ctx, width, height, image, state.regions);
  for (const button of views) button.setAttribute('aria-pressed', String(button.dataset.view === state.view));
  renderVerdicts();
}

function renderVerdicts() {
  ui.verdicts.replaceChildren();
  state.regions.forEach(({id, label, expectedPrice}, i) => {
    const item = document.createElement('li');
    const heading = document.createElement('strong');
    const verdict = document.createElement('span');
    const changed = state.result.regions[i].changed;
    heading.textContent = id + '. ' + label;
    verdict.textContent = verdictLabel(changed);
    verdict.classList.toggle('changed', changed);
    item.append(heading, verdict);
    if (isPriceLabel(label)) {
      const actual = state.result.prices?.[id];
      const detail = document.createElement('p');
      detail.className = 'price-result';
      if (actual != null && expectedPrice !== null) detail.classList.add(actual === expectedPrice ? 'match' : 'mismatch');
      detail.textContent = priceResultText(expectedPrice, actual);
      item.append(detail);
    }
    ui.verdicts.append(item);
  });
  const count = state.result.outsideChanged;
  ui.outside.classList.toggle('clear', count === 0);
  ui.outside.textContent = count
    ? 'Вне рамок изменилось ' + count.toLocaleString('ru-RU') + ' пикс. На макете они отмечены оранжевым.'
    : 'Вне рамок различий нет.';
  $('#zero').hidden = state.result.totalChanged !== 0;
}

ui.export.addEventListener('click', async () => {
  if (!state.result || state.active) return;
  try {
    const blob = await run('export', limits.exportMs, 'Готовим отчёт…', () => exportReport(state));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'maketcheck-report.png';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), limits.urlMs);
    feedback('Отчёт передан на скачивание.');
  } catch (error) {
    feedback(failureMessage(error, 'EXPORT_FAILED'), true);
  }
});

renderFiles();
