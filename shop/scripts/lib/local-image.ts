// 목업 사진을 실제 업로드와 같은 방식(WebP 여러 크기, src/lib/image.ts 이름 규칙)으로 로컬 업로드 폴더에 저장한다.
import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { encodeImage } from "../../src/lib/server/image-encode";

/** 같은 사진은 같은 이름(mock<키>-<내용해시>)이라 다시 실행해도 쌓이지 않는다. 반환: DB 에 넣을 주소와 만든 파일 이름들 */
export async function saveMockImage(input: Buffer, key: string, uploadDir: string): Promise<{ url: string; names: string[] }> {
  const id = `mock${key.replace(/[^a-z0-9]/g, "")}-${createHash("sha256").update(input).digest("hex").slice(0, 16)}`;
  const img = await encodeImage(input);
  const names = img.files.map((f) => `${id}${img.flag}${f.suffix}.${f.ext}`);
  await Promise.all(img.files.map((f, i) => writeFile(path.join(uploadDir, names[i]), f.body)));
  return { url: `/uploads/${names[0]}`, names };
}
