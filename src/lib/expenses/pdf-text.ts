/**
 * Extraction de texte PDF en pur TypeScript (aucun binaire natif) — compatible Cloudflare Workers.
 * Handles uncompressed and FlateDecode content streams plus simple ToUnicode CMaps.
 * Scanned PDFs (images only) return an empty string; the caller falls back to IA / saisie assistée.
 */

const MAX_STREAMS = 300;
const MAX_STREAM_OUT = 2 * 1024 * 1024;
const MAX_TOTAL_OUT = 6 * 1024 * 1024;
const MAX_TEXT = 40_000;

function latin1(bytes: Uint8Array, start = 0, end = bytes.length): string {
  let out = "";
  const step = 8192;
  for (let i = start; i < end; i += step) {
    const slice = bytes.subarray(i, Math.min(end, i + step));
    out += String.fromCharCode.apply(null, Array.from(slice));
  }
  return out;
}

async function inflate(data: Uint8Array, format: "deflate" | "deflate-raw"): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === "undefined") return null;
  try {
    const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream(format));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      let next: ReadableStreamReadResult<Uint8Array>;
      try {
        next = await reader.read();
      } catch {
        break;
      }
      if (next.done) break;
      chunks.push(next.value);
      size += next.value.byteLength;
      if (size > MAX_STREAM_OUT) {
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
    if (!size) return null;
    const out = new Uint8Array(Math.min(size, MAX_STREAM_OUT));
    let offset = 0;
    for (const c of chunks) {
      const room = out.length - offset;
      if (room <= 0) break;
      out.set(c.subarray(0, room), offset);
      offset += Math.min(room, c.byteLength);
    }
    return out;
  } catch {
    return null;
  }
}

/** Raw (decoded) content of every non-image stream in the file. */
export async function pdfStreams(bytes: Uint8Array): Promise<string[]> {
  const out: string[] = [];
  let total = 0;
  const marker = [0x73, 0x74, 0x72, 0x65, 0x61, 0x6d]; // "stream"
  let pos = 0;
  let count = 0;
  while (pos < bytes.length && count < MAX_STREAMS) {
    let idx = -1;
    for (let i = pos; i <= bytes.length - marker.length; i += 1) {
      if (
        bytes[i] === marker[0] && bytes[i + 1] === marker[1] && bytes[i + 2] === marker[2] &&
        bytes[i + 3] === marker[3] && bytes[i + 4] === marker[4] && bytes[i + 5] === marker[5] &&
        !(i >= 3 && bytes[i - 3] === 0x65 && bytes[i - 2] === 0x6e && bytes[i - 1] === 0x64)
      ) {
        idx = i;
        break;
      }
    }
    if (idx < 0) break;
    count += 1;
    let start = idx + 6;
    if (bytes[start] === 0x0d) start += 1;
    if (bytes[start] === 0x0a) start += 1;
    let end = -1;
    for (let i = start; i <= bytes.length - 9; i += 1) {
      if (
        bytes[i] === 0x65 && bytes[i + 1] === 0x6e && bytes[i + 2] === 0x64 && bytes[i + 3] === 0x73 &&
        bytes[i + 4] === 0x74 && bytes[i + 5] === 0x72 && bytes[i + 6] === 0x65 && bytes[i + 7] === 0x61 &&
        bytes[i + 8] === 0x6d
      ) {
        end = i;
        break;
      }
    }
    if (end < 0) break;
    const dict = latin1(bytes, Math.max(0, idx - 400), idx);
    const dictStart = dict.lastIndexOf("<<");
    const header = dictStart >= 0 ? dict.slice(dictStart) : dict;
    pos = end + 9;
    if (/\/Subtype\s*\/Image|\/DCTDecode|\/JPXDecode|\/CCITTFax|\/JBIG2/.test(header)) continue;
    const raw = bytes.subarray(start, end);
    let decoded: Uint8Array | null = raw;
    if (/\/FlateDecode/.test(header)) {
      decoded = (await inflate(raw, "deflate")) ?? (await inflate(raw, "deflate-raw"));
    } else if (/\/Filter/.test(header)) {
      decoded = null;
    }
    if (!decoded) continue;
    total += decoded.byteLength;
    if (total > MAX_TOTAL_OUT) break;
    out.push(latin1(decoded));
  }
  return out;
}

