// P06 확인 항목: 움직이는 사진 변환 방식 두 가지, 글자가 든 PNG, 상세 사진 한도(150장), 메타 피드 사진(JPEG).
import { mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { builtinStickers } from "@/lib/client/watermark";
import { categoryChain, resolveDetailCommon } from "@/lib/detail-common";
import { DETAIL_MAX_BLOCKS, DETAIL_WRAP_CLASS, detailCss, detailRoom, isEmptyBlock, isTemplateAsset, styledText, type DetailBlock } from "@/lib/detail-layout";
import { feedImage } from "@/lib/feed-image";
import { imageSources, imageVariant, isAnimatedImage, isOptimizedImage, LARGE_UPLOAD_MAX_BYTES, listAnimationSrc, MAX_DETAIL_IMAGES } from "@/lib/image";
import { productInput } from "./admin/validation";
import { encodeImage } from "./image-encode";
import { isUploadedImageUrl, saveImage, TMP_UPLOAD_MAX_AGE_MS, tmpUploadTime } from "./uploads";

/** 장면마다 색이 다른 움직이는 GIF */
async function gif(width = 96, height = 64, frames = 4): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * frames * 4);
  for (let f = 0; f < frames; f++)
    for (let i = 0; i < width * height; i++) {
      const o = (f * width * height + i) * 4;
      raw[o] = (f * 60) % 256;
      raw[o + 1] = (i % width) * 2;
      raw[o + 2] = 200 - f * 40;
      raw[o + 3] = 255;
    }
  return sharp(raw, { raw: { width, height: height * frames, channels: 4, pageHeight: height }, animated: true }).gif({ delay: Array(frames).fill(120), loop: 0 }).toBuffer();
}

/** 사진처럼 색이 부드럽게 변하고 화소마다 조금씩 다른 그림 */
function noise(width: number, height: number) {
  const raw = Buffer.alloc(width * height * 3);
  let seed = 7;
  const grain = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed >>> 24) % 24;
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 3;
      raw[o] = Math.min(255, Math.round((x / width) * 220) + grain());
      raw[o + 1] = Math.min(255, Math.round((y / height) * 220) + grain());
      raw[o + 2] = Math.min(255, Math.round(110 + 100 * Math.sin((x + y) / 37)) + grain());
    }
  return sharp(raw, { raw: { width, height, channels: 3 } });
}

const pages = async (b: Buffer) => (await sharp(b, { animated: true }).metadata()).pages ?? 1;
const format = async (b: Buffer) => (await sharp(b).metadata()).format;
const bySuffix = (img: Awaited<ReturnType<typeof encodeImage>>) => Object.fromEntries(img.files.map((f) => [f.suffix, f]));

describe("움직이는 사진 변환 (media.animatedMode)", () => {
  it("webp: 큰 사진은 움직이는 WebP, 목록용 -m640 도 움직이는 WebP, 작은 크기는 정지 WebP", async () => {
    const input = await gif();
    const img = await encodeImage(input, { animated: "webp" });
    const f = bySuffix(img);
    expect(img.flag).toBe("a");
    expect(img.ext).toBe("webp");
    expect(Object.keys(f).sort()).toEqual(["", "-m640", "-w400", "-w800"]);
    expect(img.files.every((x) => x.ext === "webp" && x.type === "image/webp")).toBe(true);
    expect(await format(f[""].body)).toBe("webp");
    expect(await pages(f[""].body)).toBe(4);
    expect(await pages(f["-m640"].body)).toBe(4);
    expect(await pages(f["-w800"].body)).toBe(1);
  });

  it("original: 큰 사진은 올린 GIF 그대로, -m640 은 움직이는 WebP, 작은 크기는 정지 WebP", async () => {
    const input = await gif();
    const img = await encodeImage(input, { animated: "original" });
    const f = bySuffix(img);
    expect(img.flag).toBe("a");
    expect(img.ext).toBe("gif");
    expect(f[""].ext).toBe("gif");
    expect(f[""].type).toBe("image/gif");
    expect(f[""].body.equals(input)).toBe(true);
    expect(f["-m640"].ext).toBe("webp");
    expect(await format(f["-m640"].body)).toBe("webp");
    expect(await pages(f["-m640"].body)).toBe(4);
    expect(f["-w800"].ext).toBe("webp");
    expect(f["-w400"].ext).toBe("webp");
    expect(await pages(f["-w400"].body)).toBe(1);
  });

  it("옵션을 안 주면 webp (회원 업로드는 늘 다시 변환한다)", async () => {
    const img = await encodeImage(await gif());
    expect(img.ext).toBe("webp");
  });

  it("original 이어도 정지 사진은 평소대로 WebP 로 바꾼다", async () => {
    const img = await encodeImage(await noise(300, 200).jpeg().toBuffer(), { animated: "original" });
    expect(img.flag).toBe("s");
    expect(img.files.map((x) => x.ext)).toEqual(["webp", "webp", "webp"]);
  });
});

