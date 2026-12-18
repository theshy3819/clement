// 브라우저 탭 아이콘·홈 화면 아이콘·공유 미리보기 이미지를 쇼핑몰 설정으로 만든다 (app/icon.tsx · apple-icon.tsx · opengraph-image.tsx).
// 올린 파비콘·공유 이미지가 있으면 그 이미지를 크기에 맞춰 PNG 로 내보내고, 없으면 대표 색과 쇼핑몰 이름으로 그린다.
// 특정 상점의 그림을 코드에 넣어 두지 않는다.
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { mixHex } from "@/lib/color-contrast";
import { onColor, readableOnWhite, safeTheme } from "@/lib/theme";
import { getSettings } from "./settings";
import { isUploadedImageUrl, readImage, storagePublicBase } from "./uploads";

/** 설정을 바꾸면 곧 반영되도록 짧게만 캐시한다 (주소는 그대로이므로 오래 캐시하면 예전 그림이 남는다) */
const CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=3600";
const PNG_HEADERS = { "Content-Type": "image/png", "Cache-Control": CACHE_CONTROL };

/** 원본 이미지 크기 한도 (아이콘·공유 이미지로 쓰기에 충분한 크기) */
const MAX_SOURCE_BYTES = 8 * 1024 * 1024;

/**
 * 우리가 올린 이미지(로컬 /uploads 또는 우리 Storage 버킷)의 내용을 읽는다. 그 밖의 주소는 읽지 않는다
 * (설정에 적힌 임의의 주소로 서버가 요청을 보내지 않게).
 */
async function readUploaded(url: string): Promise<Buffer | null> {
  if (!isUploadedImageUrl(url)) return null;
  try {
    if (url.startsWith("/uploads/")) return (await readImage(url.slice("/uploads/".length)))?.body ?? null;
    const base = storagePublicBase();
    if (!base || !url.startsWith(base)) return null;
    const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const body = Buffer.from(await res.arrayBuffer());
    return body.length <= MAX_SOURCE_BYTES ? body : null;
  } catch {
    return null;
  }
}

/** 밖에 올려 둔 이미지(https)면 그 주소. 서버가 대신 읽지 않고 브라우저를 그쪽으로 보낸다 */
const externalUrl = (url: string) => (/^https:\/\/[^\s"'<>]+$/.test(url) && !isUploadedImageUrl(url) ? url : null);

const redirectTo = (url: string) => new Response(null, { status: 307, headers: { Location: url, "Cache-Control": CACHE_CONTROL } });

/** 로고·아이콘에 쓸 머리글자: 이름의 첫 글자 (영문은 대문자). 이름이 없으면 빈 문자열 */
export function initialOf(name: string): string {
  const first = [...name.trim()].find((ch) => /[\p{L}\p{N}]/u.test(ch));
  return first ? first.toLocaleUpperCase("en-US") : "";
}

/** 공유 이미지에 넣을 이름의 글자 크기(px): 길수록 작게. 한글·한자는 두 칸으로 센다 */
export function shareTitleSize(name: string): number {
  const cells = [...name].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e7f ? 2 : 1), 0);
  if (cells <= 8) return 148;
  if (cells <= 14) return 116;
  if (cells <= 22) return 88;
  if (cells <= 34) return 66;
  return 56;
}

type IconOptions = {
  /** 한 변의 길이(px) */
  size: number;
  /** 모서리를 둥글릴지. 홈 화면 아이콘은 기기가 알아서 둥글리므로 꽉 채운다 */
  rounded: boolean;
};

/**
 * 아이콘 (PNG). 올린 파비콘이 있으면 그 이미지를 정사각형에 맞추고, 없으면 대표 색 바탕에 쇼핑몰 이름의 머리글자를 그린다.
 * 그리다 실패하면(이미지가 깨졌거나 글꼴을 못 받았을 때) 대표 색만 칠한 아이콘을 준다.
 */
export async function brandIcon({ size, rounded }: IconOptions): Promise<Response> {
  const { shopName, branding, theme } = await getSettings();
  const t = safeTheme(theme);
  const favicon = branding.faviconUrl.trim();

  if (favicon) {
    const src = await readUploaded(favicon);
    if (src) {
      try {
        const png = await sharp(src, { limitInputPixels: 40_000_000 })
          .resize(size, size, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .png()
          .toBuffer();
        return new Response(new Uint8Array(png), { headers: PNG_HEADERS });
      } catch {
        // 읽을 수 없는 이미지면 아래에서 그린다
      }
    } else {
      const ext = externalUrl(favicon);
      if (ext) return redirectTo(ext);
    }
  }

  const letter = initialOf(branding.logoText || shopName);
  const fg = onColor(t.brand, t.ink);
  const radius = rounded ? Math.round(size * 0.22) : 0;
  try {
    const image = new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: t.brand,
            color: fg,
            borderRadius: radius,
            fontSize: Math.round(size * 0.58),
            fontWeight: 700,
            lineHeight: 1,
          }}
        >
          {letter}
        </div>
      ),
      { width: size, height: size, headers: { "Cache-Control": CACHE_CONTROL } },
    );
    // 그리는 중의 오류가 응답을 보낸 뒤에 나지 않도록 여기서 끝까지 만든다
    return new Response(await image.arrayBuffer(), { headers: PNG_HEADERS });
  } catch {
    const png = await sharp({ create: { width: size, height: size, channels: 4, background: t.brand } })
      .png()
      .toBuffer();
    return new Response(new Uint8Array(png), { headers: PNG_HEADERS });
  }
}

