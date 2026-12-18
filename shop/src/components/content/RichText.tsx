import Link from "next/link";
import type { ReactNode } from "react";
import { imageSources, isOptimizedImage } from "@/lib/image";

// 링크: [글자](주소) 또는 주소만 적은 것. 주소는 https:// 이거나 이 쇼핑몰 안 주소(/…)만 링크가 된다 (javascript: 같은 주소는 글자 그대로 남는다).
const LINK_RE = /\[([^\]\n]{1,200})\]\((https:\/\/[^\s)]+|\/(?!\/)[^\s)]*)\)|(https:\/\/[^\s<>"']+)/g;
const linkCls = "font-medium text-brand underline underline-offset-2 break-all hover:opacity-80";

export type LinkPart = string | { label: string; href: string };

/** 한 줄을 글자와 링크로 나눈다 (화면 없이 검증할 수 있게 떼어 둔 순수 함수) */
export function splitLinks(text: string): LinkPart[] {
  const out: LinkPart[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const at = m.index ?? 0;
    let label = m[1];
    let href = m[2];
    if (!href) {
      // 주소만 적은 경우: 문장 끝 부호는 주소에서 뺀다
      href = m[3].replace(/[.,;:!?)\]]+$/, "");
      label = href;
    }
    if (at > last) out.push(text.slice(last, at));
    out.push({ label, href });
    last = at + (m[1] ? m[0].length : href.length);
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** 한 줄 안의 링크를 <a> 로 바꾼다. HTML 을 해석하지 않으므로 다른 태그는 글자 그대로 보인다 */
function withLinks(text: string): ReactNode[] {
  return splitLinks(text).map((part, i) =>
    typeof part === "string" ? (
      part
    ) : part.href.startsWith("/") ? (
      <Link key={i} href={part.href} className={linkCls}>
        {part.label}
      </Link>
    ) : (
      <a key={i} href={part.href} target="_blank" rel="noopener noreferrer" className={linkCls}>
        {part.label}
      </a>
    ),
  );
}

/** 사진 한 줄: ![설명](주소). 주소는 관리자 화면에서 올린 사진만 (공지사항 글쓰기의 '사진 넣기'가 넣어 준다) */
export const IMAGE_LINE = /^!\[([^\]]*)\]\(([^()\s]+)\)$/;
const safeImage = (url: string) => (url.startsWith("/uploads/") || url.startsWith("https://")) && isOptimizedImage(url);

/**
 * 약관·안내문용 아주 작은 서식. HTML 을 해석하지 않으므로 관리자가 쓴 글이 스크립트가 될 일이 없다.
 *   # 큰 제목   ## 소제목   - 목록   빈 줄 = 문단 나눔   ![설명](올린 사진 주소) = 사진
 * links 를 켜면(공지사항) [글자](주소) 와 https:// 주소가 링크가 된다.
 */
export function RichText({ text, compact = false, links = false }: { text: string; compact?: boolean; links?: boolean }) {
  const inline = (s: string): ReactNode => (links ? withLinks(s) : s);
  const blocks: ReactNode[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const flushPara = () => {
    if (para.length) blocks.push(<p key={blocks.length} className="whitespace-pre-line">{inline(para.join("\n"))}</p>);
    para = [];
  };
  const flushList = () => {
    if (list.length)
      blocks.push(
        <ul key={blocks.length} className="list-disc space-y-1 pl-5">
          {list.map((li, i) => (
            <li key={i}>{inline(li)}</li>
          ))}
        </ul>,
      );
    list = [];
  };
  for (const raw of text.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const img = IMAGE_LINE.exec(line.trim());
    if (img && safeImage(img[2])) {
      flushPara();
      flushList();
      // 모바일: 화면 폭에 꽉 차게 (알맞은 크기 사진을 골라 받는다). PC: 사진 원래 크기 그대로 (본문 폭보다 크면 본문 폭까지만). 비율은 항상 유지
      const mobile = imageSources(img[2], "100vw", { animate: true });
      blocks.push(
        <picture key={blocks.length} className="block">
          {mobile.srcSet && <source media="(max-width: 767px)" srcSet={mobile.srcSet} sizes={mobile.sizes} />}
          <img src={img[2]} alt={img[1]} loading="lazy" className="h-auto w-full rounded-lg md:w-auto md:max-w-full" />
        </picture>,
      );
      continue;
    }
    if (!line.trim()) {
      flushPara();
      flushList();
    } else if (line.startsWith("## ")) {
      flushPara();
      flushList();
      blocks.push(
        <h3 key={blocks.length} className="pt-2 text-[15px] font-bold text-ink">
          {line.slice(3)}
        </h3>,
      );
    } else if (line.startsWith("# ")) {
      flushPara();
      flushList();
      blocks.push(
        <h2 key={blocks.length} className="pt-4 text-[17px] font-bold text-ink">
          {line.slice(2)}
        </h2>,
      );
    } else if (/^[-*] /.test(line)) {
      flushPara();
      list.push(line.slice(2));
    } else {
      flushList();
      para.push(line);
    }
  }
  flushPara();
  flushList();
  return <div className={`${compact ? "space-y-2" : "space-y-3"} text-[14px] leading-7 text-sub`}>{blocks}</div>;
}
