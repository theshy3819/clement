import { randomBytes } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { AppError, badRequest } from "./errors";
import { imageVariant, LARGE_UPLOAD_MAX_BYTES, listAnimationSrc, UPLOAD_MAX_BYTES, VARIANT_WIDTHS } from "../image";
import { encodeImage, type EncodedImage, type EncodeOptions } from "./image-encode";

// 이미지 저장소 (상품 이미지·후기 사진). 올린 사진은 WebP 여러 크기로 변환해 저장한다 (image-encode.ts).
// - Supabase Storage: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY 가 있으면 사용. 공개 버킷(STORAGE_BUCKET, 기본 products)에 올리고
//   공개 주소(https://<project>.supabase.co/storage/v1/object/public/<bucket>/<파일명>)를 DB 에 저장한다.
// - 로컬 폴더: 개발용. UPLOAD_DIR(기본 .data/uploads)에 저장하고 /uploads/<파일명> 으로 내려준다.
// Vercel 같은 서버리스는 서버에 쓴 파일이 사라지므로, Vercel 에서는 Storage 설정이 없으면 업로드를 막는다.


const TYPES = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
} as const;
type Ext = keyof typeof TYPES;

/**
 * 저장 파일 이름 규칙: <시각36진수>-<랜덤16hex>[s|a][-w400|-w800|-m640].<확장자>
 * s/a 와 -w 크기가 붙은 이름은 변환된 사진(src/lib/image.ts). 붙지 않은 이름은 변환 전에 올린 예전 사진.
 * DB 에는 크기(-w) 없는 이름만 저장한다.
 */
const ID = "[a-z0-9]+-[a-f0-9]{16}";
const MAIN_RE = new RegExp(`^${ID}[sa]?\\.(?:jpg|png|webp|gif)$`);
const FILE_RE = new RegExp(`^${ID}(?:[sa](?:-w(?:400|800)|-m(?:400|640))?)?\\.(?:jpg|png|webp|gif)$`);

/** 확장자나 Content-Type 은 믿지 않고 파일 앞부분(매직 바이트)으로 형식을 판별한다. */
function sniff(b: Buffer): Ext | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (b.toString("ascii", 0, 4) === "GIF8") return "gif";
  return null;
}

// ---------------------------------------------------------------- 저장소

interface ImageStore {
  put(name: string, body: Buffer, type: string): Promise<string>;
}

const localDir = () => path.resolve(/*turbopackIgnore: true*/ process.env.UPLOAD_DIR ?? ".data/uploads");

const localStore: ImageStore = {
  async put(name, body) {
    await mkdir(localDir(), { recursive: true });
    await writeFile(path.join(localDir(), name), body, { flag: "wx" });
    return `/uploads/${name}`;
  },
};

const supabaseConfig = () => {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const bucket = process.env.STORAGE_BUCKET || "products";
  return url && key ? { url, key, bucket } : null;
};

/** Supabase 공개 버킷 주소 (끝에 / 포함). 설정이 없으면 null */
export function storagePublicBase() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const bucket = process.env.STORAGE_BUCKET || "products";
  return url ? `${url}/storage/v1/object/public/${bucket}/` : null;
}

const supabaseStore = (c: { url: string; key: string; bucket: string }): ImageStore => ({
  async put(name, body, type) {
    // Storage REST API. 같은 이름이 있으면 덮어쓰지 않는다(x-upsert: false)
    const res = await fetch(`${c.url}/storage/v1/object/${encodeURIComponent(c.bucket)}/${name}`, {
      method: "POST",
      headers: {
        ...storageAuth(c.key),
        "Content-Type": type,
        "Cache-Control": "max-age=31536000",
        "x-upsert": "false",
      },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`[uploads] Supabase Storage ${res.status}: ${detail.slice(0, 300)}`);
      throw new AppError(502, "UPLOAD_FAILED", "이미지를 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.");
    }
    return `${storagePublicBase()}${name}`;
  },
});

