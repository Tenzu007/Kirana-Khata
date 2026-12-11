/**
 * Kirana Khata - Pure Offline ISO/IEC 18004 QR Code Generator & UPI Helpers
 * Zero external network calls or libraries: encodes UPI links locally into scannable SVG QRs.
 */

// ─── UPI Validation, Parsing & URI Builder ───────────────────────────────────
const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/;

export function isValidUpiId(upiId) {
  return UPI_ID_REGEX.test(String(upiId || '').trim());
}

/** Decode `pa` (UPI ID) and optional `pn` from a scanned UPI QR payload */
export function parseUpiUri(rawText) {
  const txt = String(rawText || '').trim();
  if (!txt) return null;

  // Support either full upi://pay?pa=... URL or plain name@handle
  if (isValidUpiId(txt)) {
    return { pa: txt.toLowerCase(), pn: '' };
  }

  try {
    const queryIdx = txt.indexOf('?');
    if (queryIdx !== -1 && /upi:\/\//i.test(txt)) {
      const params = new URLSearchParams(txt.slice(queryIdx + 1));
      const pa = (params.get('pa') || '').trim();
      const pn = (params.get('pn') || '').trim();
      if (isValidUpiId(pa)) return { pa, pn };
    }
  } catch (_) {}

  const match = txt.match(/pa=([^&\s]+)/i);
  if (match) {
    const pa = decodeURIComponent(match[1]).trim();
    if (isValidUpiId(pa)) return { pa, pn: '' };
  }
  return null;
}

/** Build standard NPCI UPI intent link */
export function buildUpiPayLink({ pa, pn = 'Ramesh Kirana', am = 0, note = 'Kirana Khata' }) {
  const cleanPa = String(pa || '').trim();
  if (!isValidUpiId(cleanPa)) return '';
  const cleanPn = String(pn || 'Ramesh Kirana').trim();
  const cleanAmt = Math.max(0, Number(am) || 0);
  const params = new URLSearchParams();
  params.set('pa', cleanPa);
  params.set('pn', cleanPn);
  if (cleanAmt > 0) params.set('am', cleanAmt.toFixed(2).replace(/\.00$/, ''));
  params.set('cu', 'INR');
  if (note) params.set('tn', String(note).slice(0, 50));
  // Preserve readable unencoded '@' in pa for maximum UPI app scanner compatibility
  return `upi://pay?${params.toString().replace(/%40/g, '@')}`;
}

// ─── GF(256) Math & Reed-Solomon Error Correction (ISO 18004) ────────────────
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(deg) {
  let poly = [1];
  for (let i = 0; i < deg; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const root = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], root);
    }
    poly = next;
  }
  return poly;
}

function rsRemainder(dataBytes, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(ecLen);
  for (const byte of dataBytes) {
    const factor = byte ^ res[0];
    res.copyWithin(0, 1);
    res[ecLen - 1] = 0;
    for (let j = 0; j < ecLen; j++) {
      res[j] ^= gfMul(gen[j + 1], factor);
    }
  }
  return Array.from(res);
}

// Version 1..10 Byte-mode specifications at ECC Level M (format EC bits = 00)
const VERSION_SPECS_M = [
  null,
  { ver: 1, size: 21, dataBytes: 16, ecPerBlock: 10, blocks: [[1, 16]], align: [] },
  { ver: 2, size: 25, dataBytes: 28, ecPerBlock: 16, blocks: [[1, 28]], align: [6, 18] },
  { ver: 3, size: 29, dataBytes: 44, ecPerBlock: 26, blocks: [[1, 44]], align: [6, 22] },
  { ver: 4, size: 33, dataBytes: 64, ecPerBlock: 18, blocks: [[2, 32]], align: [6, 26] },
  { ver: 5, size: 37, dataBytes: 86, ecPerBlock: 24, blocks: [[2, 43]], align: [6, 30] },
  { ver: 6, size: 41, dataBytes: 108, ecPerBlock: 16, blocks: [[4, 27]], align: [6, 34] },
  { ver: 7, size: 45, dataBytes: 124, ecPerBlock: 18, blocks: [[4, 31]], align: [6, 22, 38] },
  { ver: 8, size: 49, dataBytes: 154, ecPerBlock: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
  { ver: 9, size: 53, dataBytes: 182, ecPerBlock: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
  { ver: 10, size: 57, dataBytes: 216, ecPerBlock: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] }
];

function encodeByteData(text) {
  const bytes = new TextEncoder().encode(text);
  let spec = null;
  for (let v = 1; v < VERSION_SPECS_M.length; v++) {
    const countBits = v <= 9 ? 8 : 16;
    const capBits = VERSION_SPECS_M[v].dataBytes * 8;
    if (4 + countBits + bytes.length * 8 <= capBits) {
      spec = VERSION_SPECS_M[v];
      break;
    }
  }
  if (!spec) throw new Error('QR payload too long for Versions 1-10');

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, spec.ver <= 9 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);

  const capBits = spec.dataBytes * 8;
  const termLen = Math.min(4, capBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let b = 0; b < 8; b++) val = (val << 1) | bits[i + b];
    codewords.push(val);
  }

  let padToggle = true;
  while (codewords.length < spec.dataBytes) {
    codewords.push(padToggle ? 0xec : 0x11);
    padToggle = !padToggle;
  }

  // Split into RS blocks & interleave
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, len] of spec.blocks) {
    for (let i = 0; i < count; i++) {
      const slice = codewords.slice(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      ecBlocks.push(rsRemainder(slice, spec.ecPerBlock));
    }
  }

  const finalBytes = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) if (i < blk.length) finalBytes.push(blk[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const blk of ecBlocks) finalBytes.push(blk[i]);
  }

  return { spec, finalBytes };
}

