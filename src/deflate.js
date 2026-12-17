/**
 * A deterministic DEFLATE encoder.
 *
 * Why not `CompressionStream`? Because the share link has to be **the same
 * string on every machine**, and the platform's deflate is not:
 *
 *   - Node's `CompressionStream('deflate-raw')` is backed by whatever zlib
 *     the runtime bundles. Node 18 bundles zlib 1.2.x; Node 24 bundles a
 *     patched 1.3.1 fork. The two produce **different bytes** for the same
 *     input — measurably so: 2836 bytes vs 2677 on the same report.
 *   - zlib changed its deflate output between 1.2.x, 1.3.x and 1.4, so
 *     even "use zlib" is not a stable contract.
 *
 * A share link is an address for a piece of data. If the same audit produced
 * two different links on two machines, the link would stop being an address
 * and become a lottery ticket. So the encoder is **ours**: a fixed algorithm
 * with no platform dependency, whose output is a function of the input bytes
 * alone.
 *
 * The output is a plain raw-DEFLATE stream (RFC 1951), so the browser reads
 * it with the native `DecompressionStream('deflate-raw')` — no library
 * needed there either.
 *
 * The algorithm:
 *
 *   1. **LZ77** — greedy longest match over a hash chain of 3-byte prefixes.
 *   2. **One dynamic-Huffman block** — literal/length and distance alphabets
 *      are Huffman-coded, and the code lengths themselves are run-length
 *      coded with the 16/17/18 repeat symbols.
 *
 * It is about 9% larger than zlib level 6 on a typical report (2912 vs 2677
 * bytes on a 9 KB payload) and the same on a realistic one (656 vs 649).
 * That is a fine price for a link that is the same everywhere.
 *
 * The Rust CLI carries a port of this exact file, and a test in each repo
 * pins the encoded bytes of a shared fixture — if the two ever drift, the
 * tests say so.
 */

/** Length codes 257..285: the base length for each code. */
const LENGTH_BASE = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83,
  99, 115, 131, 163, 195, 227, 258,
];

/** Extra bits for each length code. */
const LENGTH_EXTRA = [
  0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5,
  0,
];

/** Distance codes 0..29: the base distance for each code. */
const DIST_BASE = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769,
  1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];

/** Extra bits for each distance code. */
const DIST_EXTRA = [
  0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11,
  12, 12, 13, 13,
];

/** The order the code-length code lengths are written in (RFC 1951 §3.2.7). */
const CLEN_ORDER = [
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
];

/** The length code for a match length. */
function lengthCode(len) {
  for (let i = 28; i >= 0; i -= 1) {
    if (len >= LENGTH_BASE[i]) return i;
  }
  return 0;
}

/** The distance code for a match distance. */
function distCode(dist) {
  for (let i = 29; i >= 0; i -= 1) {
    if (dist >= DIST_BASE[i]) return i;
  }
  return 0;
}

/**
 * A bit writer for DEFLATE.
 *
 * DEFLATE mixes two bit orders, and getting them mixed up is the classic
 * way to produce a stream that no inflater accepts:
 *
 *   - **Header fields and extra bits** go out **least-significant bit
 *     first** — the bit field is written backwards, low bit at the bottom.
 *   - **Huffman codes** go out **most-significant bit first** — the code is
 *     a binary number written the way you would write it down.
 */
class BitWriter {
  constructor() {
    /** @type {number[]} */
    this.bytes = [];
    this.acc = 0;
    this.bit = 0;
  }

  /**
   * Write `n` bits of `value`, least-significant bit first.
   *
   * @param {number} value
   * @param {number} n
   */
  write(value, n) {
    this.acc |= (value & ((1 << n) - 1)) << this.bit;
    this.bit += n;
    while (this.bit >= 8) {
      this.bytes.push(this.acc & 0xff);
      this.acc >>>= 8;
      this.bit -= 8;
    }
  }

  /**
   * Write a Huffman code, most-significant bit first.
   *
   * @param {number} code
   * @param {number} n how many bits the code is
   */
  writeCode(code, n) {
    for (let i = n - 1; i >= 0; i -= 1) {
      this.acc |= ((code >> i) & 1) << this.bit;
      this.bit += 1;
      if (this.bit >= 8) {
        this.bytes.push(this.acc & 0xff);
        this.acc >>>= 8;
        this.bit -= 8;
      }
    }
  }

  /** @returns {Uint8Array} the finished byte stream */
  finish() {
    if (this.bit > 0) {
      this.bytes.push(this.acc & 0xff);
      this.acc = 0;
      this.bit = 0;
    }
    return Uint8Array.from(this.bytes);
  }
}