function hexToCodes(hex: string): number[] {
  const clean = hex.replace(/[^0-9A-Fa-f]/g, "");
  const out: number[] = [];
  for (let i = 0; i + 1 < clean.length; i += 2) out.push(parseInt(clean.slice(i, i + 2), 16));
  if (clean.length % 2 === 1) out.push(parseInt(clean.slice(-1) + "0", 16));
  return out;
}

function unicodeFromHex(hex: string): string {
  const clean = hex.replace(/[^0-9A-Fa-f]/g, "");
  let out = "";
  for (let i = 0; i + 3 < clean.length; i += 4) {
    const code = parseInt(clean.slice(i, i + 4), 16);
    if (code >= 0x20 && code !== 0xfffd) out += String.fromCharCode(code);
  }
  if (!out && clean.length === 2) out = String.fromCharCode(parseInt(clean, 16));
  return out;
}

/** Merges bfchar / bfrange entries of every ToUnicode CMap (heuristic, fonts are not tracked). */
export function parseToUnicode(streams: string[]): Map<number, string> {
  const map = new Map<number, string>();
  for (const s of streams) {
    if (!s.includes("beginbfchar") && !s.includes("beginbfrange")) continue;
    const tokens = s.match(/<[0-9A-Fa-f]+>|\[|\]|beginbfchar|endbfchar|beginbfrange|endbfrange/g) ?? [];
    let mode: "none" | "char" | "range" = "none";
    let buf: string[] = [];
    let arr: string[] | null = null;
    for (const t of tokens) {
      if (t === "beginbfchar") { mode = "char"; buf = []; continue; }
      if (t === "beginbfrange") { mode = "range"; buf = []; continue; }
      if (t === "endbfchar" || t === "endbfrange") { mode = "none"; buf = []; continue; }
      if (mode === "char") {
        buf.push(t);
        if (buf.length === 2) {
          map.set(parseInt(buf[0]!.slice(1, -1), 16), unicodeFromHex(buf[1]!.slice(1, -1)));
          buf = [];
        }
      } else if (mode === "range") {
        if (t === "[") { arr = []; continue; }
        if (t === "]") {
          const lo = parseInt(buf[0]!.slice(1, -1), 16);
          const hi = parseInt(buf[1]!.slice(1, -1), 16);
          (arr ?? []).forEach((h, i) => { if (lo + i <= hi) map.set(lo + i, unicodeFromHex(h.slice(1, -1))); });
          arr = null; buf = [];
          continue;
        }
        if (arr) { arr.push(t); continue; }
        buf.push(t);
        if (buf.length === 3) {
          const lo = parseInt(buf[0]!.slice(1, -1), 16);
          const hi = Math.min(parseInt(buf[1]!.slice(1, -1), 16), lo + 512);
          const dst = buf[2]!.slice(1, -1);
          const base = parseInt(dst.slice(-4) || "0", 16);
          for (let c = lo; c <= hi; c += 1) map.set(c, String.fromCharCode(base + (c - lo)));
          buf = [];
        }
      }
    }
  }
  return map;
}

function decodeCodes(codes: number[], cmap: Map<number, string>): string {
  if (cmap.size && codes.length % 2 === 0) {
    let twoByte = "";
    let hits = 0;
    for (let i = 0; i + 1 < codes.length; i += 2) {
      const code = (codes[i]! << 8) | codes[i + 1]!;
      const m = cmap.get(code);
      if (m !== undefined) { hits += 1; twoByte += m; }
    }
    if (hits >= Math.max(1, codes.length / 4)) return twoByte;
  }
  let out = "";
  for (const c of codes) {
    const m = cmap.size ? cmap.get(c) : undefined;
    if (m !== undefined) out += m;
    else if (c >= 0x20 && c < 0x7f) out += String.fromCharCode(c);
    else if (c >= 0xa0) out += String.fromCharCode(c);
    else if (c === 0x09) out += " ";
  }
  return out;
}