function buildMatrixBase(spec) {
  const n = spec.size;
  const grid = Array.from({ length: n }, () => new Int8Array(n)); // 0=white, 1=black
  const reserved = Array.from({ length: n }, () => new Uint8Array(n));

  const setModule = (r, c, dark) => {
    if (r >= 0 && r < n && c >= 0 && c < n) {
      grid[r][c] = dark ? 1 : 0;
      reserved[r][c] = 1;
    }
  };

  // Finder patterns + 1-module white separators
  const drawFinder = (topR, topC) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr;
        const c = topC + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inOuter &&
          (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setModule(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, n - 7);
  drawFinder(n - 7, 0);

  // Timing patterns
  for (let i = 8; i < n - 8; i++) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const pts = spec.align;
  for (const r of pts) {
    for (const c of pts) {
      if ((r === 6 && c === 6) || (r === 6 && c === n - 7) || (r === n - 7 && c === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dark = Math.abs(dr) === 2 || Math.abs(dc) === 2 || (dr === 0 && dc === 0);
          setModule(r + dr, c + dc, dark);
        }
      }
    }
  }

  // Dark module
  setModule(n - 8, 8, true);

  // Reserve format info strips
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][n - 1 - i] = 1;
    if (i < 7) reserved[n - 1 - i][8] = 1;
  }

  // Version info for >= 7
  if (spec.ver >= 7) {
    let vBits = spec.ver << 12;
    let rem = vBits;
    for (let i = 17; i >= 12; i--) {
      if ((rem >> i) & 1) rem ^= 0x1f25 << (i - 12);
    }
    vBits |= rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = n - 11 + (i % 3);
      setModule(r, c, dark);
      setModule(c, r, dark);
    }
  }

  return { grid, reserved };
}

function formatBitsForMask(maskIdx) {
  // ECC Level M = 00
  const data = (0b00 << 3) | maskIdx;
  let rem = data << 10;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function placeDataAndMask(baseGrid, reserved, codewords, maskIdx) {
  const n = baseGrid.length;
  const grid = baseGrid.map((row) => new Int8Array(row));
  let bitIdx = 0;
  const totalBits = codewords.length * 8;

  const maskFn = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
  ][maskIdx];

  let dirUp = true;
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < n; step++) {
      const r = dirUp ? n - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (reserved[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          const byteVal = codewords[bitIdx >> 3];
          bit = (byteVal >> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        grid[r][c] = bit ^ (maskFn(r, c) ? 1 : 0);
      }
    }
    dirUp = !dirUp;
  }

  // Write 15-bit Format Info (MSB at bit 14)
  const fmt = formatBitsForMask(maskIdx);
  for (let i = 0; i < 15; i++) {
    const dark = ((fmt >> i) & 1) === 1 ? 1 : 0;
    // Strip A (vertical then horizontal around top-left finder)
    if (i < 6) grid[i][8] = dark;
    else if (i < 8) grid[i + 1][8] = dark;
    else if (i === 8) grid[8][7] = dark;
    else grid[8][14 - i] = dark;

    // Strip B (right & bottom)
    if (i < 8) grid[8][n - 1 - i] = dark;
    else grid[n - 15 + i][8] = dark;
  }

  return grid;
}

function penaltyScore(grid) {
  const n = grid.length;
  let score = 0;

  // Rule 1: 5+ consecutive same color in row/col
  for (let i = 0; i < n; i++) {
    let rowRun = 1;
    let colRun = 1;
    for (let j = 1; j < n; j++) {
      if (grid[i][j] === grid[i][j - 1]) {
        rowRun++;
        if (rowRun === 5) score += 3;
        else if (rowRun > 5) score += 1;
      } else rowRun = 1;

      if (grid[j][i] === grid[j - 1][i]) {
        colRun++;
        if (colRun === 5) score += 3;
        else if (colRun > 5) score += 1;
      } else colRun = 1;
    }
  }

  // Rule 2: 2x2 solid blocks
  for (let r = 0; r < n - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      const v = grid[r][c];
      if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  return score;
}

/** Generate a standard QR matrix (`number[][]` of 0/1) */
export function generateQrMatrix(text) {
  const { spec, finalBytes } = encodeByteData(text);
  const { grid: baseGrid, reserved } = buildMatrixBase(spec);

  let bestGrid = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = placeDataAndMask(baseGrid, reserved, finalBytes, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestGrid = candidate;
    }
  }

  return { version: spec.ver, size: spec.size, matrix: bestGrid };
}

/** Render crisp accessible SVG string for any QR payload with 4-module quiet zone */
export function generateQrSvg(text, { sizePx = 192, fg = '#1C2420', bg = '#FFFFFF', ariaLabel = 'UPI Payment QR Code' } = {}) {
  const { size, matrix } = generateQrMatrix(text);
  const quiet = 4;
  const total = size + quiet * 2;

  let paths = '';
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c] === 1) {
        paths += `M${c + quiet},${r + quiet}h1v1h-1z`;
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${sizePx}" height="${sizePx}" role="img" aria-label="${ariaLabel}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="${bg}"/><path d="${paths}" fill="${fg}"/></svg>`;
}
