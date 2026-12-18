"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import type { Category } from "@/lib/commerce";
import { links } from "@/lib/links";
import { BackIcon, BagIcon, BoltIcon, ClockIcon, PercentIcon, SearchIcon, UserIcon } from "../icons";
import { AccountLinks } from "./AccountLinks";
import { NewAnswerDot } from "@/components/account/AnswerSeen";
import { CartBadge } from "./CartBadge";
import { Logo, type LogoProps } from "./Logo";
import { OrderLookupLink } from "./OrderLookupLink";
import { useMenu } from "./MenuContext";
import { UtilityBar } from "./UtilityBar";

/** 눈에 띄게 하는 분류: 당일발송은 초록, 할인(아울렛·타임특가)은 빨강 글자 + 작은 아이콘. 이름이 바뀌어도 되게 분류 주소로 찾는다 */
const ACCENTS: Record<string, { color: string; Icon: typeof BoltIcon }> = {
  today: { color: "text-brand", Icon: BoltIcon },
  outlet: { color: "text-sale", Icon: PercentIcon },
  timesale: { color: "text-sale", Icon: ClockIcon },
};

function CategoryLabel({ category }: { category: Category }) {
  const accent = ACCENTS[category.id];
  if (!accent) return <>{category.name}</>;
  return (
    <span className={`inline-flex items-center gap-0.5 ${accent.color}`}>
      <accent.Icon width={14} height={14} strokeWidth={2} />
      {category.name}
    </span>
  );
}

/**
 * 한 줄 헤더: 로고 · 가운데 분류 메뉴(소분류는 내려오는 메뉴) · 오른쪽 아이콘.
 * 좁은 화면은 가운데 로고만 두고(메뉴·검색·장바구니는 아래 탭에 있다), 메인이 아닌 화면에서는 왼쪽에 뒤로가기 버튼. 그 아래에 옆으로 미는 분류 줄.
 * 지금 보고 있는 분류(분류 화면, 상품 화면은 그 상품의 분류)는 메뉴에서 굵게 + 밑줄로 표시한다.
 * 늘 흰 배경이고 배너와 겹치지 않는다. 조금이라도 내리면(data-scrolled) 아래에 선이 생긴다 (globals.css 의 .site-header).
 */
