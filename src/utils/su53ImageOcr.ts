import { createScheduler, createWorker, OEM, PSM, type Scheduler, type Worker as TesseractWorker } from 'tesseract.js';
import { LoadedFile } from '../types/su53';
import type {
  PreprocessWorkerRequest,
  PreprocessWorkerResponse,
} from '../workers/ocrPreprocess.worker';
import {
  computeTargetOcrScale,
  PreparedOcrImage,
  preprocessRgbaToGray,
} from './ocrImagePreprocessor';
import {
  extractUserCandidateFromText,
  INVALID_USER_TOKENS,
  OcrLine,
  OcrSU53Extraction,
  OcrWord,
  parseSu53Lines,
  stripDiacritics,
} from './su53TextEngine';

export { computeTargetOcrScale };
export type {
  OcrExtractedEntry,
  OcrLine,
  OcrSU53Extraction,
  OcrWord,
} from './su53TextEngine';
export {
  extractUserCandidateFromText,
  INVALID_USER_TOKENS,
  parseSu53Lines,
};

export interface OcrRgbaFrame {
  width: number;
  height: number;
  data: Uint8ClampedArray;
  sourceScale?: number;
}

interface OcrStrip {
  blob: Blob;
  xOffset: number;
  yOffset: number;
}

function getLocalOriginPrefix(): string {
  return typeof window !== 'undefined' && window.location?.origin
    ? window.location.origin
    : '';
}

function getOcrPoolSize(): number {
  if (typeof navigator !== 'undefined' && Number.isFinite(navigator.hardwareConcurrency)) {
    return Math.min(4, Math.max(2, navigator.hardwareConcurrency));
  }
  return 2;
}

function createAbortError(): DOMException {
  return new DOMException('Extração cancelada pelo usuário.', 'AbortError');
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      cleanup();
      reject(createAbortError());
    };
    const cleanup = () => {
      signal.removeEventListener('abort', onAbort);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (val) => {
        cleanup();
        resolve(val);
      },
      (err) => {
        cleanup();
        reject(err);
      }
    );
  });
}

let primaryWorkerPromise: Promise<TesseractWorker> | null = null;
let schedulerPromise: Promise<Scheduler> | null = null;
let schedulerReady = false;

let preprocessWorker: globalThis.Worker | null = null;
let preprocessWorkerDisabled = false;
let preprocessReqSeq = 0;
const pendingPreprocessJobs = new Map<
  number,
  { resolve: (prep: PreparedOcrImage) => void; reject: (err: Error) => void }
>();

function getPreprocessWorker(): globalThis.Worker | null {
  if (preprocessWorkerDisabled || typeof globalThis.Worker === 'undefined') {
    return null;
  }
  if (!preprocessWorker) {
    try {
      const worker = new globalThis.Worker(
        new URL('../workers/ocrPreprocess.worker.ts', import.meta.url),
        { type: 'module' }
      );
      worker.onmessage = (ev: MessageEvent<PreprocessWorkerResponse>) => {
        const msg = ev.data;
        const pending = pendingPreprocessJobs.get(msg.id);
        if (!pending) return;
        pendingPreprocessJobs.delete(msg.id);
        if (!msg.ok) {
          pending.reject(new Error(msg.error));
          return;
        }
        pending.resolve({
          gray: new Uint8Array(msg.grayBuffer),
          w: msg.w,
          h: msg.h,
          effectiveScale: msg.effectiveScale,
          rowInkCount: new Uint32Array(msg.rowInkCountBuffer),
          rowMinX: new Int32Array(msg.rowMinXBuffer),
          rowMaxX: new Int32Array(msg.rowMaxXBuffer),
          minY: msg.minY,
          maxY: msg.maxY,
          isInvertedRow: new Uint8Array(msg.isInvertedRowBuffer),
        });
      };
      worker.onerror = () => {
        preprocessWorkerDisabled = true;
        preprocessWorker = null;
        for (const [id, pending] of pendingPreprocessJobs.entries()) {
          pendingPreprocessJobs.delete(id);
          pending.reject(new Error('PREPROCESS_WORKER_FAILED'));
        }
      };
      preprocessWorker = worker;
    } catch {
      preprocessWorkerDisabled = true;
      return null;
    }
  }
  return preprocessWorker;
}

