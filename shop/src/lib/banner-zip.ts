// 메인 배너 zip 양식 (관리자 > 메인슬라이드관리 > 양식 안내).
//
//   banner.zip
//   ├─ index.html   PC용 (필수, 1920×600 비율)
//   ├─ mobile.html  모바일용 (선택, 720×767 비율). 없으면 index.html 을 같이 쓴다
//   ├─ images/      사진 (jpg · png · webp · gif)
//   └─ *.css, *.js  선택 (HTML 안에 써도 된다)
//
// 관리자 브라우저에서 zip 을 풀어, 사진은 이미지 저장소에 올리고 HTML 안의 경로를 그 주소로 바꾼다.
// 따로 둔 CSS·JS 파일은 HTML 안으로 합친다. 서버에는 완성된 HTML 글자만 저장한다 (banners.html / mobile_html).
// 브라우저 기능(DecompressionStream)만 쓰고 따로 설치한 라이브러리는 없다.

/** zip 파일 크기 한도 */
export const BANNER_ZIP_MAX = 20 * 1024 * 1024;
/** 완성된 HTML 한 개의 크기 한도 (서버 lib/server/content.ts 의 BANNER_HTML_MAX 와 같게) */
export const BANNER_HTML_MAX = 500_000;
/** 압축을 푼 전체 크기 한도 (압축 폭탄 방지) */
const UNZIPPED_MAX = 80 * 1024 * 1024;

/** 양식에 맞지 않을 때. message 를 그대로 화면에 보여 준다 */
export class BannerZipError extends Error {}

export type ZipEntry = { path: string; data: Uint8Array };
export type BannerBundle = {
  html: string;
  mobileHtml: string | null;
  /** 올린 사진 수 */
  images: number;
  /** zip 에 있지만 어디에도 쓰이지 않은 사진 (올리지 않는다) */
  unused: string[];
};

const IMAGE_EXT = /\.(jpe?g|png|webp|gif)$/i;
const IMAGE_TYPE: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif" };
/** 운영체제가 끼워 넣는 파일 */
const JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/i;

// ---------------------------------------------------------------- zip 풀기

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 파일 이름: UTF-8 표시가 있거나 UTF-8 로 읽히면 UTF-8, 아니면 한글 윈도우 압축 프로그램의 CP949 */
function decodeName(bytes: Uint8Array, utf8: boolean) {
  if (!utf8) {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      return new TextDecoder("euc-kr").decode(bytes);
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}

/** zip 안의 파일들 (폴더·운영체제 파일 제외). 경로는 / 로 통일한다 */
export async function readZip(buf: ArrayBuffer): Promise<ZipEntry[]> {
  const v = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const broken = () => new BannerZipError("zip 파일이 아니거나 손상되었습니다. 폴더를 다시 압축해 주세요.");
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 22 - 65_535); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw broken();
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  if (count === 0xffff || p === 0xffffffff) throw new BannerZipError("너무 큰 zip 형식(zip64)은 지원하지 않습니다.");

  const out: ZipEntry[] = [];
  let total = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.byteLength || v.getUint32(p, true) !== 0x02014b50) throw broken();
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const csize = v.getUint32(p + 20, true);
    const usize = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const path = decodeName(u8.subarray(p + 46, p + 46 + nameLen), (flags & 0x800) !== 0)
      .replace(/\\/g, "/")
      .replace(/^(\.\/)+/, "");
    p += 46 + nameLen + extraLen + commentLen;
    if (path.endsWith("/") || JUNK.test(path)) continue;
    if (flags & 1) throw new BannerZipError("암호가 걸린 zip 은 올릴 수 없습니다.");
    total += usize;
    if (total > UNZIPPED_MAX) throw new BannerZipError("압축을 푼 크기가 너무 큽니다 (80MB 까지).");
    if (local + 30 > buf.byteLength || v.getUint32(local, true) !== 0x04034b50) throw broken();
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const raw = u8.subarray(start, start + csize);
    if (method !== 0 && method !== 8) throw new BannerZipError(`'${path}' 의 압축 방식을 지원하지 않습니다. 일반 zip 으로 다시 압축해 주세요.`);
    let data: Uint8Array;
    try {
      data = method === 0 ? raw.slice() : await inflate(raw);
    } catch {
      throw broken();
    }
    out.push({ path, data });
  }
  return out;
}

// ---------------------------------------------------------------- 경로

const isExternal = (ref: string) => /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(ref);
const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/") + 1) : "");