export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

/** 올린 로고를 공유 이미지 안에 넣을 수 있는 모양(PNG data URL)으로 바꾼다. 못 읽으면 null */
async function logoDataUrl(url: string): Promise<{ src: string; width: number; height: number } | null> {
  const src = url.trim() ? await readUploaded(url.trim()) : null;
  if (!src) return null;
  try {
    const { data, info } = await sharp(src, { limitInputPixels: 40_000_000 })
      .resize(720, 220, { fit: "inside", withoutEnlargement: false })
      .png()
      .toBuffer({ resolveWithObject: true });
    return { src: `data:image/png;base64,${data.toString("base64")}`, width: info.width, height: info.height };
  } catch {
    return null;
  }
}

/**
 * 공유 미리보기 이미지 (1200×630 PNG).
 * 올린 공유 이미지가 있으면 그 이미지를 크기에 맞춰 자르고, 없으면 흰 바탕에 로고(또는 쇼핑몰 이름)와 한 줄 소개를 그린다.
 */
export async function shareImage(): Promise<Response> {
  const { shopName, branding, seo, theme } = await getSettings();
  const t = safeTheme(theme);
  const { width, height } = SHARE_IMAGE_SIZE;
  const og = branding.ogImageUrl.trim();

  if (og) {
    const src = await readUploaded(og);
    if (src) {
      try {
        const png = await sharp(src, { limitInputPixels: 40_000_000 }).resize(width, height, { fit: "cover" }).flatten({ background: "#ffffff" }).png().toBuffer();
        return new Response(new Uint8Array(png), { headers: PNG_HEADERS });
      } catch {
        // 읽을 수 없는 이미지면 아래에서 그린다
      }
    } else {
      const ext = externalUrl(og);
      if (ext) return redirectTo(ext);
    }
  }

  const name = (branding.logoText || shopName).trim();
  const tagline = (branding.tagline || seo.description).trim().slice(0, 80);
  const logo = await logoDataUrl(branding.logoUrl);
  const accent = readableOnWhite(t.brand);
  const serif = branding.logoFont === "serif";
  try {
    const image = new ImageResponse(
      (
        <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: "#ffffff", color: t.ink }}>
          <div style={{ display: "flex", height: 18, background: t.brand }} />
          <div style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "center", padding: "0 96px" }}>
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element -- 이미지 생성기 안에서는 img 만 쓸 수 있다
              <img src={logo.src} width={logo.width} height={logo.height} alt="" />
            ) : (
              <div
                style={{
                  display: "flex",
                  fontSize: shareTitleSize(name),
                  fontWeight: 700,
                  lineHeight: 1.1,
                  letterSpacing: serif ? "0.01em" : "0.04em",
                  color: accent,
                  wordBreak: "keep-all",
                }}
              >
                {name}
              </div>
            )}
            {tagline ? (
              <div style={{ display: "flex", marginTop: 36, fontSize: 38, lineHeight: 1.4, color: t.sub, wordBreak: "keep-all" }}>{tagline}</div>
            ) : null}
          </div>
          <div style={{ display: "flex", alignItems: "center", padding: "0 96px 64px", fontSize: 28, color: mixHex(t.sub, "#ffffff", 0.2) }}>
            <div style={{ display: "flex", width: 44, height: 4, background: t.brand, marginRight: 20 }} />
            {logo ? shopName : "ONLINE STORE"}
          </div>
        </div>
      ),
      { width, height, headers: { "Cache-Control": CACHE_CONTROL } },
    );
    return new Response(await image.arrayBuffer(), { headers: PNG_HEADERS });
  } catch {
    // 글꼴을 못 받는 등으로 그리지 못하면 대표 색 띠만 있는 흰 그림을 준다 (깨진 이미지를 내보내지 않는다)
    const png = await sharp({ create: { width, height, channels: 3, background: "#ffffff" } })
      .composite([{ input: { create: { width, height: 18, channels: 3, background: t.brand } }, top: 0, left: 0 }])
      .png()
      .toBuffer();
    return new Response(new Uint8Array(png), { headers: PNG_HEADERS });
  }
}
