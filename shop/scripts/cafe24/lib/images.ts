// Cafe24 서버에 있는 사진을 내려받아 새 쇼핑몰 저장소(로컬 폴더 또는 Supabase Storage)로 옮긴다.
// 관리자 업로드와 같은 변환(WebP 여러 크기)을 거치므로 화면에서는 직접 올린 사진과 똑같이 다뤄진다.
import path from "node:path";
import { encodeImage } from "../../../src/lib/server/image-encode";
import { newImageId, storeEncoded } from "../../../src/lib/server/uploads";
import { readJson, workDir, writeJson } from "./files";

const MAX_DOWNLOAD = 30 * 1024 * 1024;
const CONCURRENCY = 4;
const RETRIES = 4;

const manifestFile = () => path.join(workDir(), "images.json");

export class ImageMover {
  private done: Record<string, string>;
  private dirty = 0;
  readonly failed = new Map<string, string>();
  moved = 0;

  constructor() {
    this.done = readJson<Record<string, string>>(manifestFile()) ?? {};
  }

  /** 이미 옮긴 사진이면 새 쇼핑몰 주소, 아니면 undefined */
  known(url: string) {
    return this.done[url];
  }

  save() {
    if (this.dirty) writeJson(manifestFile(), this.done);
    this.dirty = 0;
  }

  /** 내려받기. 접속이 끊기거나 서버 오류(5xx·429)면 잠시 쉬고 다시 시도한다 */
  private async download(url: string) {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(60_000), redirect: "follow" });
        if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { final: res.status < 500 && res.status !== 429 });
        if (Number(res.headers.get("content-length") ?? 0) > MAX_DOWNLOAD) throw Object.assign(new Error("30MB 초과"), { final: true });
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > MAX_DOWNLOAD) throw Object.assign(new Error("30MB 초과"), { final: true });
        return buf;
      } catch (e) {
        if ((e as { final?: boolean }).final || attempt >= RETRIES) {
          const cause = (e as { cause?: { code?: string } }).cause?.code;
          throw cause ? new Error(`${(e as Error).message} (${cause})`) : e;
        }
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }
  }

  private async moveOne(url: string) {
    if (this.done[url] || this.failed.has(url)) return;
    try {
      const buf = await this.download(url);
      const stored = await storeEncoded(newImageId(), await encodeImage(buf));
      this.done[url] = stored;
      this.moved++;
      if (++this.dirty >= 20) this.save();
    } catch (e) {
      this.failed.set(url, e instanceof Error ? e.message : String(e));
    }
  }

  /** 여러 장을 동시에 몇 개씩 옮긴다. 실패한 사진은 failed 에 남기고 계속한다 */
  async moveAll(urls: string[], onProgress?: (done: number, total: number) => void) {
    const todo = [...new Set(urls)].filter((u) => !this.done[u] && !this.failed.has(u));
    let next = 0;
    let finished = 0;
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (next < todo.length) {
          await this.moveOne(todo[next++]);
          onProgress?.(++finished, todo.length);
        }
      }),
    );
    this.save();
  }
}
