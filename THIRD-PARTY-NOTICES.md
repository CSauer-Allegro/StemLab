# Third-party notices

## Signalsmith Stretch (JS/WASM release, v1.3.2)
https://signalsmith-audio.co.uk/code/stretch/ — used for speed and key changes.

MIT License

Copyright (c) Geraint Luff / Signalsmith Audio Ltd.

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

Change made for StemLab: the AudioWorklet module loads from a data: URL when the page is opened as a local file (offline copy), because browsers block blob: worklets there.

## unblend (v1.0.2) — https://github.com/Ryan5453/unblend
Browser pipeline for the "✂️ Split" feature. MIT License, Copyright (c) Meta Platforms, Inc. and affiliates (see `split/unblend/LICENSE`). Changed for StemLab: the ONNX worker imports the bundled runtime from `split/ort/`.

## ONNX Runtime Web (v1.26.0) — https://github.com/microsoft/onnxruntime
Runs the separation model (WebGPU or WebAssembly). MIT License, Copyright (c) Microsoft Corporation.

## Separation models (not included in this repository)
Demucs v4 HTDemucs models by Meta AI (https://github.com/facebookresearch/demucs), in ONNX form published by the unblend project on Hugging Face. They are downloaded by the browser only when a user starts a split, and cached on that computer. Model terms: see the unblend and Demucs projects.