describe("정지 사진", () => {
  it("촬영 정보(EXIF)를 지우고 품질 설정을 따른다", async () => {
    const input = await noise(600, 400)
      .jpeg({ quality: 95 })
      .withExif({ IFD0: { Copyright: "someone", ImageDescription: "secret place" } })
      .toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const hi = await encodeImage(input, { stillQuality: 95 });
    const lo = await encodeImage(input, { stillQuality: 60 });
    expect((await sharp(hi.files[0].body).metadata()).exif).toBeUndefined();
    expect(lo.files[0].body.length).toBeLessThan(hi.files[0].body.length);
  });

  it("글자·도형 위주 PNG 는 near-lossless 라 색이 거의 그대로다", async () => {
    // 흰 바탕에 검정·빨강 세로 줄 (글자 가장자리처럼 경계가 날카로운 그림)
    const w = 240;
    const h = 120;
    const raw = Buffer.alloc(w * h * 3, 255);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 3;
        if (x % 12 < 2) raw.fill(0, o, o + 3);
        else if (x % 12 === 6) raw.set([220, 20, 20], o);
      }
    const png = await sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
    const img = await encodeImage(png);
    expect(img.ext).toBe("webp");
    const out = await sharp(img.files[0].body).removeAlpha().raw().toBuffer();
    let worst = 0;
    for (let i = 0; i < raw.length; i++) worst = Math.max(worst, Math.abs(raw[i] - out[i]));
    expect(worst).toBeLessThanOrEqual(12);
  });

  it("사진 같은 PNG 는 손실 WebP 로 줄인다", async () => {
    const png = await noise(400, 300).png().toBuffer();
    const img = await encodeImage(png);
    expect(img.files[0].body.length).toBeLessThan(png.length * 0.8);
  });
});