function dispatchToPreprocessWorker(
  request: PreprocessWorkerRequest,
  transfer: Transferable[],
  signal?: AbortSignal
): Promise<PreparedOcrImage> {
  const worker = getPreprocessWorker();
  if (!worker) {
    return Promise.reject(new Error('PREPROCESS_WORKER_FAILED'));
  }

  const promise = new Promise<PreparedOcrImage>((resolve, reject) => {
    pendingPreprocessJobs.set(request.id, { resolve, reject });
    try {
      worker.postMessage(request, transfer);
    } catch (err) {
      pendingPreprocessJobs.delete(request.id);
      reject(err instanceof Error ? err : new Error('PREPROCESS_WORKER_FAILED'));
    }
  });

  return raceWithAbort(promise, signal);
}

async function preprocessRgbaOffThread(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  effectiveScale: number,
  signal?: AbortSignal
): Promise<PreparedOcrImage> {
  throwIfAborted(signal);
  const worker = getPreprocessWorker();
  if (!worker) {
    return preprocessRgbaToGray(data, w, h, effectiveScale);
  }

  const isExactView =
    data.byteOffset === 0 && data.byteLength === data.buffer.byteLength;
  const rgbaBuffer = (
    isExactView
      ? data.buffer
      : data.slice().buffer
  ) as ArrayBuffer;

  const id = ++preprocessReqSeq;
  return dispatchToPreprocessWorker(
    {
      id,
      kind: 'rgba',
      width: w,
      height: h,
      scale: effectiveScale,
      rgbaBuffer,
    },
    [rgbaBuffer],
    signal
  );
}

async function spawnConfiguredWorker(): Promise<TesseractWorker> {
  const origin = getLocalOriginPrefix();
  const worker = await createWorker(
    'eng',
    OEM.LSTM_ONLY,
    {
      workerPath: `${origin}/tesseract/worker/worker.min.js`,
      corePath: `${origin}/tesseract/core`,
      langPath: `${origin}/tesseract/lang`,
    },
    {
      load_system_dawg: '0',
      load_freq_dawg: '0',
      load_punc_dawg: '0',
      load_number_dawg: '0',
    }
  );
  await worker.setParameters({
    user_defined_dpi: '300',
    preserve_interword_spaces: '1',
    tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
    tessedit_do_invert: '0',
  });
  return worker;
}

function getPrimaryWorker(): Promise<TesseractWorker> {
  if (!primaryWorkerPromise) {
    primaryWorkerPromise = spawnConfiguredWorker().catch((err) => {
      primaryWorkerPromise = null;
      throw err;
    });
  }
  return primaryWorkerPromise;
}

function getOcrScheduler(): Promise<Scheduler> {
  if (!schedulerPromise) {
    schedulerPromise = (async () => {
      const scheduler = createScheduler();
      // Aguarda o worker primário baixar/gravar o eng.traineddata.gz no cache local antes de inicializar os demais em paralelo
      const w1 = await getPrimaryWorker();
      scheduler.addWorker(w1);

      const extraCount = getOcrPoolSize() - 1;
      if (extraCount > 0) {
        const extraWorkers = await Promise.all(
          Array.from({ length: extraCount }, () => spawnConfiguredWorker())
        );
        extraWorkers.forEach((w) => scheduler.addWorker(w));
      }

      schedulerReady = true;
      return scheduler;
    })().catch((err) => {
      schedulerPromise = null;
      schedulerReady = false;
      throw err;
    });
  }
  return schedulerPromise;
}

/**
 * Pré-aquece o pool de workers OCR e o worker de pré-processamento em segundo plano
 * assim que uma imagem ou PDF entra na fila.
 */
export function warmUpOcrWorker(): void {
  void getPreprocessWorker();
  void getOcrScheduler().catch(() => {
    // Falhas transitórias serão tratadas no momento da extração
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível decodificar a imagem selecionada.'));
    img.src = src;
  });
}

/**
 * Codifica buffer grayscale em formato binário P5 (PGM) sem compressão PNG:
 * leva < 2 ms na thread principal (vs 1-4 s de canvas.toBlob PNG) e é lido
 * diretamente em memória pelo Leptonica/Tesseract WASM.
 */
