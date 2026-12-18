import Link from "next/link";
import { companyLines, type CompanyInfo } from "@/lib/company-info";
import { links } from "@/lib/links";
import { Logo, type LogoProps } from "./Logo";
import { OrderLookupLink } from "./OrderLookupLink";

/**
 * 푸터. 사업자 정보(상호·대표·사업자등록번호·통신판매업 신고번호·주소·연락처)는 법으로 표시해야 하는 항목이라 끌 수 없다.
 * 값은 관리자 > 쇼핑몰 설정의 사업자 정보에서 넣고, 비운 항목만 빠진다 (비어 있으면 관리자 대시보드가 알린다).
 * 사업자등록번호 옆에는 공정거래위원회 사업자정보 조회로 가는 '사업자정보 확인' 링크가 붙는다 (lib/company-info.ts).
 * 구매안전서비스 안내는 설정에 문구를 적은 상점만 보인다.
 * tagline: 로고 아래 한 줄 소개 (설정 branding.tagline, 비우면 안 그림).
 * 바탕과 글자색은 디자인 설정(밝게/어둡게)을 따른다: 글자는 흰색 계열로 적어 두고 globals.css 의 .site-footer 가 한꺼번에 바꾼다.
 */
export function Footer({ logo, shopName, tagline, company: c }: { logo: LogoProps; shopName: string; tagline: string; company: CompanyInfo }) {
  const head = "mb-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/50";
  const lines = companyLines(c);
  const escrowText = c.escrowText?.trim() ?? "";
  return (
    <footer className="site-footer mt-24 pb-24 pt-14 text-[12px] leading-6 text-white/60 lg:mt-40 lg:pb-14 lg:pt-20">
      <div className="shell">
        <div className="grid gap-10 border-b border-white/15 pb-12 md:grid-cols-[1.4fr_1fr_1.4fr] lg:gap-14">
          <div className="min-w-0">
            <div className="flex h-10 items-center text-[44px] text-white lg:text-[56px]">
              <Logo {...logo} />
            </div>
            {tagline && <p className="mt-4 max-w-[26em] text-[13px] text-white/60">{tagline}</p>}
          </div>
          <nav aria-label="고객 안내">
            <p className={head}>Help</p>
            <ul className="space-y-1.5 text-[13px] text-white/80">
              <li><OrderLookupLink className="hover:text-white" /></li>
              <li><Link href={links.notice} className="hover:text-white">공지사항</Link></li>
              <li><Link href={links.faq} className="hover:text-white">자주 묻는 질문</Link></li>
              <li><Link href={links.mypage} className="hover:text-white">마이페이지</Link></li>
            </ul>
          </nav>
          <div>
            <p className={head}>CS Center</p>
            {c.tel && (
              <p className="text-[22px] font-extrabold tracking-[0.02em] text-white">
                <a href={`tel:${c.tel.replace(/[^\d+]/g, "")}`} className="hover:underline">
                  {c.tel}
                </a>
              </p>
            )}
            {c.hours && <p className="mt-1 whitespace-pre-line text-[13px]">{c.hours}</p>}
          </div>
        </div>

        <div className="flex flex-col gap-6 pt-8 md:flex-row md:items-start md:justify-between">
          {/* 사업자 정보. 줄마다 채운 항목만 · 로 잇는다 */}
          {(lines.length > 0 || escrowText) && (
            <address aria-label="사업자 정보" className="min-w-0 not-italic text-white/60">
              {lines.map((line, i) => (
                <span key={i} className="block break-words">
                  {line.map((item, j) => (
                    <span key={item.label}>
                      {j > 0 && <span aria-hidden className="mx-1.5 text-white/30">·</span>}
                      <span className="text-white/45">{item.label}</span> {item.value}
                      {item.link && (
                        <a href={item.link.href} target="_blank" rel="noopener noreferrer" className="ml-1.5 whitespace-nowrap text-white/80 underline underline-offset-2 hover:text-white">
                          {item.link.text}
                          <span className="sr-only"> (새 창)</span>
                        </a>
                      )}
                    </span>
                  ))}
                </span>
              ))}
              {/* 구매안전서비스 안내: 상점이 설정에 적은 문구 그대로 (주소가 있으면 새 창 링크) */}
              {escrowText && (
                <span className="mt-1 block break-words">
                  {escrowText}
                  {c.escrowUrl && (
                    <a href={c.escrowUrl} target="_blank" rel="noopener noreferrer" className="ml-1.5 whitespace-nowrap text-white/80 underline underline-offset-2 hover:text-white">
                      가입 사실 확인<span className="sr-only"> (새 창)</span>
                    </a>
                  )}
                </span>
              )}
            </address>
          )}
          <div className="shrink-0 md:ml-auto md:text-right">
            <div className="flex gap-x-5 text-[13px] font-semibold text-white/80 md:justify-end">
              <Link href="/terms" className="hover:text-white">이용약관</Link>
              <Link href="/privacy" className="text-white hover:underline">개인정보처리방침</Link>
            </div>
            <p className="mt-3 text-[11px] text-white/45">© {shopName}. All rights reserved.</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
