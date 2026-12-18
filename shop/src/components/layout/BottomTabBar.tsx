"use client";

import Link from "next/link";
import { links } from "@/lib/links";
import { BagIcon, HomeIcon, MenuIcon, SearchIcon, UserIcon } from "../icons";
import { NewAnswerDot } from "@/components/account/AnswerSeen";
import { CartBadge } from "./CartBadge";
import { useMenu } from "./MenuContext";

export function BottomTabBar() {
  const { setOpen } = useMenu();
  const item = "flex flex-col items-center justify-center gap-0.5 text-[10px] text-sub";

  return (
    <nav
      aria-label="하단 메뉴"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <div className="mx-auto grid h-14 max-w-[600px] grid-cols-5">
        <button type="button" onClick={() => setOpen(true)} className={item}>
          <MenuIcon width={22} height={22} className="text-ink" />
          카테고리
        </button>
        <Link href="/search" className={item}>
          <SearchIcon width={22} height={22} className="text-ink" />
          검색
        </Link>
        <Link href="/" className={item}>
          <HomeIcon width={22} height={22} className="text-ink" />
          홈
        </Link>
        <Link href={links.cart} className={`${item} relative`}>
          <BagIcon width={22} height={22} className="text-ink" />
          <CartBadge className="absolute left-1/2 top-1.5 ml-1" />
          장바구니
        </Link>
        <Link href={links.mypage} className={`${item} relative`}>
          <UserIcon width={22} height={22} className="text-ink" />
          <NewAnswerDot className="absolute left-1/2 top-2 ml-2" />
          마이
        </Link>
      </div>
    </nav>
  );
}