function store(): ImageStore {
  const sb = supabaseConfig();
  if (sb) return supabaseStore(sb);
  if (process.env.VERCEL) {
    throw new AppError(503, "STORAGE_NOT_CONFIGURED", "이미지 저장소가 설정되지 않았습니다. SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 를 설정하세요.");
  }
  return localStore;
}

// ---------------------------------------------------------------- 공개 함수

/** 새 파일 id (<시각36진수>-<랜덤16hex>) */
export const newImageId = () => `${Date.now().toString(36)}-${randomBytes(8).toString("hex")}`;

/** 변환한 사진의 모든 크기를 저장하고 큰 사진 주소를 돌려준다 */
export async function storeEncoded(id: string, img: EncodedImage): Promise<string> {
  const s = store();
  const urls = await Promise.all(img.files.map((f) => s.put(`${id}${img.flag}${f.suffix}.${f.ext}`, f.body, f.type)));
  return urls[0];
}

/**
 * 업로드 사진을 형식 확인 → WebP 여러 크기로 변환 → 저장. 반환값은 DB 에 넣을 큰 사진 주소.
 * encode 는 관리자 업로드만 넘긴다(상점 설정 media). 회원 업로드는 늘 기본값으로 다시 변환해
 * 올린 파일이 그대로 공개되는 일이 없게 한다(촬영 위치 같은 메타데이터 제거).
 */
export async function saveImage(file: File, maxBytes: number = UPLOAD_MAX_BYTES, encode: EncodeOptions = {}): Promise<string> {
  if (file.size > maxBytes) throw badRequest(`이미지는 ${maxBytes / 1024 / 1024}MB 이하만 올릴 수 있습니다.`);
  return saveBuffer(Buffer.from(await file.arrayBuffer()), encode);
}

async function saveBuffer(buf: Buffer, encode: EncodeOptions): Promise<string> {
  if (!sniff(buf)) throw badRequest("JPG, PNG, WEBP, GIF 이미지만 올릴 수 있습니다.");
  const encoded = await encodeImage(buf, encode).catch((e) => {
    console.error("[uploads] 이미지 변환 실패:", e);
    throw badRequest("이미지를 읽을 수 없습니다. 다른 파일로 시도해 주세요.");
  });
  return storeEncoded(newImageId(), encoded);
}

// ---------------------------------------------------------------- 큰 파일 (관리자)
// Vercel 은 요청 하나를 4.5MB 까지만 받으므로, 그보다 큰 파일은 브라우저가 Storage 로 바로 올린다.
//   1) startLargeUpload: 임시 자리(tmp/<id>)에 한 번만 쓸 수 있는 업로드 주소를 만들어 준다
//   2) 브라우저가 그 주소로 파일을 올린다
//   3) finishLargeUpload: 서버가 임시 파일을 받아 보통 업로드와 똑같이 변환·저장하고 임시 파일을 지운다

const TMP_RE = new RegExp(`^tmp/${ID}$`);
// 새 Secret 키(sb_secret_…)는 JWT 가 아니라 apikey 헤더로만 보낸다. 예전 service_role(JWT)은 Bearer 도 함께.
function storageAuth(key: string): Record<string, string> {
  return key.startsWith("eyJ") ? { apikey: key, Authorization: `Bearer ${key}` } : { apikey: key };
}

/** 로컬 폴더에 저장하는 개발 환경인지 (요청 크기 한도가 없어 큰 파일도 보통 업로드로 받는다) */
export const usesLocalStore = () => !supabaseConfig() && !process.env.VERCEL;

