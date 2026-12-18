"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, fetchMe, notifyAuthChanged, onAuthChanged, type Me } from "@/lib/client/api";
import { links } from "@/lib/links";
import { ChevronIcon } from "../icons";

export const COMMUNITY_LINKS = [
  { href: links.notice, label: "공지사항" },
  { href: links.faq, label: "자주 묻는 질문" },
  { href: links.review, label: "REVIEW" },
  { href: links.inquiries, label: "1:1 문의" },
];

/** PC 헤더 위의 얇은 줄: 로그인/회원가입(또는 로그아웃/마이페이지) · 주문조회 · 커뮤니티(내려오는 메뉴) */
export function UtilityBar() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const router = useRouter();

  useEffect(() => {
    let alive = true;
    const load = () => fetchMe().then((m) => alive && setMe(m));
    load();
    const off = onAuthChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, []);

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => null);
    notifyAuthChanged();
    if (window.location.pathname.startsWith("/mypage")) router.replace("/");
    router.refresh();
  }

  const item = "transition-colors hover:text-ink";

  return (
    <div className="relative z-50 hidden border-b border-line bg-white lg:block">
      <div className="shell flex h-9 items-center justify-end gap-6 text-[12px] text-sub">
        {/* 로그인 여부를 알기 전에는 자리만 잡는다 */}
        {me === undefined ? (
          <span className="w-[108px]" aria-hidden />
        ) : me ? (
          <>
            <button type="button" onClick={logout} className={item}>
              로그아웃
            </button>
            <Link href={links.mypage} className={item}>
              마이페이지
            </Link>
          </>
        ) : (
          <>
            <Link href={links.login} className={item}>
              로그인
            </Link>
            <Link href={links.join} className={item}>
              회원가입
            </Link>
          </>
        )}
        <Link href={me ? links.myOrders : links.orderLookup} className={item}>
          주문조회
        </Link>
        <Link href={links.recent} className={item}>
          최근본상품
        </Link>
        <div className="group/comm relative flex h-9 items-center">
          <Link href={links.notice} aria-haspopup="true" className={`flex items-center gap-1 ${item}`}>
            커뮤니티
            <ChevronIcon width={12} height={12} className="transition-transform group-focus-within/comm:rotate-90 group-hover/comm:rotate-90" />
          </Link>
          <div className="invisible absolute right-0 top-full opacity-0 transition-[opacity,visibility] duration-200 group-focus-within/comm:visible group-focus-within/comm:opacity-100 group-hover/comm:visible group-hover/comm:opacity-100">
            <ul className="min-w-[140px] border border-line bg-white py-2.5 text-[13px] shadow-[0_18px_40px_-18px_rgba(0,0,0,0.25)]">
              {COMMUNITY_LINKS.map((it) => (
                <li key={it.href}>
                  <Link href={it.href} className="block whitespace-nowrap px-5 py-2 text-sub transition-colors hover:bg-[#f6f6f4] hover:text-ink">
                    {it.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