function encodeGrayscalePgmBlob(gray: Uint8Array, width: number, height: number): Blob {
  const headerBytes = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`);
  const pgm = new Uint8Array(headerBytes.length + gray.length);
  pgm.set(headerBytes, 0);
  pgm.set(gray, headerBytes.length);
  return new Blob([pgm], { type: 'image/x-portable-graymap' });
}



function findCleanHorizontalCuts(
  prep: PreparedOcrImage,
  startY: number,
  endY: number,
  desiredStrips: number
): number[] {
  const cuts: number[] = [startY];
  const spanH = endY - startY;
  if (desiredStrips <= 1 || spanH < 240) {
    cuts.push(endY);
    return cuts;
  }

  const searchWindow = Math.min(180, Math.floor(spanH / (desiredStrips * 1.5)));
  for (let s = 1; s < desiredStrips; s++) {
    const targetY = Math.round(startY + (spanH * s) / desiredStrips);
    let bestY = -1;
    for (let d = 0; d < searchWindow; d++) {
      if (targetY + d < endY - 24 && prep.rowInkCount[targetY + d] <= 2) {
        bestY = targetY + d;
        break;
      }
      if (
        targetY - d > cuts[cuts.length - 1] + 24 &&
        prep.rowInkCount[targetY - d] <= 2
      ) {
        bestY = targetY - d;
        break;
      }
    }
    if (bestY !== -1 && bestY > cuts[cuts.length - 1] + 20) {
      cuts.push(bestY);
    }
  }
  cuts.push(endY);
  return cuts;
}

function sliceStripFromGray(
  prep: PreparedOcrImage,
  sy0: number,
  sy1: number,
  cropLeftX = 0
): OcrStrip | null {
  let sx0 = prep.w;
  let sx1 = -1;
  for (let y = sy0; y < sy1; y++) {
    if (prep.rowMaxX[y] >= 0) {
      const rMin = Math.max(cropLeftX, prep.rowMinX[y]);
      if (rMin < sx0) sx0 = rMin;
      if (prep.rowMaxX[y] > sx1) sx1 = prep.rowMaxX[y];
    }
  }
  if (sx1 < sx0) return null;

  const pad = 8;
  sx0 = Math.max(cropLeftX, sx0 - pad);
  sx1 = Math.min(prep.w - 1, sx1 + pad);
  const sw = sx1 - sx0 + 1;
  const sh = sy1 - sy0;
  if (sw <= 0 || sh <= 0) return null;

  const buf = new Uint8Array(sw * sh);
  for (let y = 0; y < sh; y++) {
    const srcOff = (sy0 + y) * prep.w + sx0;
    buf.set(prep.gray.subarray(srcOff, srcOff + sw), y * sw);
  }
  return {
    blob: encodeGrayscalePgmBlob(buf, sw, sh),
    xOffset: sx0,
    yOffset: sy0,
  };
}

function hasColumnInkInTail(
  prep: PreparedOcrImage,
  sy0: number,
  sy1: number,
  colX0: number,
  colX1: number
): boolean {
  const xStart = Math.max(0, Math.floor(colX0));
  const xEnd = Math.min(prep.w - 1, Math.ceil(colX1));
  if (xEnd <= xStart) return false;
  let darkPixels = 0;
  for (let y = sy0; y < sy1; y += 2) {
    const off = y * prep.w;
    for (let x = xStart; x <= xEnd; x += 2) {
      if (prep.gray[off + x] < 180) {
        darkPixels++;
        if (darkPixels >= 6) return true;
      }
    }
  }
  return false;
}

function detectTailCropLeftX(
  s0Lines: OcrLine[],
  prep: PreparedOcrImage,
  s0End: number
): number {
  for (const line of s0Lines) {
    const normLine = stripDiacritics(line.text).toLowerCase();
    if (
      !/(?:campo|campa|carmpo|camno|lampa|field|valor|vakor|nalor|talor|vator|valer|value)/.test(
        normLine
      )
    ) {
      continue;
    }

    const words = line.words || [];
    let objWord: OcrWord | null = null;
    for (const wd of words) {
      const clean = stripDiacritics(
        wd.text.replace(/^[,.;:"'!~`|[\](){}<>]+|[,.;:"'!~`|[\](){}<>]+$/g, '')
      ).toLowerCase();
      if (
        /^(?:[o0]b[ij1l]?[e3]t[o0a]|ob[ij]ect|objct|obiete|onieta|obieto|obdjeto|objelo|ojeto)$/.test(
          clean
        )
      ) {
        objWord = wd;
        break;
      }
    }
    if (!objWord) continue;

    // Preserva eventual coluna "Verificação para usuário" à esquerda de Objeto somente se ela tiver dados nas linhas
    let userColStartX = -1;
    for (let i = 0; i < words.length; i++) {
      if (words[i].x0 >= objWord.x0) break;
      const t = stripDiacritics(words[i].text).toLowerCase();
      if (/^(?:verif|usuario|user)/.test(t)) {
        const nextX0 = i + 1 < words.length ? words[i + 1].x0 : objWord.x0;
        if (nextX0 <= objWord.x0) {
          userColStartX = words[i].x0;
          break;
        }
      }
    }

    if (
      userColStartX >= 0 &&
      hasColumnInkInTail(
        prep,
        s0End,
        prep.maxY + 1,
        Math.max(0, userColStartX - 8),
        objWord.x0 - 12 * prep.effectiveScale
      )
    ) {
      return Math.max(0, Math.floor(userColStartX - 16 * prep.effectiveScale));
    }

    return Math.max(0, Math.floor(objWord.x0 - 20 * prep.effectiveScale));
  }

  return 0;
}

