무료 로컬 OCR 번들 (v3)
- tesseract.js 5.1.1 (Apache-2.0) : tesseract.min.js, worker.min.js
- tesseract.js-core 5.1.1 (Apache-2.0) : tesseract-core-simd-lstm.wasm.js, tesseract-core-lstm.wasm.js
- 한국어 학습데이터 : kor.traineddata.gz (tessdata 4.0.0, tessdata.projectnaptha.com)
  · 브라우저가 OCR을 처음 실행할 때만 같은 사이트(draft/vendor/...)에서 받아옵니다.
  · 문서 이미지·인식 글자는 이 브라우저 메모리 안에서만 처리되며 외부로 전송되지 않습니다.