/**
 * Build a canonical Huffman code from symbol frequencies.
 *
 * Canonical means the codes are assigned by symbol order within each length
 * — which is what makes the encoding decodable from the code lengths alone.
 *
 * @param {number[]} freqs one entry per symbol; 0 means "unused"
 * @param {number} maxBits the longest code allowed
 * @returns {{lengths: number[], codes: number[]}}
 */
export function huffman(freqs, maxBits) {
  const n = freqs.length;
  const lengths = new Array(n).fill(0);
  const codes = new Array(n).fill(0);

  const used = [];
  for (let i = 0; i < n; i += 1) {
    if (freqs[i] > 0) used.push(i);
  }

  if (used.length === 0) return { lengths, codes };

  // A single symbol still needs one bit, or the decoder cannot read it.
  if (used.length === 1) {
    lengths[used[0]] = 1;
    return { lengths, codes };
  }

  // The classic two-queue construction: keep the leaves sorted, and merge
  // the two smallest at a time. The tie-break on the symbol keeps the tree
  // — and therefore the codes — deterministic.
  const queue = used
    .map((sym) => ({ freq: freqs[sym], sym }))
    .sort((a, b) => a.freq - b.freq || a.sym - b.sym);
  const merged = [];

  const popMin = () => {
    if (queue.length === 0) return merged.shift();
    if (merged.length === 0) return queue.shift();
    return queue[0].freq <= merged[0].freq ? queue.shift() : merged.shift();
  };

  while (queue.length + merged.length > 1) {
    const a = popMin();
    const b = popMin();
    merged.push({ freq: a.freq + b.freq, sym: -1, left: a, right: b });
  }

  const root = queue.length > 0 ? queue[0] : merged[0];
  const assign = (node, depth) => {
    if (node.sym >= 0) {
      lengths[node.sym] = Math.max(1, depth);
      return;
    }
    assign(node.left, depth + 1);
    assign(node.right, depth + 1);
  };
  assign(root, 0);

  // An over-long code means the tree is not a valid prefix code. For report
  // payloads this never happens (a couple of dozen distinct symbols at
  // most), so failing loudly beats silently emitting a broken stream.
  for (let i = 0; i < n; i += 1) {
    if (lengths[i] > maxBits) {
      throw new Error(`huffman code too long: ${lengths[i]} bits (max ${maxBits})`);
    }
  }

  // Canonical code assignment (RFC 1951 §3.2.2).
  const blCount = new Array(maxBits + 1).fill(0);
  for (let i = 0; i < n; i += 1) {
    if (lengths[i]) blCount[lengths[i]] += 1;
  }
  const nextCode = new Array(maxBits + 1).fill(0);
  let code = 0;
  for (let bits = 1; bits <= maxBits; bits += 1) {
    code = (code + blCount[bits - 1]) << 1;
    nextCode[bits] = code;
  }
  for (let i = 0; i < n; i += 1) {
    if (lengths[i]) codes[i] = nextCode[lengths[i]]++;
  }

  return { lengths, codes };
}

/**
 * Compress bytes into a raw DEFLATE stream.
 *
 * @param {Uint8Array} data
 * @param {{maxChain?: number, niceLen?: number}} [opts]
 * @returns {Uint8Array}
 */
