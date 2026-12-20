// GIF 장면을 브라우저와 같은 방식으로 합쳐 RGBA 로 만든다 (image-encode.ts 가 움직이는 WebP 를 만들 때 쓴다).
//
// 왜 직접 하나: sharp(libvips) 의 GIF 해석은 "다음 장면 전에 배경으로 지움"(disposal 2) 을 처리할 때,
// 지워지는 장면에 투명색이 없으면 투명이 아니라 GIF 의 배경색(대개 검정)으로 칠한다.
// 브라우저는 이때 투명으로 지우므로, 첫 장면이 꽉 찬 사진이고 둘째 장면이 누끼(투명 배경)인 GIF 는
// 쇼핑몰에서는 흰 배경으로 보이는데 변환한 WebP 에서는 배경이 검정으로 굳는다.
// 그런 GIF 만 여기서 합치고, 나머지는 sharp 에 그대로 맡긴다.

export type GifFrames = {
  width: number;
  height: number;
  /** 장면 수 */
  count: number;
  /** 장면을 위에서 아래로 이어 붙인 RGBA (width × height×count) */
  data: Buffer;
  /** 장면별 머무는 시간(ms) */
  delays: number[];
};

type Frame = {
  x: number;
  y: number;
  w: number;
  h: number;
  disposal: number;
  /** 투명색 번호 (없으면 -1) */
  transparent: number;
  delay: number;
  interlaced: boolean;
  palette: Uint8Array | null;
  minCode: number;
  /** LZW 로 눌린 그림 자료 (조각을 이어 붙인 것) */
  lzw: Uint8Array;
};

/** 합친 장면이 이보다 크면(메모리) 직접 합치지 않는다 */
const MAX_BYTES = 400 * 1024 * 1024;
const MAX_FRAMES = 300;

const isGif = (b: Buffer) => b.length > 13 && b.toString("latin1", 0, 3) === "GIF";

/** 구조만 읽는다 (그림은 풀지 않는다). 형식이 깨졌으면 null */
function parse(b: Buffer): { width: number; height: number; frames: Frame[] } | null {
  if (!isGif(b)) return null;
  const width = b.readUInt16LE(6);
  const height = b.readUInt16LE(8);
  let p = 13;
  let global: Uint8Array | null = null;
  if (b[10] & 0x80) {
    const n = 3 * (1 << ((b[10] & 7) + 1));
    global = b.subarray(p, p + n);
    p += n;
  }
  const frames: Frame[] = [];
  let gce = { disposal: 0, transparent: -1, delay: 0 };
  /** 조각(sub-block)들을 건너뛰거나 이어 붙인다. 끝을 못 찾으면 null */
  const blocks = (collect: boolean): Uint8Array | null => {
    const parts: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      if (p >= b.length) return null;
      const n = b[p++];
      if (n === 0) break;
      if (p + n > b.length) return null;
      if (collect) {
        parts.push(b.subarray(p, p + n));
        total += n;
      }
      p += n;
    }
    if (!collect) return new Uint8Array(0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const part of parts) {
      out.set(part, o);
      o += part.length;
    }
    return out;
  };
  while (p < b.length) {
    const type = b[p++];
    if (type === 0x3b) break; // 끝
    if (type === 0x21) {
      const label = b[p++];
      if (label === 0xf9 && b[p] === 4 && p + 5 < b.length) {
        const flags = b[p + 1];
        gce = { disposal: (flags >> 2) & 7, transparent: flags & 1 ? b[p + 4] : -1, delay: b.readUInt16LE(p + 2) * 10 };
      }
      if (!blocks(false)) return null;
    } else if (type === 0x2c) {
      if (p + 9 > b.length) return null;
      const x = b.readUInt16LE(p);
      const y = b.readUInt16LE(p + 2);
      const w = b.readUInt16LE(p + 4);
      const h = b.readUInt16LE(p + 6);
      const flags = b[p + 8];
      p += 9;
      let palette = global;
      if (flags & 0x80) {
        const n = 3 * (1 << ((flags & 7) + 1));
        palette = b.subarray(p, p + n);
        p += n;
      }
      const minCode = b[p++];
      const lzw = blocks(true);
      if (!lzw) return null;
      frames.push({ x, y, w, h, ...gce, interlaced: !!(flags & 0x40), palette, minCode, lzw });
      gce = { disposal: 0, transparent: -1, delay: 0 };
    } else {
      return null;
    }
  }
  return width && height && frames.length ? { width, height, frames } : null;
}

