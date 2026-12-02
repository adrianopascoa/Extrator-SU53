import {
  computeTargetOcrScale,
  PreparedOcrImage,
  preprocessRgbaToGray,
} from '../utils/ocrImagePreprocessor';

export type PreprocessWorkerRequest =
  | {
      id: number;
      kind: 'rgba';
      width: number;
      height: number;
      scale: number;
      rgbaBuffer: ArrayBuffer;
    }
  | {
      id: number;
      kind: 'blob';
      blob: Blob;
    };

export type PreprocessWorkerResponse =
  | {
      id: number;
      ok: true;
      w: number;
      h: number;
      effectiveScale: number;
      minY: number;
      maxY: number;
      grayBuffer: ArrayBuffer;
      rowInkCountBuffer: ArrayBuffer;
      rowMinXBuffer: ArrayBuffer;
      rowMaxXBuffer: ArrayBuffer;
      isInvertedRowBuffer: ArrayBuffer;
    }
  | {
      id: number;
      ok: false;
      error: string;
    };

const workerScope = self as unknown as {
  onmessage: ((ev: MessageEvent<PreprocessWorkerRequest>) => void) | null;
  postMessage: (message: PreprocessWorkerResponse, transfer?: Transferable[]) => void;
};

async function handleBlobDecodeAndPrep(blob: Blob): Promise<PreparedOcrImage> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    throw new Error('OFFSCREEN_UNSUPPORTED');
  }

  const bitmap = await createImageBitmap(blob);
  try {
    const origW = bitmap.width;
    const origH = bitmap.height;
    if (
      !Number.isFinite(origW) ||
      !Number.isFinite(origH) ||
      origW <= 0 ||
      origH <= 0 ||
      origW > 32768 ||
      origH > 32768
    ) {
      throw new Error(
        'As dimensões da imagem excedem os limites suportados para processamento local.'
      );
    }

    const scale = computeTargetOcrScale(origW, origH);
    const w = Math.max(1, Math.min(3400, Math.round(origW * scale)));
    const h = Math.max(1, Math.min(2600, Math.round(origH * scale)));

    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('OFFSCREEN_UNSUPPORTED');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    return preprocessRgbaToGray(imgData.data, w, h, scale);
  } finally {
    bitmap.close();
  }
}

workerScope.onmessage = async (ev: MessageEvent<PreprocessWorkerRequest>) => {
  const req = ev.data;
  try {
    let prep: PreparedOcrImage;
    if (req.kind === 'blob') {
      prep = await handleBlobDecodeAndPrep(req.blob);
    } else {
      const rgba = new Uint8ClampedArray(req.rgbaBuffer);
      prep = preprocessRgbaToGray(rgba, req.width, req.height, req.scale);
    }

    const grayBuffer = prep.gray.buffer as ArrayBuffer;
    const rowInkCountBuffer = prep.rowInkCount.buffer as ArrayBuffer;
    const rowMinXBuffer = prep.rowMinX.buffer as ArrayBuffer;
    const rowMaxXBuffer = prep.rowMaxX.buffer as ArrayBuffer;
    const isInvertedRowBuffer = prep.isInvertedRow.buffer as ArrayBuffer;

    workerScope.postMessage(
      {
        id: req.id,
        ok: true,
        w: prep.w,
        h: prep.h,
        effectiveScale: prep.effectiveScale,
        minY: prep.minY,
        maxY: prep.maxY,
        grayBuffer,
        rowInkCountBuffer,
        rowMinXBuffer,
        rowMaxXBuffer,
        isInvertedRowBuffer,
      },
      [
        grayBuffer,
        rowInkCountBuffer,
        rowMinXBuffer,
        rowMaxXBuffer,
        isInvertedRowBuffer,
      ]
    );
  } catch (err) {
    workerScope.postMessage({
      id: req.id,
      ok: false,
      error:
        err instanceof Error
          ? err.message
          : 'Erro ao pré-processar a imagem no worker local.',
    });
  }
};
