export interface PreparedOcrImage {
  gray: Uint8Array;
  w: number;
  h: number;
  effectiveScale: number;
  rowInkCount: Uint32Array;
  rowMinX: Int32Array;
  rowMaxX: Int32Array;
  minY: number;
  maxY: number;
  isInvertedRow: Uint8Array;
}

export function computeTargetOcrScale(origW: number, origH: number): number {
  const maxPixels = 5_500_000;
  const maxDimW = 3400;
  const maxDimH = 2600;

  if (origW <= 0 || origH <= 0) return 1;

  let scale = origW > 2300 ? 1.35 : origW > 1800 ? 1.5 : origW > 1300 ? 1.75 : 2.0;
  if (origW * scale > maxDimW) scale = maxDimW / origW;
  if (origH * scale > maxDimH) scale = Math.min(scale, maxDimH / origH);
  if (origW * origH * scale * scale > maxPixels) {
    scale = Math.sqrt(maxPixels / (origW * origH));
  }

  // Só garante scale >= 1 se a imagem original couber nos limites máximos; caso contrário, reduz para evitar exaustão de memória
  const fitsWithinCaps =
    origW <= maxDimW && origH <= maxDimH && origW * origH <= maxPixels;
  return fitsWithinCaps ? Math.max(1, scale) : Math.max(0.05, scale);
}

/**
 * Pré-processamento em alta velocidade sobre buffer linear com varredura row-major contígua:
 * - Converte RGBA -> luminância com detecção automática de tema escuro SAP
 * - Detecta e inverte faixas contínuas de cabeçalho colorido/escuro com texto branco (ex.: SAP #6780B8)
 * - Aplica contraste adaptativo por linha preservando traços finos e sublinhados
 * - Remove linhas finas e bordas verticais longas de grade sem apagar caracteres adjacentes
 */