async function prepareImageElementToGray(
  img: HTMLImageElement,
  signal?: AbortSignal
): Promise<PreparedOcrImage> {
  if (
    !Number.isFinite(img.width) ||
    !Number.isFinite(img.height) ||
    img.width <= 0 ||
    img.height <= 0 ||
    img.width > 32768 ||
    img.height > 32768
  ) {
    throw new Error('As dimensões da imagem excedem os limites suportados para processamento local.');
  }

  const scale = computeTargetOcrScale(img.width, img.height);
  const w = Math.max(1, Math.min(3400, Math.round(img.width * scale)));
  const h = Math.max(1, Math.min(2600, Math.round(img.height * scale)));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Não foi possível inicializar o contexto gráfico para OCR local.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  const data = ctx.getImageData(0, 0, w, h).data;
  canvas.width = 0;
  canvas.height = 0;

  return preprocessRgbaOffThread(data, w, h, scale, signal);
}

/**
 * Reconstrói linhas visuais diretamente dos TSVs das faixas,
 * reajustando coordenadas X/Y pelo deslocamento da faixa, separando resíduos de borda '|'
 * e agrupando palavras na mesma linha visual.
 */
function parseStripTsvsToLines(
  stripResults: Array<{ xOffset: number; yOffset: number; tsv: string }>
): { lines: OcrLine[]; fullText: string } {
  const words: OcrWord[] = [];

  for (const { xOffset, yOffset, tsv } of stripResults) {
    if (!tsv) continue;
    const rawLines = tsv.split('\n');
    for (let i = 1; i < rawLines.length; i++) {
      const cols = rawLines[i].split('\t');
      if (cols.length < 12 || cols[0] !== '5') continue;

      const text = cols.slice(11).join('\t').trim();
      if (!text) continue;
      if (/^[~|¦`'"\\]+$/.test(text)) continue;

      const x0 = Number(cols[6]) + xOffset;
      const y0 = Number(cols[7]) + yOffset;
      const wd = Number(cols[8]);
      const ht = Number(cols[9]);
      const confidence = Number(cols[10]);

      if (!Number.isFinite(x0) || !Number.isFinite(y0) || wd <= 0 || ht <= 0) continue;

      if (text.includes('|')) {
        const totalLen = Math.max(1, text.length);
        const regex = /[^|]+/g;
        let match: RegExpExecArray | null;
        while ((match = regex.exec(text)) !== null) {
          const part = match[0].trim();
          if (!part || /^[~¦`'"\\]+$/.test(part)) continue;
          const px0 = x0 + (match.index / totalLen) * wd;
          const px1 = x0 + ((match.index + part.length) / totalLen) * wd;
          words.push({
            text: part,
            x0: px0,
            y0,
            x1: Math.max(px0 + 2, px1),
            y1: y0 + ht,
            h: ht,
            confidence: Number.isFinite(confidence) ? confidence : 0,
          });
        }
        continue;
      }

      words.push({
        text,
        x0,
        y0,
        x1: x0 + wd,
        y1: y0 + ht,
        h: ht,
        confidence: Number.isFinite(confidence) ? confidence : 0,
      });
    }
  }

  words.sort((a, b) => a.y0 + a.y1 - (b.y0 + b.y1) || a.x0 - b.x0);

  const rowGroups: Array<{ midY: number; avgH: number; words: OcrWord[] }> = [];
  for (const wd of words) {
    const mid = (wd.y0 + wd.y1) / 2;
    const last = rowGroups[rowGroups.length - 1];
    if (last && Math.abs(mid - last.midY) <= Math.max(8, last.avgH * 0.55)) {
      const count = last.words.length;
      last.words.push(wd);
      last.midY = (last.midY * count + mid) / (count + 1);
      last.avgH = (last.avgH * count + wd.h) / (count + 1);
    } else {
      rowGroups.push({ midY: mid, avgH: wd.h, words: [wd] });
    }
  }

  const lines: OcrLine[] = rowGroups.map((group) => {
    group.words.sort((a, b) => a.x0 - b.x0);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const wd of group.words) {
      if (wd.x0 < minX) minX = wd.x0;
      if (wd.x1 > maxX) maxX = wd.x1;
      if (wd.y0 < minY) minY = wd.y0;
      if (wd.y1 > maxY) maxY = wd.y1;
    }
    return {
      text: group.words.map((w) => w.text).join(' '),
      x0: minX,
      x1: maxX,
      y0: minY,
      y1: maxY,
      words: group.words,
    };
  });

  return {
    lines,
    fullText: lines.map((l) => l.text).join('\n'),
  };
}

