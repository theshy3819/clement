// 아이콘·공유 이미지 생성. 설정은 가짜로 넣고(DB 를 쓰지 않는다), 나온 PNG 의 크기와 색을 본다.
// 글자는 기본 글꼴에 있는 영문만 쓴다 (한글은 그릴 때 글꼴을 내려받으므로 시험에서는 쓰지 않는다)
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_THEME } from "@/lib/theme";

const state = vi.hoisted(() => ({ settings: {} as Record<string, unknown>, uploads: new Map<string, Buffer>() }));

vi.mock("./settings", () => ({ getSettings: async () => state.settings }));
vi.mock("./uploads", () => ({
  isUploadedImageUrl: (url: string) => url.startsWith("/uploads/"),
  storagePublicBase: () => null,
  readImage: async (name: string) => (state.uploads.has(name) ? { body: state.uploads.get(name)!, type: "image/png" } : null),
}));

import { brandIcon, initialOf, shareImage, shareTitleSize } from "./brand-assets";

const branding = { logoUrl: "", logoDarkUrl: "", logoText: "", logoFont: "sans", faviconUrl: "", ogImageUrl: "", tagline: "", replyLabel: "" };
const base = () => ({ shopName: "Maple Store", branding: { ...branding }, seo: { description: "" }, theme: { ...DEFAULT_THEME, brand: "#3366cc" } });

const solid = (color: string, width = 40, height = 40) => sharp({ create: { width, height, channels: 3, background: color } }).png().toBuffer();

async function pixel(res: Response, x: number, y: number) {
  const { data, info } = await sharp(Buffer.from(await res.arrayBuffer())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (y * info.width + x) * 4;
  return { width: info.width, height: info.height, rgba: [data[i], data[i + 1], data[i + 2], data[i + 3]] };
}

beforeEach(() => {
  state.settings = base();
  state.uploads.clear();
});

describe("initialOf", () => {
  it("이름의 첫 글자를 고른다 (영문은 대문자, 기호·공백은 건너뛴다)", () => {
    expect(initialOf("maple store")).toBe("M");
    expect(initialOf("  #단풍상점")).toBe("단");
    expect(initialOf("24시 마트")).toBe("2");
    expect(initialOf("")).toBe("");
    expect(initialOf("★☆")).toBe("");
  });
});

describe("shareTitleSize", () => {
  it("이름이 길수록 글자가 작아진다 (한글은 두 칸)", () => {
    expect(shareTitleSize("MAPLE")).toBeGreaterThan(shareTitleSize("MAPLE STORE"));
    expect(shareTitleSize("단풍상점")).toBe(shareTitleSize("MAPLESTO"));
    expect(shareTitleSize("가".repeat(40))).toBe(56);
  });
});

describe("brandIcon", () => {
  it("올린 파비콘이 없으면 대표 색 바탕의 PNG 를 그린다", async () => {
    const res = await brandIcon({ size: 180, rounded: false });
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toContain("max-age=300");
    const p = await pixel(res, 4, 4);
    expect([p.width, p.height]).toEqual([180, 180]);
    expect(p.rgba).toEqual([0x33, 0x66, 0xcc, 255]);
  });

  it("탭 아이콘은 모서리가 둥글다 (모서리 점은 투명)", async () => {
    const p = await pixel(await brandIcon({ size: 64, rounded: true }), 0, 0);
    expect(p.rgba[3]).toBe(0);
  });

  it("올린 파비콘이 있으면 그 이미지를 크기에 맞춰 내보낸다", async () => {
    state.uploads.set("fav.png", await solid("#ff0000"));
    state.settings = { ...base(), branding: { ...branding, faviconUrl: "/uploads/fav.png" } };
    const p = await pixel(await brandIcon({ size: 64, rounded: true }), 32, 32);
    expect([p.width, p.height]).toEqual([64, 64]);
    expect(p.rgba).toEqual([255, 0, 0, 255]);
  });

  it("밖에 올려 둔 파비콘은 서버가 읽지 않고 그 주소로 보낸다", async () => {
    state.settings = { ...base(), branding: { ...branding, faviconUrl: "https://cdn.example.com/fav.png" } };
    const res = await brandIcon({ size: 64, rounded: true });
    expect(res.status).toBe(307);
    expect(res.headers.get("Location")).toBe("https://cdn.example.com/fav.png");
  });

  it("올린 파일이 이미지가 아니면 대표 색 아이콘으로 대신한다", async () => {
    state.uploads.set("bad.png", Buffer.from("not an image"));
    state.settings = { ...base(), branding: { ...branding, faviconUrl: "/uploads/bad.png" } };
    const p = await pixel(await brandIcon({ size: 180, rounded: false }), 4, 4);
    expect(p.rgba).toEqual([0x33, 0x66, 0xcc, 255]);
  });

  it("설정의 색이 색 값이 아니면 기본 대표 색으로 그린다", async () => {
    state.settings = { ...base(), theme: { ...DEFAULT_THEME, brand: "red;}" } };
    const p = await pixel(await brandIcon({ size: 180, rounded: false }), 4, 4);
    expect(p.rgba).toEqual([0x1f, 0x5c, 0x43, 255]);
  });
});

describe("shareImage", () => {
  it("올린 공유 이미지가 없으면 흰 바탕에 대표 색 띠가 있는 1200×630 PNG 를 그린다", async () => {
    const res = await shareImage();
    const top = await pixel(res.clone(), 600, 5);
    expect([top.width, top.height]).toEqual([1200, 630]);
    expect(top.rgba).toEqual([0x33, 0x66, 0xcc, 255]);
    expect((await pixel(res, 1190, 300)).rgba).toEqual([255, 255, 255, 255]);
  });

  it("올린 공유 이미지가 있으면 1200×630 으로 맞춰 내보낸다", async () => {
    state.uploads.set("og.png", await solid("#00aa00", 300, 300));
    state.settings = { ...base(), branding: { ...branding, ogImageUrl: "/uploads/og.png" } };
    const p = await pixel(await shareImage(), 10, 10);
    expect([p.width, p.height]).toEqual([1200, 630]);
    expect(p.rgba).toEqual([0, 0xaa, 0, 255]);
  });

  it("올린 로고가 있으면 이름 대신 로고를 넣는다", async () => {
    state.uploads.set("logo.png", await solid("#000000", 400, 100));
    state.settings = { ...base(), branding: { ...branding, logoUrl: "/uploads/logo.png" } };
    // 로고는 왼쪽 여백(96px) 안쪽, 세로 가운데 근처에 놓인다
    const p = await pixel(await shareImage(), 300, 290);
    expect(p.rgba).toEqual([0, 0, 0, 255]);
  });
});
