// Cafe24 상세설명·후기 본문(HTML)에서 사진 주소와 글만 뽑아낸다.
// 새 쇼핑몰 는 상세설명을 '글(줄바꿈만) + 상세 이미지 목록'으로 보여 주므로 HTML 을 그대로 넣지 않는다.

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** <img> 주소를 나온 순서대로 (중복 제거). Cafe24 지연 로딩(ec-data-src)이 있으면 그것을 쓴다 */
export function extractImages(html: string | null | undefined): string[] {
  if (!html) return [];
  const out: string[] = [];
  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    const attr = (name: string) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
    const m = attr("ec-data-src") ?? attr("data-src") ?? attr("src");
    const src = decodeEntities((m?.[1] ?? m?.[2] ?? m?.[3] ?? "").trim());
    if (src && !src.startsWith("data:") && !out.includes(src)) out.push(src);
  }
  return out;
}

/** 태그를 지우고 줄바꿈만 남긴 글 */
export function htmlToText(html: string | null | undefined): string {
  if (!html) return "";
  const text = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|table|ul|ol)>/gi, "\n")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .replace(/\r/g, "")
    .replace(/[ \t ]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** 상대 주소·//주소를 쇼핑몰 주소 기준의 https 주소로. http(s) 가 아니면 null */
export function absoluteUrl(src: string, base: string): string | null {
  try {
    const u = new URL(src.startsWith("//") ? `https:${src}` : src, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}