export function preprocessRgbaToGray(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  effectiveScale: number
): PreparedOcrImage {
  const totalPixels = w * h;
  const gray = new Uint8Array(totalPixels);

  const sampleStep = Math.max(1, Math.floor(totalPixels / 4000));
  const samples = new Uint8Array(Math.ceil(totalPixels / sampleStep));
  let sampleIdx = 0;

  for (let i = 0; i < totalPixels; i++) {
    const idx = i * 4;
    const lum = (77 * data[idx] + 150 * data[idx + 1] + 29 * data[idx + 2]) >> 8;
    gray[i] = lum;
    if (i % sampleStep === 0 && sampleIdx < samples.length) {
      samples[sampleIdx++] = lum;
    }
  }

  const sampleView = samples.subarray(0, sampleIdx);
  sampleView.sort();
  const medianLum = sampleView[sampleIdx >> 1] ?? 200;
  if (medianLum < 110) {
    for (let i = 0; i < totalPixels; i++) {
      gray[i] = 255 - gray[i];
    }
  }

  const rowStride = Math.max(1, Math.floor(w / 120));
  const rowVals = new Uint8Array(Math.ceil(w / rowStride));
  const rowMed = new Uint8Array(h);
  const rowP97 = new Uint8Array(h);

  for (let y = 0; y < h; y++) {
    let n = 0;
    const off = y * w;
    for (let x = 0; x < w; x += rowStride) {
      rowVals[n++] = gray[off + x];
    }
    const sub = rowVals.subarray(0, n);
    sub.sort();
    rowMed[y] = sub[n >> 1] ?? 255;
    rowP97[y] = sub[Math.floor(n * 0.97)] ?? 255;
  }

  // Identifica faixas horizontais inteiras de cabeçalhos coloridos (evita bordas escuras nas extremidades)
  const minBandH = Math.max(8, Math.round(8 * effectiveScale));
  const isInvertedRow = new Uint8Array(h);
  let bandHeaderStart = -1;
  for (let y = 0; y <= h; y++) {
    const inBand = y < h && rowMed[y] < 185;
    if (inBand && bandHeaderStart === -1) {
      bandHeaderStart = y;
    } else if (!inBand && bandHeaderStart !== -1) {
      if (y - bandHeaderStart >= minBandH) {
        let sumMed = 0;
        let maxP97 = 0;
        for (let ry = bandHeaderStart; ry < y; ry++) {
          sumMed += rowMed[ry];
          if (rowP97[ry] > maxP97) maxP97 = rowP97[ry];
        }
        const avgMed = sumMed / (y - bandHeaderStart);
        if (maxP97 > avgMed + 30) {
          isInvertedRow.fill(1, bandHeaderStart, y);
        }
      }
      bandHeaderStart = -1;
    }
  }

  for (let y = 0; y < h; y++) {
    const off = y * w;
    if (isInvertedRow[y]) {
      const darkCut = Math.min(185, rowMed[y] + 18);
      const textCut = Math.min(235, Math.max(darkCut + 20, rowMed[y] + 55));
      const span = Math.max(1, textCut - darkCut);
      for (let x = 0; x < w; x++) {
        const p = gray[off + x];
        if (p >= textCut) {
          gray[off + x] = 0;
        } else if (p <= darkCut) {
          gray[off + x] = 255;
        } else {
          gray[off + x] = (((textCut - p) * 255) / span) | 0;
        }
      }
      continue;
    }

    const whiteCut = Math.min(212, Math.max(175, rowMed[y] - 18));
    const blackCut = 48;
    const span = Math.max(1, whiteCut - blackCut);
    for (let x = 0; x < w; x++) {
      const v = gray[off + x];
      if (v >= whiteCut) {
        gray[off + x] = 255;
      } else if (v <= blackCut) {
        gray[off + x] = 0;
      } else {
        gray[off + x] = (((v - blackCut) * 255) / span) | 0;
      }
    }
  }

  // Remoção de linhas horizontais e bordas verticais de grade
  const minHorizRun = Math.max(30, Math.round(28 * effectiveScale));
  const minVertRun = Math.max(20, Math.round(14 * effectiveScale));
  const maxLineThickness = Math.max(3, Math.ceil(3 * effectiveScale));
  const tallGridThresh = Math.max(minVertRun * 2, Math.round(h * 0.16));
  const toErase = new Uint8Array(totalPixels);

  const rowHasLongRun = new Uint8Array(h);
  for (let y = 0; y < h; y++) {
    let run = 0;
    const off = y * w;
    for (let x = 0; x < w; x++) {
      if (gray[off + x] < 205) {
        run++;
        if (run >= minHorizRun) {
          rowHasLongRun[y] = 1;
          break;
        }
      } else {
        run = 0;
      }
    }
  }

  let bandStartY = -1;
  for (let y = 0; y <= h; y++) {
    const hasSeg = y < h && rowHasLongRun[y] === 1;
    if (hasSeg && bandStartY === -1) {
      bandStartY = y;
    } else if (!hasSeg && bandStartY !== -1) {
      if (y - bandStartY <= maxLineThickness) {
        for (let ry = bandStartY; ry < y; ry++) {
          let run = 0;
          const off = ry * w;
          for (let x = 0; x <= w; x++) {
            if (x < w && gray[off + x] < 205) {
              run++;
            } else {
              if (run >= minHorizRun) {
                toErase.fill(1, off + x - run, off + x);
              }
              run = 0;
            }
          }
        }
      }
      bandStartY = -1;
    }
  }

  // Varredura vertical em ordem row-major para maximizar localidade de cache L1/L2
  const colCurRun = new Uint32Array(w);
  const colMaxRun = new Uint32Array(w);
  for (let y = 0; y < h; y++) {
    const off = y * w;
    for (let x = 0; x < w; x++) {
      if (gray[off + x] < 220) {
        const r = colCurRun[x] + 1;
        colCurRun[x] = r;
        if (r > colMaxRun[x]) colMaxRun[x] = r;
      } else {
        colCurRun[x] = 0;
      }
    }
  }

  const eraseCols: number[] = [];
  let bandStartX = -1;
  for (let x = 0; x <= w; x++) {
    const hasSeg = x < w && colMaxRun[x] >= minVertRun;
    if (hasSeg && bandStartX === -1) {
      bandStartX = x;
    } else if (!hasSeg && bandStartX !== -1) {
      let bandMaxRun = 0;
      for (let cx = bandStartX; cx < x; cx++) {
        if (colMaxRun[cx] > bandMaxRun) bandMaxRun = colMaxRun[cx];
      }
      if (x - bandStartX <= maxLineThickness || bandMaxRun >= tallGridThresh) {
        for (let cx = bandStartX; cx < x; cx++) {
          eraseCols.push(cx);
        }
      }
      bandStartX = -1;
    }
  }

  if (eraseCols.length > 0) {
    const colRuns = new Uint32Array(eraseCols.length);
    for (let y = 0; y <= h; y++) {
      const off = y * w;
      for (let i = 0; i < eraseCols.length; i++) {
        const cx = eraseCols[i];
        if (y < h && gray[off + cx] < 220) {
          colRuns[i]++;
        } else {
          const run = colRuns[i];
          if (run >= minVertRun) {
            for (let k = y - run; k < y; k++) {
              toErase[k * w + cx] = 1;
            }
          }
          colRuns[i] = 0;
        }
      }
    }
  }

  // Passada única fundida: aplica apagamento de grade e coleta projeção de tinta por linha
  const rowInkCount = new Uint32Array(h);
  const rowMinX = new Int32Array(h).fill(w);
  const rowMaxX = new Int32Array(h).fill(-1);
  let minY = h;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const off = y * w;
    let cnt = 0;
    let rMin = w;
    let rMax = -1;
    for (let x = 0; x < w; x++) {
      const pIdx = off + x;
      let val = gray[pIdx];
      if (toErase[pIdx]) {
        val = 255;
        gray[pIdx] = 255;
      }
      if (val < 210) {
        cnt++;
        if (x < rMin) rMin = x;
        if (x > rMax) rMax = x;
      }
    }
    rowInkCount[y] = cnt;
    rowMinX[y] = rMin;
    rowMaxX[y] = rMax;
    if (cnt > 0) {
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  const pad = 8;
  if (maxY >= minY) {
    minY = Math.max(0, minY - pad);
    maxY = Math.min(h - 1, maxY + pad);
  }

  return {
    gray,
    w,
    h,
    effectiveScale,
    rowInkCount,
    rowMinX,
    rowMaxX,
    minY,
    maxY,
    isInvertedRow,
  };
}
