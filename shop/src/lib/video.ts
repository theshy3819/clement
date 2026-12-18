// 상품 동영상 주소 → 넣을 수 있는 형태 (유튜브·비메오·인스타그램)

export type VideoEmbed = { kind: "iframe"; src: string; title: string } | { kind: "link"; href: string; label: string };

/** 유튜브(watch·youtu.be·shorts)와 비메오는 iframe, 인스타그램은 바로가기 링크. 그 밖의 주소는 null */
export function videoEmbed(raw: string): VideoEmbed | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^(www\.|m\.)/, "");
  const id11 = (s: string | null | undefined) => (s && /^[\w-]{11}$/.test(s) ? s : null);
  if (host === "youtube.com" || host === "youtu.be") {
    const id =
      host === "youtu.be" ? id11(u.pathname.slice(1)) : id11(u.searchParams.get("v")) ?? id11(u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1]);
    return id ? { kind: "iframe", src: `https://www.youtube-nocookie.com/embed/${id}`, title: "상품 동영상 (YouTube)" } : null;
  }
  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id = u.pathname.match(/(\d{5,})/)?.[1];
    return id ? { kind: "iframe", src: `https://player.vimeo.com/video/${id}`, title: "상품 동영상 (Vimeo)" } : null;
  }
  if (host === "instagram.com" && /^\/(p|reel|tv)\/[\w-]+/.test(u.pathname)) return { kind: "link", href: u.toString(), label: "인스타그램에서 영상 보기" };
  return null;
}