const OCR_OUTPUT_OPTIONS = { text: false, tsv: true, blocks: false };

async function recognizePreparedImage(
  prep: PreparedOcrImage,
  desiredTailStrips: number,
  signal?: AbortSignal
): Promise<OcrSU53Extraction> {
  throwIfAborted(signal);

  if (prep.maxY < prep.minY) {
    const fallbackStrip: OcrStrip = {
      blob: encodeGrayscalePgmBlob(prep.gray, prep.w, prep.h),
      xOffset: 0,
      yOffset: 0,
    };
    const worker = schedulerReady ? null : await raceWithAbort(getPrimaryWorker(), signal);
    const res = worker
      ? await raceWithAbort(worker.recognize(fallbackStrip.blob, {}, OCR_OUTPUT_OPTIONS), signal)
      : await raceWithAbort(
          (await raceWithAbort(getOcrScheduler(), signal)).addJob(
            'recognize',
            fallbackStrip.blob,
            {},
            OCR_OUTPUT_OPTIONS
          ),
          signal
        );
    throwIfAborted(signal);
    const { lines, fullText } = parseStripTsvsToLines([
      { xOffset: 0, yOffset: 0, tsv: res.data.tsv || '' },
    ]);
    return parseSu53Lines(lines, fullText);
  }

  const cropH = prep.maxY - prep.minY + 1;

  // Para capturas curtas (ex.: 2-5 linhas), executa 1-2 faixas diretas sem sobrecarga de 2 estágios
  if (cropH < 660 || desiredTailStrips <= 1) {
    const stripCount = cropH >= 480 ? Math.min(2, Math.max(1, desiredTailStrips)) : 1;
    const cuts = findCleanHorizontalCuts(prep, prep.minY, prep.maxY + 1, stripCount);
    const strips: OcrStrip[] = [];
    for (let s = 0; s < cuts.length - 1; s++) {
      const st = sliceStripFromGray(prep, cuts[s], cuts[s + 1], 0);
      if (st) strips.push(st);
    }
    if (strips.length === 0) {
      strips.push({
        blob: encodeGrayscalePgmBlob(prep.gray, prep.w, prep.h),
        xOffset: 0,
        yOffset: 0,
      });
    }

    if (strips.length === 1 && !schedulerReady) {
      const worker = await raceWithAbort(getPrimaryWorker(), signal);
      void getOcrScheduler().catch(() => {});
      const res = await raceWithAbort(
        worker.recognize(strips[0].blob, {}, OCR_OUTPUT_OPTIONS),
        signal
      );
      throwIfAborted(signal);
      const { lines, fullText } = parseStripTsvsToLines([
        { xOffset: strips[0].xOffset, yOffset: strips[0].yOffset, tsv: res.data.tsv || '' },
      ]);
      return parseSu53Lines(lines, fullText);
    }

    const scheduler = await raceWithAbort(getOcrScheduler(), signal);
    const results = await raceWithAbort(
      Promise.all(
        strips.map((st) => scheduler.addJob('recognize', st.blob, {}, OCR_OUTPUT_OPTIONS))
      ),
      signal
    );
    throwIfAborted(signal);
    const { lines, fullText } = parseStripTsvsToLines(
      results.map((res, idx) => ({
        xOffset: strips[idx].xOffset,
        yOffset: strips[idx].yOffset,
        tsv: res.data.tsv || '',
      }))
    );
    return parseSu53Lines(lines, fullText);
  }

  // Estágio 1: Faixa superior (cabeçalho do usuário + título da tabela ALV) em largura total
  let targetS0End =
    prep.minY + Math.min(Math.round(cropH * 0.46), Math.round(350 * prep.effectiveScale));

  // Se houver uma faixa de cabeçalho colorida invertida (ex.: cabeçalho azul ALV #6780B8), encerra Faixa 0 na folga logo após ela
  let snappedToHeaderBand = false;
  const bandSearchMinY = prep.minY + Math.round(cropH * 0.14);
  for (let y = targetS0End - 20; y >= bandSearchMinY; y--) {
    if (prep.isInvertedRow[y] === 1) {
      targetS0End = Math.min(targetS0End, y + Math.round(4 * prep.effectiveScale));
      snappedToHeaderBand = true;
      break;
    }
  }

  let s0End = Math.min(prep.maxY - 60, targetS0End);
  const searchWin = snappedToHeaderBand
    ? Math.max(12, Math.round(14 * prep.effectiveScale))
    : Math.min(120, Math.floor(cropH * 0.12));
  for (let d = 0; d <= searchWin; d++) {
    if (targetS0End + d < prep.maxY - 60 && prep.rowInkCount[targetS0End + d] <= 2) {
      s0End = targetS0End + d;
      break;
    }
    if (!snappedToHeaderBand && targetS0End - d > prep.minY + 180 && prep.rowInkCount[targetS0End - d] <= 2) {
      s0End = targetS0End - d;
      break;
    }
  }

  const s0Strip =
    sliceStripFromGray(prep, prep.minY, s0End, 0) ?? {
      blob: encodeGrayscalePgmBlob(prep.gray, prep.w, prep.h),
      xOffset: 0,
      yOffset: 0,
    };

  let s0Tsv = '';
  if (!schedulerReady) {
    // Executa Faixa 0 imediatamente no worker primário enquanto o restante do pool aquece em paralelo
    const schedulerWarmup = getOcrScheduler().catch(() => null);
    const primary = await raceWithAbort(getPrimaryWorker(), signal);
    const s0Res = await raceWithAbort(
      primary.recognize(s0Strip.blob, {}, OCR_OUTPUT_OPTIONS),
      signal
    );
    s0Tsv = s0Res.data.tsv || '';
    await raceWithAbort(schedulerWarmup, signal);
  } else {
    const scheduler = await raceWithAbort(getOcrScheduler(), signal);
    const s0Res = await raceWithAbort(
      scheduler.addJob('recognize', s0Strip.blob, {}, OCR_OUTPUT_OPTIONS),
      signal
    );
    s0Tsv = s0Res.data.tsv || '';
  }

  throwIfAborted(signal);
  const s0Parsed = parseStripTsvsToLines([
    { xOffset: s0Strip.xOffset, yOffset: s0Strip.yOffset, tsv: s0Tsv },
  ]);

  // Estágio 2: Recorta colunas redundantes à esquerda da coluna "Objeto" nas faixas seguintes
  const tailCropLeftX = detectTailCropLeftX(s0Parsed.lines, prep, s0End);
  const tailCuts = findCleanHorizontalCuts(prep, s0End, prep.maxY + 1, desiredTailStrips);
  const tailStrips: OcrStrip[] = [];
  for (let s = 0; s < tailCuts.length - 1; s++) {
    const st = sliceStripFromGray(prep, tailCuts[s], tailCuts[s + 1], tailCropLeftX);
    if (st) tailStrips.push(st);
  }

  if (tailStrips.length === 0) {
    return parseSu53Lines(s0Parsed.lines, s0Parsed.fullText);
  }

  const scheduler = await raceWithAbort(getOcrScheduler(), signal);
  const tailResults = await raceWithAbort(
    Promise.all(
      tailStrips.map((st) => scheduler.addJob('recognize', st.blob, {}, OCR_OUTPUT_OPTIONS))
    ),
    signal
  );

  throwIfAborted(signal);
  const { lines, fullText } = parseStripTsvsToLines([
    { xOffset: s0Strip.xOffset, yOffset: s0Strip.yOffset, tsv: s0Tsv },
    ...tailResults.map((res, idx) => ({
      xOffset: tailStrips[idx].xOffset,
      yOffset: tailStrips[idx].yOffset,
      tsv: res.data.tsv || '',
    })),
  ]);

  return parseSu53Lines(lines, fullText);
}