describe("업로드 저장 (로컬 폴더)", () => {
  let dir = "";
  const before = process.env.UPLOAD_DIR;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "p06-uploads-"));
    process.env.UPLOAD_DIR = dir;
  });
  afterAll(async () => {
    if (before === undefined) delete process.env.UPLOAD_DIR;
    else process.env.UPLOAD_DIR = before;
    await rm(dir, { recursive: true, force: true });
  });

  it("original: <id>a.gif 와 <id>a-m640.webp 가 같이 저장되고 주소 규칙이 그 파일을 가리킨다", async () => {
    const input = await gif();
    const url = await saveImage(new File([new Uint8Array(input)], "a.gif", { type: "image/gif" }), LARGE_UPLOAD_MAX_BYTES, { animated: "original" });
    expect(url).toMatch(/^\/uploads\/[a-z0-9]+-[a-f0-9]{16}a\.gif$/);
    expect(isUploadedImageUrl(url)).toBe(true);
    expect(isOptimizedImage(url)).toBe(true);
    expect(isAnimatedImage(url)).toBe(true);
    const names = new Set(await readdir(dir));
    const name = (u: string | null) => u!.slice("/uploads/".length);
    expect(names.has(name(url))).toBe(true);
    expect(imageVariant(url, 800)).toMatch(/a-w800\.webp$/);
    expect(names.has(name(imageVariant(url, 800)))).toBe(true);
    expect(names.has(name(imageVariant(url, 400)))).toBe(true);
    expect(listAnimationSrc(url)).toMatch(/a-m640\.webp$/);
    expect(names.has(name(listAnimationSrc(url)))).toBe(true);
    // 상세·팝업은 움직이는 원본을, 목록은 정지 WebP 를 쓴다
    expect(imageSources(url, "100vw", { animate: true }).src).toBe(url);
    expect(imageSources(url, "100vw").src).toMatch(/a-w800\.webp$/);
  });

  it("webp: <id>a.webp 와 <id>a-m640.webp", async () => {
    const input = await gif();
    const url = await saveImage(new File([new Uint8Array(input)], "a.gif", { type: "image/gif" }), LARGE_UPLOAD_MAX_BYTES, { animated: "webp" });
    expect(url).toMatch(/a\.webp$/);
    const names = new Set(await readdir(dir));
    expect(names.has(listAnimationSrc(url)!.slice("/uploads/".length))).toBe(true);
  });

  it("한도(20MB)를 넘는 파일과 이미지가 아닌 파일은 거절한다", async () => {
    const big = new File([new Uint8Array(LARGE_UPLOAD_MAX_BYTES + 1)], "big.gif", { type: "image/gif" });
    await expect(saveImage(big, LARGE_UPLOAD_MAX_BYTES)).rejects.toThrow("20MB 이하");
    const html = new File(["<html><script>alert(1)</script></html>".padEnd(64, " ")], "x.gif", { type: "image/gif" });
    await expect(saveImage(html, LARGE_UPLOAD_MAX_BYTES)).rejects.toThrow("JPG, PNG, WEBP, GIF");
  });

  it("메타 피드 사진 주소는 JPEG 로 열린다", async () => {
    const url = await saveImage(new File([new Uint8Array(await noise(500, 500).png().toBuffer())], "p.png", { type: "image/png" }));
    const link = feedImage(url, "https://shop.example");
    expect(link).toMatch(/^https:\/\/shop\.example\/api\/meta\/image\/[a-z0-9]+-[a-f0-9]{16}s\.webp\.jpg$/);
    const { GET } = await import("@/app/api/meta/image/[name]/route");
    const name = link.slice(link.lastIndexOf("/") + 1);
    const res = await GET(new Request(link), { params: Promise.resolve({ name }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(await format(Buffer.from(await res.arrayBuffer()))).toBe("jpeg");
    // 우리 업로드 규칙이 아닌 이름은 바꿔 주지 않는다
    for (const bad of ["../../etc/passwd.jpg", "abc.webp.jpg", name.replace(".webp.jpg", "-w400.webp.jpg"), name.replace(".jpg", "")]) {
      expect((await GET(new Request(link), { params: Promise.resolve({ name: bad }) })).status).toBe(404);
    }
  });
});

describe("피드 사진 주소 (feedImage)", () => {
  const origin = "https://shop.example";
  const id = "mabc123-0123456789abcdef";
  it("WebP 업로드 사진은 JPEG 변환 주소로", () => {
    expect(feedImage(`/uploads/${id}s.webp`, origin)).toBe(`${origin}/api/meta/image/${id}s.webp.jpg`);
    expect(feedImage(`https://x.supabase.co/storage/v1/object/public/products/${id}s.webp`, origin)).toBe(`${origin}/api/meta/image/${id}s.webp.jpg`);
  });
  it("움직이는 사진은 첫 장면 정지 사진(가로 800)", () => {
    expect(feedImage(`/uploads/${id}a.webp`, origin)).toBe(`${origin}/api/meta/image/${id}a-w800.webp.jpg`);
    expect(feedImage(`/uploads/${id}a.gif`, origin)).toBe(`${origin}/api/meta/image/${id}a-w800.webp.jpg`);
  });
  it("이미 JPG 인 긴 사진, 예전 업로드, 외부 주소는 그대로", () => {
    expect(feedImage(`/uploads/${id}s.jpg`, origin)).toBe(`${origin}/uploads/${id}s.jpg`);
    expect(feedImage(`/uploads/${id}.png`, origin)).toBe(`${origin}/uploads/${id}.png`);
    expect(feedImage("https://cdn.example/a.jpg", origin)).toBe("https://cdn.example/a.jpg");
  });
});

describe("상세페이지 빌더 한도", () => {
  const img = (n: number): DetailBlock => ({ t: "img", src: `/uploads/mabc${n}-0123456789abcdefs.webp`, alt: "" });
  const imgs = (n: number) => Array.from({ length: n }, (_, i) => img(i));

  it("편집기: 사진 150장까지 들어가고 151번째는 거절", () => {
    expect(MAX_DETAIL_IMAGES).toBe(150);
    expect(detailRoom(imgs(149), [img(999)], MAX_DETAIL_IMAGES)).toBe("ok");
    expect(detailRoom(imgs(150), [img(999)], MAX_DETAIL_IMAGES)).toBe("images");
    // 사진 줄의 빈 칸은 세지 않고, 채운 칸만 센다
    const row: DetailBlock = { t: "imgs", r: "1/1", items: [{ src: img(1).t === "img" ? "/uploads/x-0123456789abcdefs.webp" : "", alt: "" }, { src: "", alt: "" }] };
    expect(detailRoom(imgs(149), [row], MAX_DETAIL_IMAGES)).toBe("ok");
    expect(detailRoom(imgs(150), [row], MAX_DETAIL_IMAGES)).toBe("images");
    // 사진이 꽉 차도 글·여백은 넣을 수 있다
    expect(detailRoom(imgs(150), [styledText("body", { text: "안내" }), { t: "space", h: 50 }], MAX_DETAIL_IMAGES)).toBe("ok");
  });

  it("편집기: 블록은 400개까지", () => {
    expect(DETAIL_MAX_BLOCKS).toBe(400);
    const lines: DetailBlock[] = Array.from({ length: 400 }, () => ({ t: "line" }));
    expect(detailRoom(lines.slice(1), [{ t: "line" }], MAX_DETAIL_IMAGES)).toBe("ok");
    expect(detailRoom(lines, [{ t: "line" }], MAX_DETAIL_IMAGES)).toBe("blocks");
  });

  it("서버: 블록 속 사진 151장은 저장을 거절한다", () => {
    const issues = (n: number) => {
      const r = productInput.safeParse({ detailLayout: imgs(n) });
      return r.success ? [] : r.error.issues.filter((i) => i.path[0] === "detailLayout").map((i) => i.message);
    };
    expect(issues(150)).toEqual([]);
    expect(issues(151)).toEqual([`상세 이미지는 ${MAX_DETAIL_IMAGES}장까지 넣을 수 있습니다.`]);
  });

  it("견본 사진·빈 블록 판별, 중립 래퍼 클래스", () => {
    expect(isTemplateAsset("/detail-templates/p01-main.webp")).toBe(true);
    expect(isTemplateAsset("/uploads/a-0123456789abcdefs.webp")).toBe(false);
    expect(isEmptyBlock(styledText("body"))).toBe(true);
    expect(isEmptyBlock(styledText("body", { text: "글" }))).toBe(false);
    expect(isEmptyBlock({ t: "imgs", r: "1/1", items: [{ src: "", alt: "" }] })).toBe(true);
    expect(DETAIL_WRAP_CLASS).toBe("detail-doc");
    const css = detailCss([styledText("title", { text: "제목" })]);
    expect(css).toContain(".detail-doc .cdb-txt");
    expect(css).toContain(".detail-doc .cdb-z-34");
  });
});

describe("분류별 상세 안내 이미지", () => {
  const cats = [
    { id: "top", parentId: null },
    { id: "shirts", parentId: "top" },
    { id: "bag", parentId: null },
  ];
  const rows = [
    { position: "top", categoryId: "", images: ["all-top"] },
    { position: "bottom", categoryId: "", images: ["all-bottom"] },
    { position: "top", categoryId: "top", images: ["cat-top"] },
    { position: "bottom", categoryId: "shirts", images: [] },
  ];
  it("분류 줄기는 자기 분류부터 위로, 없는 분류·순환은 멈춘다", () => {
    expect(categoryChain(cats, "shirts")).toEqual(["shirts", "top"]);
    expect(categoryChain(cats, "nope")).toEqual([]);
    expect(categoryChain(cats, null)).toEqual([]);
    expect(categoryChain([{ id: "a", parentId: "b" }, { id: "b", parentId: "a" }], "a")).toEqual(["a", "b"]);
  });
  it("가장 가까운 분류의 이미지가 전체 공통을 대신하고, 비어 있으면 위로 넘어간다", () => {
    expect(resolveDetailCommon(rows, categoryChain(cats, "shirts"))).toEqual({ top: ["cat-top"], bottom: ["all-bottom"] });
    expect(resolveDetailCommon(rows, categoryChain(cats, "bag"))).toEqual({ top: ["all-top"], bottom: ["all-bottom"] });
    expect(resolveDetailCommon(rows, [])).toEqual({ top: ["all-top"], bottom: ["all-bottom"] });
    expect(resolveDetailCommon([], ["top"])).toEqual({ top: [], bottom: [] });
  });
});

describe("그 밖", () => {
  it("임시 업로드 이름에서 만든 시각을 읽는다", () => {
    const t = Date.UTC(2026, 0, 2);
    expect(tmpUploadTime(`${t.toString(36)}-0123456789abcdef`)).toBe(t);
    expect(tmpUploadTime("../x")).toBeNull();
    expect(tmpUploadTime("abc")).toBeNull();
    expect(TMP_UPLOAD_MAX_AGE_MS).toBeGreaterThanOrEqual(10 * 60 * 1000);
  });

  it("기본 워터마크 스티커는 상점 이름으로 만든다", () => {
    const list = builtinStickers({ name: "  예시 상점 ", logoUrl: "", logoFont: "serif", color: "#336699" });
    expect(list.map((s) => s.key)).toEqual(["name-white", "name-black", "logo-white", "logo-color"]);
    expect(list.every((s) => s.text === "예시 상점")).toBe(true);
    expect(list[3].color).toBe("#336699");
    expect(list[3].font).toBe("serif");
    expect(list.every((s) => s.place.w >= 0.16 && s.place.w <= 0.6)).toBe(true);
    expect(builtinStickers({ name: "A".repeat(40), logoUrl: "", logoFont: "sans", color: "bad" })[3].color).toBe("#111111");
    expect(builtinStickers({ name: " ", logoUrl: "", logoFont: "sans", color: "#000000" })).toEqual([]);
  });
});
