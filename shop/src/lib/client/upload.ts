"use client";

// 브라우저에서 사진을 줄인 뒤 업로드한다.
// 휴대폰 원본 사진(수 MB, 4000px 이상)을 그대로 보내면 느리고, Vercel 은 요청 하나를 4.5MB 까지만 받는다.
// 서버가 어차피 가로 1600px 이하 WebP 로 바꾸므로(src/lib/server/image-encode.ts), 미리 가로 2000px 정도로 줄여 보낸다.
// - GIF·움직이는 WebP 는 캔버스로 그리면 움직임이 사라지므로 그대로 보낸다 (크기 한도만 확인).
// - 이미 작은 사진, 캔버스로 다루기엔 너무 큰 사진(아주 긴 상세 이미지 등)도 그대로 보낸다.
// - 그래도 4MB 가 넘는 파일(대개 GIF): 관리자는 저장소로 바로 올린 뒤 서버가 변환한다 (uploadLarge, 20MB 까지). 회원은 올릴 수 없다.
import { LARGE_UPLOAD_MAX_BYTES, UPLOAD_MAX_BYTES } from "@/lib/image";
import { ApiError } from "./api";

const MAX_WIDTH = 2000;
/** 이 크기 이하이고 가로도 MAX_WIDTH 이하면 손대지 않는다 */
const SMALL_ENOUGH = 1.5 * 1024 * 1024;
/** iOS Safari 캔버스 면적 한도(약 1,670만 px)보다 작게 */
const MAX_CANVAS_PIXELS = 16_000_000;

const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)}MB`;

/** 움직이는 사진인지 (GIF 는 항상 그대로 보내므로 GIF 여부만, WebP 는 ANIM 청크로 확인) */
async function isAnimatedOrGif(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const ascii = String.fromCharCode(...head);
  if (ascii.startsWith("GIF8")) return true;
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") {
    // VP8X 확장 헤더의 애니메이션 플래그(0x02)
    return ascii.slice(12, 16) === "VP8X" && (head[20] & 0x02) !== 0;
  }
  return false;
}

/** 업로드 전에 사진을 알맞은 크기로 줄인다. 줄일 필요가 없거나 줄일 수 없으면 원본 그대로 */
export async function shrinkImage(file: File): Promise<File> {
  if (await isAnimatedOrGif(file)) return file;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file; // 브라우저가 못 읽는 형식은 서버 판단에 맡긴다
  }
  try {
    const { width, height } = bitmap;
    // 글자가 든 PNG(배너·안내 그림)는 여기서 손실 압축하면 번지므로, 한 번에 보낼 수 있는 크기면 그대로 보낸다 (서버가 near-lossless 로 바꾼다)
    const keep = file.type === "image/png" ? UPLOAD_MAX_BYTES : SMALL_ENOUGH;
    if (width <= MAX_WIDTH && file.size <= keep) return file;
    const scale = Math.min(1, MAX_WIDTH / width);
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    if (w * h > MAX_CANVAS_PIXELS) return file;

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, w, h);
    // PNG 는 투명 배경을 살리려고 WebP(지원 안 하면 PNG), 나머지는 JPG
    const type = file.type === "image/png" ? "image/webp" : "image/jpeg";
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.95));
    if (!blob || blob.size >= file.size) return file;
    const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + `.${ext}`, { type: blob.type });
  } finally {
    bitmap.close();
  }
}

const fail = (res: Response, json: { error?: { code?: string; message?: string } } | null) =>
  new ApiError(res.status, json?.error?.code ?? "UPLOAD_FAILED", json?.error?.message ?? "사진을 올리지 못했습니다.");

/**
 * 4MB 가 넘는 파일(관리자): 서버에서 업로드 주소를 받아 저장소로 바로 올리고, 서버에 변환을 맡긴다.
 * 저장소를 쓰지 않는 개발 환경이면 null (보통 업로드로 보낸다).
 */
async function uploadLarge(file: File): Promise<string | null> {
  const api = (method: "POST" | "PUT", body: unknown) =>
    fetch("/api/admin/uploads/large", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  const started = await api("POST", { size: file.size });
  const start = await started.json().catch(() => null);
  if (!started.ok) throw fail(started, start);
  if (!start.uploadUrl) return null;

  const put = await fetch(start.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file });
  if (!put.ok) throw new ApiError(put.status, "UPLOAD_FAILED", "사진을 올리지 못했습니다. 잠시 후 다시 시도해 주세요.");

  const done = await api("PUT", { path: start.path });
  const json = await done.json().catch(() => null);
  if (!done.ok) throw fail(done, json);
  return json.url as string;
}

/**
 * 사진을 줄여서 올리고 저장된 주소를 돌려준다.
 * endpoint: 관리자 "/api/admin/uploads", 회원 "/api/me/uploads"
 */
export async function uploadImage(file: File, endpoint: "/api/admin/uploads" | "/api/me/uploads"): Promise<string> {
  const ready = await shrinkImage(file);
  if (ready.size > UPLOAD_MAX_BYTES) {
    const max = endpoint === "/api/admin/uploads" ? LARGE_UPLOAD_MAX_BYTES : UPLOAD_MAX_BYTES;
    if (ready.size > max) {
      throw new ApiError(413, "FILE_TOO_LARGE", `'${file.name}' 이(가) 너무 큽니다 (${mb(ready.size)}). 움직이는 사진(GIF)은 ${mb(max)} 이하만 올릴 수 있습니다.`);
    }
    const url = await uploadLarge(ready);
    if (url) return url;
  }
  const form = new FormData();
  form.append("file", ready);
  const res = await fetch(endpoint, { method: "POST", body: form });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const fallback = res.status === 413 ? "사진이 너무 큽니다." : "사진을 올리지 못했습니다.";
    throw new ApiError(res.status, json?.error?.code ?? "UPLOAD_FAILED", json?.error?.message ?? fallback);
  }
  return json.url as string;
}