/** 큰 파일을 올릴 임시 자리와 업로드 주소. Storage 를 쓰지 않으면 null */
export async function startLargeUpload(): Promise<{ path: string; uploadUrl: string } | null> {
  const c = supabaseConfig();
  if (!c) return null;
  const path = `tmp/${newImageId()}`;
  const res = await fetch(`${c.url}/storage/v1/object/upload/sign/${encodeURIComponent(c.bucket)}/${path}`, {
    method: "POST",
    headers: { ...storageAuth(c.key), "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => null)) as { url?: string } | null;
  if (!res.ok || !json?.url) {
    console.error(`[uploads] 업로드 주소 발급 실패 ${res.status}`);
    throw new AppError(502, "UPLOAD_FAILED", "이미지를 올릴 준비를 하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
  return { path, uploadUrl: `${c.url}/storage/v1${json.url}` };
}

/** 임시 자리에 올라온 파일을 변환해 저장하고 큰 사진 주소를 돌려준다. 임시 파일은 성공·실패와 상관없이 지운다 */
export async function finishLargeUpload(tmpPath: string, encode: EncodeOptions = {}): Promise<{ url: string; size: number }> {
  const c = supabaseConfig();
  if (!c || !TMP_RE.test(tmpPath)) throw badRequest("올린 파일을 찾을 수 없습니다.");
  const object = `${c.url}/storage/v1/object/${encodeURIComponent(c.bucket)}/${tmpPath}`;
  try {
    const res = await fetch(object, { headers: storageAuth(c.key), signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw badRequest("올린 파일을 찾을 수 없습니다. 다시 올려 주세요.");
    const tooBig = badRequest(`이미지는 ${LARGE_UPLOAD_MAX_BYTES / 1024 / 1024}MB 이하만 올릴 수 있습니다.`);
    if (Number(res.headers.get("content-length") ?? 0) > LARGE_UPLOAD_MAX_BYTES) throw tooBig;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > LARGE_UPLOAD_MAX_BYTES) throw tooBig;
    return { url: await saveBuffer(buf, encode), size: buf.length };
  } finally {
    await fetch(object, { method: "DELETE", headers: storageAuth(c.key), signal: AbortSignal.timeout(15_000) }).catch((e) =>
      console.error("[uploads] 임시 파일 삭제 실패:", tmpPath, e),
    );
  }
}

/** 임시 자리에 이보다 오래 남은 파일은 버려진 것으로 본다 (올리고 변환하는 데 길어야 몇 분) */
export const TMP_UPLOAD_MAX_AGE_MS = 60 * 60 * 1000;

/** 임시 파일 이름(<시각36진수>-<랜덤16hex>)에서 만든 시각. 규칙에 안 맞으면 null */
export function tmpUploadTime(name: string): number | null {
  if (!new RegExp(`^${ID}$`).test(name)) return null;
  const t = parseInt(name.slice(0, name.indexOf("-")), 36);
  return Number.isFinite(t) ? t : null;
}

/**
 * 버려진 임시 파일 정리: 업로드 주소만 받고 올리다 만 파일, 변환 요청(PUT)이 오지 않은 파일이 tmp/ 에 남는다.
 * 공개 버킷이라 변환 전 원본이 주소로 열리므로 오래 두지 않는다. 한 번에 최대 limit 개. 실패해도 예외를 던지지 않는다.
 */
export async function cleanupTmpUploads(now = Date.now(), limit = 200): Promise<{ checked: number; deleted: number }> {
  const c = supabaseConfig();
  if (!c) return { checked: 0, deleted: 0 };
  const bucket = encodeURIComponent(c.bucket);
  try {
    const res = await fetch(`${c.url}/storage/v1/object/list/${bucket}`, {
      method: "POST",
      headers: { ...storageAuth(c.key), "Content-Type": "application/json" },
      // 이름이 만든 시각으로 시작하므로 이름순 = 오래된 순
      body: JSON.stringify({ prefix: "tmp/", limit, offset: 0, sortBy: { column: "name", order: "asc" } }),
      signal: AbortSignal.timeout(15_000),
    });
    const list = (await res.json().catch(() => null)) as { name?: unknown }[] | null;
    if (!res.ok || !Array.isArray(list)) {
      console.error(`[uploads] 임시 파일 목록 실패 ${res.status}`);
      return { checked: 0, deleted: 0 };
    }
    const old = list.flatMap((o) => {
      const t = typeof o.name === "string" ? tmpUploadTime(o.name) : null;
      return t !== null && now - t > TMP_UPLOAD_MAX_AGE_MS ? [`tmp/${o.name}`] : [];
    });
    if (!old.length) return { checked: list.length, deleted: 0 };
    const del = await fetch(`${c.url}/storage/v1/object/${bucket}`, {
      method: "DELETE",
      headers: { ...storageAuth(c.key), "Content-Type": "application/json" },
      body: JSON.stringify({ prefixes: old }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!del.ok) {
      console.error(`[uploads] 임시 파일 정리 실패 ${del.status}`);
      return { checked: list.length, deleted: 0 };
    }
    return { checked: list.length, deleted: old.length };
  } catch (e) {
    console.error("[uploads] 임시 파일 정리 실패:", e);
    return { checked: 0, deleted: 0 };
  }
}

/** 우리가 올린 이미지 주소인지 (로컬 /uploads/... 또는 우리 Storage 버킷) */
export function isUploadedImageUrl(url: string) {
  if (url.startsWith("/uploads/")) return MAIN_RE.test(url.slice("/uploads/".length));
  const base = storagePublicBase();
  return !!base && url.startsWith(base) && MAIN_RE.test(url.slice(base.length));
}

/** 로컬 저장소 파일 읽기 (/uploads/[name] 라우트). Storage 이미지는 Supabase 가 직접 내려준다 */
export async function readImage(name: string): Promise<{ body: Buffer; type: string } | null> {
  if (!FILE_RE.test(name)) return null;
  try {
    const body = await readFile(path.join(localDir(), name));
    return { body, type: TYPES[name.split(".").pop() as Ext] };
  } catch {
    return null;
  }
}

/**
 * 올린 사진 지우기 (큰 사진과 작은 크기들). 후기를 완전히 지울 때 쓴다.
 * 우리 저장소 주소(isUploadedImageUrl)만 지우고, 실패해도 던지지 않고 기록만 남긴다 (DB 는 이미 지운 뒤라 되돌릴 수 없다).
 * 돌려주는 값: 지운 파일 수 (Storage 는 요청한 수).
 */
export async function removeUploadedImages(urls: string[]): Promise<number> {
  const local = new Set<string>();
  const remote = new Set<string>();
  const base = storagePublicBase();
  for (const url of urls) {
    if (!isUploadedImageUrl(url)) continue;
    // 큰 사진 + 가로 400·800 + 움직이는 사진의 목록용 작은 사진(예전 이름 -m400 포함). 없는 크기는 지울 때 그냥 넘어간다
    const small = listAnimationSrc(url);
    const all = [url, ...VARIANT_WIDTHS.map((w) => imageVariant(url, w)), ...(small ? [small, small.replace("-m640.", "-m400.")] : [])];
    for (const u of new Set(all)) {
      if (u.startsWith("/uploads/")) local.add(u.slice("/uploads/".length));
      else if (base && u.startsWith(base)) remote.add(u.slice(base.length));
    }
  }
  const names = (set: Set<string>) => [...set].filter((n) => FILE_RE.test(n));
  let removed = 0;
  const sb = supabaseConfig();
  if (remote.size && sb) {
    try {
      // Storage REST API: 여러 파일 한 번에 지우기
      const res = await fetch(`${sb.url}/storage/v1/object/${encodeURIComponent(sb.bucket)}`, {
        method: "DELETE",
        headers: { ...storageAuth(sb.key), "Content-Type": "application/json" },
        body: JSON.stringify({ prefixes: names(remote) }),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) removed += names(remote).length;
      else console.error(`[uploads] 사진 삭제 실패 ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
    } catch (e) {
      console.error("[uploads] 사진 삭제 실패:", e);
    }
  }
  for (const n of names(local)) {
    try {
      await unlink(path.join(localDir(), n));
      removed++;
    } catch {
      // 이미 없는 파일
    }
  }
  return removed;
}