async function prepareImageFileGray(
  imageFile: LoadedFile,
  signal?: AbortSignal
): Promise<PreparedOcrImage> {
  throwIfAborted(signal);

  const canDecodeInWorker =
    typeof OffscreenCanvas !== 'undefined' &&
    typeof createImageBitmap === 'function' &&
    getPreprocessWorker() !== null;

  if (canDecodeInWorker && (imageFile.sourceFile || imageFile.previewUrl)) {
    try {
      const blob = imageFile.sourceFile
        ? imageFile.sourceFile
        : await raceWithAbort(fetch(imageFile.previewUrl!).then((r) => r.blob()), signal);
      throwIfAborted(signal);
      const id = ++preprocessReqSeq;
      return await dispatchToPreprocessWorker({ id, kind: 'blob', blob }, [], signal);
    } catch (err) {
      if (
        signal?.aborted ||
        (err instanceof Error && err.name === 'AbortError') ||
        (typeof DOMException !== 'undefined' &&
          err instanceof DOMException &&
          err.name === 'AbortError')
      ) {
        throw err;
      }
      // Fallback para decodificação via HTMLImageElement caso o formato não seja aceito por createImageBitmap
    }
  }

  const src =
    imageFile.previewUrl ||
    (imageFile.base64
      ? `data:${imageFile.mimeType || 'image/png'};base64,${imageFile.base64}`
      : '');

  if (!src) {
    throw new Error(`A imagem "${imageFile.name}" não possui conteúdo legível.`);
  }

  const img = await raceWithAbort(loadImageElement(src), signal);
  throwIfAborted(signal);
  return prepareImageElementToGray(img, signal);
}