function readLiteral(s: string, start: number): { codes: number[]; end: number } {
  const codes: number[] = [];
  let depth = 1;
  let i = start + 1;
  while (i < s.length && depth > 0) {
    const c = s[i]!;
    if (c === "\\") {
      const n = s[i + 1] ?? "";
      const esc: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12, "(": 40, ")": 41, "\\": 92 };
      if (n in esc) { codes.push(esc[n]!); i += 2; continue; }
      if (n >= "0" && n <= "7") {
        let oct = n;
        if (s[i + 2] >= "0" && s[i + 2] <= "7") oct += s[i + 2];
        if (oct.length === 2 && s[i + 3] >= "0" && s[i + 3] <= "7") oct += s[i + 3];
        codes.push(parseInt(oct, 8) & 0xff);
        i += 1 + oct.length;
        continue;
      }
      i += 2;
      continue;
    }
    if (c === "(") depth += 1;
    if (c === ")") { depth -= 1; if (depth === 0) break; }
    codes.push(c.charCodeAt(0) & 0xff);
    i += 1;
  }
  return { codes, end: i + 1 };
}

/** Text shown by Tj / TJ / ' / " operators of one content stream. */
export function textFromContent(content: string, cmap: Map<number, string>): string {
  if (!content.includes("BT")) return "";
  let out = "";
  let pending: string[] = [];
  let inArray = false;
  let arrayParts: string[] = [];
  let lastNumber = 0;
  let numbers: number[] = [];
  let i = 0;
  const n = content.length;
  while (i < n && out.length < MAX_TEXT) {
    const c = content[i]!;
    if (c === "(") {
      const lit = readLiteral(content, i);
      const txt = decodeCodes(lit.codes, cmap);
      if (inArray) arrayParts.push(txt); else pending.push(txt);
      i = lit.end;
      continue;
    }
    if (c === "<" && content[i + 1] !== "<") {
      const close = content.indexOf(">", i + 1);
      if (close < 0) break;
      const txt = decodeCodes(hexToCodes(content.slice(i + 1, close)), cmap);
      if (inArray) arrayParts.push(txt); else pending.push(txt);
      i = close + 1;
      continue;
    }
    if (c === "[") { inArray = true; arrayParts = []; i += 1; continue; }
    if (c === "]") { inArray = false; pending.push(arrayParts.join("")); i += 1; continue; }
    if (c === "%") {
      const nl = content.indexOf("\n", i);
      i = nl < 0 ? n : nl + 1;
      continue;
    }
    if ((c >= "0" && c <= "9") || c === "-" || c === "." || c === "+") {
      let j = i + 1;
      while (j < n && /[0-9.]/.test(content[j]!)) j += 1;
      const v = Number(content.slice(i, j));
      if (inArray) {
        if (Number.isFinite(v) && v < -180) arrayParts.push(" ");
      } else if (Number.isFinite(v)) {
        lastNumber = v;
        numbers.push(v);
        if (numbers.length > 8) numbers = numbers.slice(-8);
      }
      i = j;
      continue;
    }
    if (/[A-Za-z'"*]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z*]/.test(content[j]!)) j += 1;
      const op = content.slice(i, j);
      if (op === "Tj" || op === "TJ") {
        out += pending.join("");
        pending = [];
      } else if (op === "'" || op === "\"") {
        out += "\n" + pending.join("");
        pending = [];
      } else if (op === "Td" || op === "TD") {
        out += lastNumber !== 0 ? "\n" : " ";
      } else if (op === "T*" || op === "ET") {
        out += "\n";
      } else if (op === "Tm") {
        out += "\n";
      } else {
        pending = [];
      }
      numbers = [];
      i = j;
      continue;
    }
    i += 1;
  }
  return out;
}

export function looksLikePdf(bytes: Uint8Array): boolean {
  return bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  if (!looksLikePdf(bytes)) return "";
  const streams = await pdfStreams(bytes);
  const cmap = parseToUnicode(streams);
  let text = "";
  for (const s of streams) {
    if (s.includes("beginbfchar") || s.includes("beginbfrange")) continue;
    const t = textFromContent(s, cmap);
    if (t.trim()) text += t + "\n";
    if (text.length > MAX_TEXT) break;
  }
  return text
    .replace(/[\u0000-\u0008\u000B-\u001F]/g, " ")
    .split("\n")
    .map((l) => l.replace(/ {2,}/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, MAX_TEXT);
}
