# Распознавание цены

- `tesseract.min.js`, `worker.min.js` — браузерные сборки [Tesseract.js 6.0.1](https://github.com/naptha/tesseract.js/tree/v6.0.1) из npm, Apache-2.0.
- `tesseract-core-*-lstm.wasm.js` — сборки [Tesseract.js Core 6.0.0](https://www.npmjs.com/package/tesseract.js-core/v/6.0.0) из npm, Apache-2.0. В обычных браузерах выбирается подходящая WASM-сборка с учётом поддержки SIMD.
- `rus.traineddata.gz` — русская модель LSTM из [tessdata_fast 4.1.0](https://github.com/tesseract-ocr/tessdata_fast/tree/4.1.0), сжатая gzip, Apache-2.0.

Браузер получает эти файлы с того же сайта при первой проверке цены.