export function deflateRaw(data, opts = {}) {
  const maxChain = opts.maxChain ?? 128;
  const niceLen = opts.niceLen ?? 258;

  const HASH_BITS = 15;
  const HASH_SIZE = 1 << HASH_BITS;
  /** The most recent position of each 3-byte prefix. */
  const head = new Int32Array(HASH_SIZE).fill(-1);
  /** The previous position with the same prefix — the hash chain. */
  const prev = new Int32Array(data.length).fill(-1);

  const hashAt = (i) =>
    (((data[i] << 10) ^ (data[i + 1] << 5) ^ data[i + 2]) & (HASH_SIZE - 1));

  // The token stream: literals are bytes, matches carry a length and a distance.
  const litFreq = new Array(286).fill(0);
  const distFreq = new Array(30).fill(0);
  const tokens = [];

  let i = 0;
  while (i < data.length) {
    let bestLen = 0;
    let bestDist = 0;

    if (i + 3 <= data.length) {
      const h = hashAt(i);
      let cand = head[h];
      let chain = 0;
      while (cand >= 0 && chain < maxChain) {
        const dist = i - cand;
        if (dist > 32768) break;
        const max = Math.min(258, data.length - i);
        let len = 0;
        while (len < max && data[cand + len] === data[i + len]) len += 1;
        if (len > bestLen) {
          bestLen = len;
          bestDist = dist;
          if (len >= niceLen) break;
        }
        cand = prev[cand];
        chain += 1;
      }
    }

    if (bestLen >= 3) {
      const lc = lengthCode(bestLen);
      const dc = distCode(bestDist);
      tokens.push({ len: bestLen, dist: bestDist, lc, dc });
      litFreq[257 + lc] += 1;
      distFreq[dc] += 1;
      for (let k = 0; k < bestLen; k += 1) {
        if (i + k + 3 <= data.length) {
          const h = hashAt(i + k);
          prev[i + k] = head[h];
          head[h] = i + k;
        }
      }
      i += bestLen;
    } else {
      tokens.push({ lit: data[i] });
      litFreq[data[i]] += 1;
      if (i + 3 <= data.length) {
        const h = hashAt(i);
        prev[i] = head[h];
        head[h] = i;
      }
      i += 1;
    }
  }
  // The end-of-block symbol.
  litFreq[256] += 1;

  // ---- the dynamic-Huffman header ----
  const litTree = huffman(litFreq, 15);
  const distTree = huffman(distFreq, 15);

  let hlit = 286;
  while (hlit > 257 && litTree.lengths[hlit - 1] === 0) hlit -= 1;
  let hdist = 30;
  while (hdist > 1 && distTree.lengths[hdist - 1] === 0) hdist -= 1;

  // The code lengths of both trees, run-length coded with symbols 16/17/18.
  const allLens = [];
  for (let k = 0; k < hlit; k += 1) allLens.push(litTree.lengths[k]);
  for (let k = 0; k < hdist; k += 1) allLens.push(distTree.lengths[k]);

  const clFreq = new Array(19).fill(0);
  /** @type {Array<[number, number]>} */
  const clSymbols = [];
  for (let k = 0; k < allLens.length; ) {
    const value = allLens[k];
    let run = 1;
    while (k + run < allLens.length && allLens[k + run] === value) run += 1;

    if (value === 0) {
      // 18 repeats a zero 11-138 times, 17 repeats a zero 3-10 times.
      while (run >= 11) {
        const r = Math.min(138, run);
        clSymbols.push([18, r - 11]);
        clFreq[18] += 1;
        run -= r;
        k += r;
      }
      while (run >= 3) {
        const r = Math.min(10, run);
        clSymbols.push([17, r - 3]);
        clFreq[17] += 1;
        run -= r;
        k += r;
      }
      while (run > 0) {
        clSymbols.push([0, 0]);
        clFreq[0] += 1;
        run -= 1;
        k += 1;
      }
    } else {
      // A literal code length, then 16 repeats the previous length 3-6 times.
      clSymbols.push([value, 0]);
      clFreq[value] += 1;
      run -= 1;
      k += 1;
      while (run >= 3) {
        const r = Math.min(6, run);
        clSymbols.push([16, r - 3]);
        clFreq[16] += 1;
        run -= r;
        k += r;
      }
      while (run > 0) {
        clSymbols.push([value, 0]);
        clFreq[value] += 1;
        run -= 1;
        k += 1;
      }
    }
  }

  const clTree = huffman(clFreq, 7);
  let hclen = 19;
  while (hclen > 4 && clTree.lengths[CLEN_ORDER[hclen - 1]] === 0) hclen -= 1;

  const bw = new BitWriter();
  bw.write(1, 1); // BFINAL
  bw.write(2, 2); // BTYPE = dynamic Huffman
  bw.write(hlit - 257, 5);
  bw.write(hdist - 1, 5);
  bw.write(hclen - 4, 4);
  // The code-length array is a plain bit field, not a Huffman code: it goes
  // out least-significant-bit first, like every other header field.
  for (let k = 0; k < hclen; k += 1) bw.write(clTree.lengths[CLEN_ORDER[k]], 3);
  for (const [sym, extra] of clSymbols) {
    bw.writeCode(clTree.codes[sym], clTree.lengths[sym]);
    if (sym === 16) bw.write(extra, 2);
    else if (sym === 17) bw.write(extra, 3);
    else if (sym === 18) bw.write(extra, 7);
  }

  // ---- the data ----
  for (const token of tokens) {
    if (token.lit !== undefined) {
      bw.writeCode(litTree.codes[token.lit], litTree.lengths[token.lit]);
    } else {
      bw.writeCode(litTree.codes[257 + token.lc], litTree.lengths[257 + token.lc]);
      bw.write(token.len - LENGTH_BASE[token.lc], LENGTH_EXTRA[token.lc]);
      bw.writeCode(distTree.codes[token.dc], distTree.lengths[token.dc]);
      bw.write(token.dist - DIST_BASE[token.dc], DIST_EXTRA[token.dc]);
    }
  }
  bw.writeCode(litTree.codes[256], litTree.lengths[256]);

  return bw.finish();
}