/** base(폴더, 끝에 /) 기준으로 ref 를 zip 안 경로로 바꾼다. zip 밖으로 나가면 null */
function resolve(base: string, ref: string): string | null {
  let clean = ref.split(/[?#]/)[0];
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // % 가 들어간 파일 이름은 그대로 쓴다
  }
  const parts = (clean.startsWith("/") ? "" : base).split("/").filter(Boolean);
  for (const seg of clean.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join("/");
}

const text = (data: Uint8Array) => new TextDecoder("utf-8").decode(data).replace(/^﻿/, "");

// ---------------------------------------------------------------- 묶기

/**
 * zip 내용을 저장할 HTML 로 만든다.
 * upload: 사진 한 장을 올리고 주소를 돌려주는 함수 (관리자 이미지 업로드). 쓰인 사진만, 한 번씩만 올린다.
 */
export async function buildBanner(all: ZipEntry[], upload: (file: File) => Promise<string>, onProgress?: (done: number, total: number) => void): Promise<BannerBundle> {
  // index.html 이 있는 폴더를 기준으로 삼는다 (폴더째 압축하면 한 단계 안에 들어 있다)
  const indexes = all.filter((e) => /(^|\/)index\.html?$/i.test(e.path)).sort((a, b) => a.path.split("/").length - b.path.split("/").length);
  if (!indexes.length) throw new BannerZipError("zip 안에 index.html 이 없습니다. PC용 배너 파일 이름을 index.html 로 해 주세요.");
  const root = dirOf(indexes[0].path);
  const files = new Map<string, ZipEntry>();
  for (const e of all) if (e.path.startsWith(root)) files.set(e.path.slice(root.length).toLowerCase(), { path: e.path.slice(root.length), data: e.data });
  const get = (path: string | null) => (path === null ? undefined : files.get(path.toLowerCase()));

  const spaced = [...files.values()].filter((e) => IMAGE_EXT.test(e.path) && /\s/.test(e.path)).map((e) => e.path);
  if (spaced.length) throw new BannerZipError(`사진 파일·폴더 이름에 띄어쓰기가 있으면 연결할 수 없습니다. 이름을 바꿔 주세요: ${spaced.slice(0, 5).join(", ")}`);

  const missing = new Set<string>();
  const used = new Map<string, string>(); // zip 안 경로(소문자) → 올린 주소 (올리기 전에는 빈 글자)

  /** 글 안의 사진 경로를 찾아 바꾼다. 따옴표·괄호·등호·쉼표·빈칸 뒤에 오고 사진 확장자로 끝나는 덩어리를 경로로 본다 */
  const rewrite = (src: string, base: string, rebase = false) =>
    src.replace(/(^|["'(=\s,])([^"'()\s,<>=]+\.(?:jpe?g|png|webp|gif))(?=[?#"')\s,>]|$)/gi, (m, lead: string, ref: string) => {
      if (isExternal(ref)) return m;
      const entry = get(resolve(base, ref));
      if (!entry) {
        missing.add(ref);
        return m;
      }
      // rebase: HTML 안으로 합칠 CSS 의 경로를 zip 맨 위 기준(/…)으로 바꿔 둔다. 합친 뒤에는 HTML 위치가 기준이 되기 때문
      if (rebase) return `${lead}/${entry.path}`;
      const key = entry.path.toLowerCase();
      if (!used.has(key)) used.set(key, "");
      return lead + (used.get(key) || ref);
    });

  /** 따로 둔 CSS·JS 파일을 HTML 안으로 합친다 */
  const inline = (html: string, base: string) =>
    html
      .replace(/<link\b[^>]*>/gi, (tag) => {
        const href = /\bhref\s*=\s*(["'])(.*?)\1/i.exec(tag)?.[2];
        if (!/\brel\s*=\s*["']?stylesheet/i.test(tag) || !href || isExternal(href)) return tag;
        const path = resolve(base, href);
        const css = get(path);
        if (!css) {
          missing.add(href);
          return tag;
        }
        // CSS 안의 url(...) 은 그 CSS 파일 위치가 기준이다
        return `<style>\n${rewrite(text(css.data), dirOf(css.path), true).replace(/<\/style/gi, "<\\/style")}\n</style>`;
      })
      .replace(/<script\b([^>]*)>\s*<\/script>/gi, (tag, attrs: string) => {
        const m = /\bsrc\s*=\s*(["'])(.*?)\1/i.exec(attrs);
        if (!m || isExternal(m[2])) return tag;
        const js = get(resolve(base, m[2]));
        if (!js) {
          missing.add(m[2]);
          return tag;
        }
        // 스크립트 안의 경로는 HTML 위치가 기준이다 (아래 rewrite 에서 HTML 전체와 함께 바꾼다)
        return `<script${attrs.replace(m[0], "")}>\n${text(js.data).replace(/<\/script/gi, "<\\/script")}\n</script>`;
      });

  const sources = [indexes[0].path.slice(root.length), get("mobile.html")?.path ?? get("mobile.htm")?.path].filter((p): p is string => !!p);
  const merged = sources.map((path) => ({ path, html: inline(text(get(path)!.data), dirOf(path)) }));

  // 1) 쓰인 사진을 찾는다
  for (const s of merged) rewrite(s.html, dirOf(s.path));
  if (missing.size) throw new BannerZipError(`HTML 에서 쓰는 파일이 zip 안에 없습니다: ${[...missing].slice(0, 8).join(", ")}${missing.size > 8 ? ` 외 ${missing.size - 8}개` : ""}`);

  // 2) 쓰인 사진만 올린다
  const keys = [...used.keys()];
  let done = 0;
  onProgress?.(0, keys.length);
  for (const key of keys) {
    const e = files.get(key)!;
    const name = e.path.split("/").pop()!;
    const type = IMAGE_TYPE[name.split(".").pop()!.toLowerCase()];
    try {
      used.set(key, await upload(new File([e.data as BlobPart], name, { type })));
    } catch (err) {
      throw new BannerZipError(`'${e.path}' 을(를) 올리지 못했습니다: ${err instanceof Error ? err.message : "알 수 없는 오류"}`);
    }
    onProgress?.(++done, keys.length);
  }

  // 3) 경로를 올린 주소로 바꾼다
  const [html, mobileHtml = null] = merged.map((s) => rewrite(s.html, dirOf(s.path)));
  for (const [label, body] of [
    ["index.html", html],
    ["mobile.html", mobileHtml],
  ] as const) {
    if (body && body.length > BANNER_HTML_MAX) throw new BannerZipError(`${label} 이 너무 큽니다 (합친 뒤 ${Math.round(body.length / 1000)}KB, 500KB 까지). HTML 안에 글자로 넣은 사진(base64)은 images 폴더의 파일로 빼 주세요.`);
  }
  const unused = [...files.values()].filter((e) => IMAGE_EXT.test(e.path) && !used.has(e.path.toLowerCase())).map((e) => e.path);
  return { html, mobileHtml, images: keys.length, unused };
}