/**
 * Executa OCR direto sobre um frame RGBA já extraído/renderizado (ex.: página de PDF),
 * evitando compressão PNG, decodificação de imagem e re-escalonamento duplicado.
 */
export async function extractSU53FromRgbaFrame(
  frame: OcrRgbaFrame,
  signal?: AbortSignal
): Promise<OcrSU53Extraction> {
  throwIfAborted(signal);
  const poolSize = getOcrPoolSize();
  const desiredTailStrips =
    frame.height >= 1600
      ? Math.min(5, Math.max(poolSize, Math.ceil(frame.height / 450)))
      : poolSize;

  const prep = await preprocessRgbaOffThread(
    frame.data,
    frame.width,
    frame.height,
    frame.sourceScale ?? 1.5,
    signal
  );

  return recognizePreparedImage(prep, desiredTailStrips, signal);
}

export async function extractSU53DataFromSingleImage(
  imageFile: LoadedFile,
  signal?: AbortSignal
): Promise<OcrSU53Extraction> {
  throwIfAborted(signal);
  const poolSize = getOcrPoolSize();
  const warmupPromise = schedulerReady ? null : getPrimaryWorker().catch(() => null);
  const prep = await prepareImageFileGray(imageFile, signal);
  if (warmupPromise) await raceWithAbort(warmupPromise, signal);
  return recognizePreparedImage(prep, poolSize, signal);
}

export async function extractSU53DataFromImages(
  imageFiles: LoadedFile[],
  signal?: AbortSignal
): Promise<OcrSU53Extraction[]> {
  if (imageFiles.length === 0) return [];
  throwIfAborted(signal);

  const poolSize = getOcrPoolSize();
  const tailStripsPerImage =
    imageFiles.length === 1
      ? poolSize
      : Math.max(2, Math.ceil(poolSize / imageFiles.length));

  const warmupPromise = schedulerReady ? null : getPrimaryWorker().catch(() => null);
  const preparedImages = await Promise.all(
    imageFiles.map((file) => prepareImageFileGray(file, signal))
  );
  if (warmupPromise) await raceWithAbort(warmupPromise, signal);

  return Promise.all(
    preparedImages.map((prep) => recognizePreparedImage(prep, tailStripsPerImage, signal))
  );
}