export function Header({
  logo,
  shopName,
  categories,
}: {
  logo: LogoProps;
  shopName: string;
  categories: Category[];
}) {
  const { pathname, moved, productCategory } = useMenu();
  const router = useRouter();
  const ref = useRef<HTMLElement>(null);
  const stripRef = useRef<HTMLUListElement>(null);

  // 지금 보고 있는 분류: 분류 화면은 주소의 분류, 상품 화면은 그 상품의 분류. 소분류면 그 위의 대분류를 표시한다
  const current = pathname?.startsWith("/category/")
    ? decodeURIComponent(pathname.split("/")[2] ?? "")
    : pathname?.startsWith("/product/")
      ? productCategory
      : null;
  const activeId = current ? (categories.find((c) => c.id === current || c.children?.some((s) => s.id === current))?.id ?? null) : null;
  const showBack = !!pathname && pathname !== "/";
  // 쇼핑몰 안에서 옮겨 온 화면이면 한 칸 뒤로, 바로 들어온 화면(광고·공유 링크)이면 메인으로
  const goBack = () => (moved ? router.back() : router.push("/"));

  // 좁은 화면의 분류 줄: 표시된 분류가 화면 밖에 있으면 보이게 옆으로 민다
  useEffect(() => {
    const strip = stripRef.current;
    const el = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !el) return;
    strip.scrollTo({ left: el.offsetLeft - (strip.clientWidth - el.offsetWidth) / 2 });
  }, [activeId]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sync = () => el.toggleAttribute("data-scrolled", window.scrollY > 24);
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    return () => window.removeEventListener("scroll", sync);
  }, []);

  return (
    <>
      <UtilityBar />
      <header ref={ref} className="site-header sticky top-0 z-40">
        <div className="shell relative flex h-14 items-center lg:h-[72px]">
          {/* 좁은 화면: 가운데 로고, 메인이 아니면 왼쪽에 뒤로가기 (메뉴·검색·장바구니는 아래 탭에 있다) */}
          {showBack && (
            <button type="button" aria-label="뒤로가기" onClick={goBack} className="-ml-2.5 p-2.5 lg:hidden">
              <BackIcon width={24} height={24} />
            </button>
          )}
          <Link
            href="/"
            aria-label={`${shopName} 홈`}
            // 좁은 화면: 긴 이름이 뒤로가기 버튼과 겹치지 않게 폭을 묶는다 (넘치면 말줄임)
            className="absolute left-1/2 flex h-8 max-w-[calc(100%-112px)] shrink-0 -translate-x-1/2 items-center text-[34px] lg:static lg:max-w-[280px] lg:translate-x-0 lg:text-[40px]"
          >
            <Logo {...logo} />
          </Link>

          <nav
            className="hidden flex-1 justify-center lg:flex"
            aria-label="주요 카테고리"
          >
            <ul className="flex items-center gap-7 text-[14px] font-semibold tracking-[0.04em] xl:gap-10 xl:text-[15px]">
              {categories.map((c) => (
                <li key={c.id} className="group/nav relative">
                  <Link
                    href={`/category/${c.id}`}
                    aria-current={c.id === activeId ? "page" : undefined}
                    className={`nav-link flex h-[72px] items-center whitespace-nowrap ${c.id === activeId ? "font-extrabold" : ""}`}
                  >
                    <CategoryLabel category={c} />
                  </Link>
                  {!!c.children?.length && (
                    <div className="invisible absolute left-1/2 top-full z-10 -translate-x-1/2 pt-0 opacity-0 transition-[opacity,visibility] duration-200 group-focus-within/nav:visible group-focus-within/nav:opacity-100 group-hover/nav:visible group-hover/nav:opacity-100">
                      <ul className="min-w-[168px] border border-line bg-white py-3 text-[13px] font-medium tracking-normal text-ink shadow-[0_18px_40px_-18px_rgba(0,0,0,0.25)]">
                        {c.children.map((s) => (
                          <li key={s.id}>
                            <Link
                              href={`/category/${s.id}`}
                              className="block whitespace-nowrap px-5 py-2 text-sub transition-colors hover:bg-[#f6f6f4] hover:text-ink"
                            >
                              {s.name}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </nav>

          <div className="hidden items-center gap-1 lg:flex">
            <div className="group/acct relative hidden lg:block">
              <Link
                href={links.mypage}
                aria-label="마이페이지"
                className="relative block p-2.5"
              >
                <UserIcon width={24} height={24} />
                <NewAnswerDot className="absolute right-1.5 top-1.5" />
              </Link>
              <div className="invisible absolute right-0 top-full z-10 opacity-0 transition-[opacity,visibility] duration-200 group-focus-within/acct:visible group-focus-within/acct:opacity-100 group-hover/acct:visible group-hover/acct:opacity-100">
                <div className="flex min-w-[200px] flex-col gap-2.5 border border-line bg-white px-5 py-4 text-[13px] text-sub shadow-[0_18px_40px_-18px_rgba(0,0,0,0.25)]">
                  <AccountLinks linkClassName="hover:underline underline-offset-2" />
                  <OrderLookupLink className="hover:text-ink" />
                  <Link href={links.notice} className="hover:text-ink">
                    공지사항
                  </Link>
                </div>
              </div>
            </div>
            <Link
              href={links.cart}
              aria-label="장바구니"
              className="relative p-2.5"
            >
              <BagIcon width={24} height={24} />
              <CartBadge className="absolute right-0.5 top-0.5" />
            </Link>
            <Link href="/search" aria-label="검색" className="p-2.5">
              <SearchIcon width={24} height={24} />
            </Link>
          </div>
        </div>

        {/* 좁은 화면: 로고 아래 분류 줄 (옆으로 밀어서 본다) */}
        {categories.length > 0 && (
          <nav className="border-t border-current/10 lg:hidden" aria-label="주요 카테고리">
            <ul ref={stripRef} className="no-scrollbar shell relative flex h-11 items-center gap-6 overflow-x-auto text-[14px] font-semibold">
              {categories.map((c) => (
                <li key={c.id} className="shrink-0">
                  <Link
                    href={`/category/${c.id}`}
                    aria-current={c.id === activeId ? "page" : undefined}
                    className={`flex h-11 items-center whitespace-nowrap border-b-2 ${c.id === activeId ? "border-current font-extrabold" : "border-transparent"}`}
                  >
                    <CategoryLabel category={c} />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </header>
    </>
  );
}