/** LZW 풀기 → 색 번호 배열 (w×h). 자료가 모자라면 남은 칸은 0 */
function unpack(minCode: number, data: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  if (minCode < 1 || minCode > 8) return out;
  const clear = 1 << minCode;
  const end = clear + 1;
  const prefix = new Uint16Array(4096);
  const suffix = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  let codeSize = minCode + 1;
  let next = end + 1;
  let prev = -1;
  let first = 0;
  let bits = 0;
  let acc = 0;
  let o = 0;
  let sp = 0;
  for (let i = 0; i < clear; i++) suffix[i] = i;
  for (let i = 0; i < data.length && o < size; ) {
    acc |= data[i++] << bits;
    bits += 8;
    while (bits >= codeSize && o < size) {
      let code = acc & ((1 << codeSize) - 1);
      acc >>= codeSize;
      bits -= codeSize;
      if (code === clear) {
        codeSize = minCode + 1;
        next = end + 1;
        prev = -1;
        continue;
      }
      if (code === end) return out;
      if (prev === -1) {
        if (code >= clear) return out; // 깨진 자료
        out[o++] = code;
        prev = code;
        first = code;
        continue;
      }
      const incoming = code;
      if (code >= next) {
        if (code > next) return out; // 깨진 자료
        stack[sp++] = first;
        code = prev;
      }
      while (code >= clear) {
        stack[sp++] = suffix[code];
        code = prefix[code];
      }
      first = suffix[code];
      stack[sp++] = first;
      while (sp > 0 && o < size) out[o++] = stack[--sp];
      sp = 0;
      if (next < 4096) {
        prefix[next] = prev;
        suffix[next] = first;
        next++;
        if (next === 1 << codeSize && codeSize < 12) codeSize++;
      }
      prev = incoming;
    }
  }
  return out;
}

/** 한 줄씩 건너 저장된(interlaced) 그림에서 n 번째로 저장된 줄이 실제 몇째 줄인지 */
function interlaceRows(h: number): number[] {
  const rows: number[] = [];
  for (const [start, step] of [[0, 8], [4, 8], [2, 4], [1, 2]] as const) for (let y = start; y < h; y += step) rows.push(y);
  return rows;
}

/**
 * sharp 가 배경을 검정으로 굳히는 GIF 인지: 투명색이 없는 장면을 "배경으로 지움"으로 넘기고 그 뒤에 장면이 더 있다.
 * (그 뒤 장면의 투명한 곳에 GIF 배경색이 비친다)
 */
export function gifNeedsCompose(input: Buffer): boolean {
  const g = parse(input);
  return !!g && g.frames.slice(0, -1).some((f) => f.disposal === 2 && f.transparent < 0);
}

/** 장면을 브라우저처럼 합친다. GIF 가 아니거나 깨졌거나 너무 크면 null (그때는 sharp 에 맡긴다) */
export function composeGif(input: Buffer): GifFrames | null {
  const g = parse(input);
  if (!g) return null;
  const { width: W, height: H, frames } = g;
  if (frames.length > MAX_FRAMES || W * H * 4 * frames.length > MAX_BYTES) return null;
  // 장면이 전체 그림 밖으로 나가는 GIF 는 합치지 않는다. 장면 크기는 파일이 적어 준 값(최대 65535×65535)이라,
  // 그대로 믿으면 작은 파일 하나로 몇 GB 를 잡게 만들 수 있다 (위의 크기 제한은 전체 그림 크기만 본다)
  if (frames.some((f) => f.x + f.w > W || f.y + f.h > H)) return null;

  const canvas = new Uint8Array(W * H * 4); // 처음은 전부 투명
  const data = Buffer.alloc(W * H * 4 * frames.length);
  const delays: number[] = [];
  frames.forEach((f, i) => {
    const saved = f.disposal === 3 ? canvas.slice() : null;
    if (f.palette) {
      const idx = unpack(f.minCode, f.lzw, f.w * f.h);
      const rows = f.interlaced ? interlaceRows(f.h) : null;
      for (let r = 0; r < f.h; r++) {
        const y = f.y + (rows ? rows[r] : r);
        if (y >= H) continue;
        for (let c = 0; c < f.w; c++) {
          const x = f.x + c;
          if (x >= W) break;
          const k = idx[r * f.w + c];
          if (k === f.transparent || k * 3 + 2 >= f.palette.length) continue;
          const o = (y * W + x) * 4;
          canvas[o] = f.palette[k * 3];
          canvas[o + 1] = f.palette[k * 3 + 1];
          canvas[o + 2] = f.palette[k * 3 + 2];
          canvas[o + 3] = 255;
        }
      }
    }
    data.set(canvas, i * W * H * 4);
    // 브라우저는 아주 짧은 시간(0.01초 이하)을 0.1초로 늘려 보여 준다
    delays.push(f.delay <= 10 ? 100 : f.delay);
    if (f.disposal === 2) {
      // 배경으로 지움 = 투명으로 지움 (브라우저와 같게)
      for (let y = f.y; y < Math.min(H, f.y + f.h); y++) canvas.fill(0, (y * W + f.x) * 4, (y * W + Math.min(W, f.x + f.w)) * 4);
    } else if (saved) {
      canvas.set(saved);
    }
  });
  return { width: W, height: H, count: frames.length, data, delays };
}
