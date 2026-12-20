"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, fetchMe, notifyAuthChanged, onAuthChanged, type Me } from "@/lib/client/api";
import type { Category } from "@/lib/commerce";
import { links } from "@/lib/links";
import { BagIcon, ChevronIcon, ClockIcon, CloseIcon, OrderIcon } from "../icons";
import { CartBadge } from "./CartBadge";
import { useMenu } from "./MenuContext";
import { COMMUNITY_LINKS } from "./UtilityBar";

const TABS = [
  { key: "category", label: "카테고리" },
  { key: "community", label: "커뮤니티" },
] as const;
type Tab = (typeof TABS)[number]["key"];

/** 모바일 전체 메뉴: 위에 로그인·바로가기, 아래에 카테고리 / 커뮤니티 탭 */
export function SideMenu({ categories, signupBonus = 0 }: { categories: Category[]; signupBonus?: number }) {
  const { open, setOpen } = useMenu();
  const [tab, setTab] = useState<Tab>("category");
  const [expanded, setExpanded] = useState<string | null>(null);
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

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, setOpen]);

  const close = () => setOpen(false);

  async function logout() {
    await api("/api/auth/logout", { method: "POST" }).catch(() => null);
    notifyAuthChanged();
    close();
    if (window.location.pathname.startsWith("/mypage")) router.replace("/");
    router.refresh();
  }

  const quick = "flex flex-col items-center justify-center gap-1.5 py-4 text-[13px] text-ink";

  return (
    <div className={`fixed inset-0 z-50 ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <div
        onClick={close}
        className={`absolute inset-0 bg-black/40 transition-opacity duration-300 ${open ? "opacity-100" : "opacity-0"}`}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="전체 메뉴"
        inert={!open}
        className={`absolute left-0 top-0 flex h-full w-[88%] max-w-[400px] flex-col bg-white shadow-xl transition-transform duration-300 ease-[cubic-bezier(.32,.72,0,1)] ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="px-5 pb-5 pt-5">
          <div className="flex min-h-8 items-center justify-between gap-3">
            <p className="min-w-0 truncate text-[16px] font-bold tracking-tight text-ink">
              {me === undefined ? " " : me ? <>{me.name}님, 반갑습니다</> : "로그인하고 회원 혜택을 받아보세요"}
            </p>
            <button type="button" onClick={close} aria-label="메뉴 닫기" className="-mr-1.5 shrink-0 p-1.5 text-ink">
              <CloseIcon />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            {me ? (
              <>
                <Link href={links.mypage} onClick={close} className="flex h-12 items-center justify-center rounded-lg bg-ink text-[14px] font-bold text-white">
                  마이페이지
                </Link>
                <button type="button" onClick={logout} className="h-12 rounded-lg border border-ink text-[14px] font-bold text-ink">
                  로그아웃
                </button>
              </>
            ) : (
              <>
                <Link href={links.login} onClick={close} className="flex h-12 items-center justify-center rounded-lg bg-ink text-[14px] font-bold text-white">
                  로그인
                </Link>
                <Link href={links.join} onClick={close} className="flex h-12 items-center justify-center rounded-lg border border-ink text-[14px] font-bold text-ink">
                  회원가입
                </Link>
              </>
            )}
          </div>
          {me === null && signupBonus > 0 && (
            <p className="mt-3 text-center text-[13px] text-brand">
              회원가입 시 적립금 <b>{signupBonus.toLocaleString("ko-KR")}원</b> 즉시 지급
            </p>
          )}

          <div className="mt-4 grid grid-cols-3 divide-x divide-line rounded-xl border border-line">
            <Link href={me ? links.myOrders : links.orderLookup} onClick={close} className={quick}>
              <OrderIcon width={26} height={26} />
              주문조회
            </Link>
            <Link href={links.recent} onClick={close} className={quick}>
              <ClockIcon width={26} height={26} />
              최근본상품
            </Link>
            <Link href={links.cart} onClick={close} className={`${quick} relative`}>
              <BagIcon width={26} height={26} />
              <CartBadge className="absolute left-1/2 top-2.5 ml-1.5" />
              장바구니
            </Link>
          </div>
        </div>

        <div className="h-2 shrink-0 bg-[#f5f5f5]" aria-hidden />

        <div role="tablist" aria-label="메뉴 종류" className="grid shrink-0 grid-cols-2 border-b border-line">
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              id={`side-tab-${t.key}`}
              aria-selected={tab === t.key}
              aria-controls={`side-panel-${t.key}`}
              onClick={() => setTab(t.key)}
              className={`-mb-px h-[52px] border-b-2 text-[15px] transition-colors ${
                tab === t.key ? "border-ink font-bold text-ink" : "border-transparent font-medium text-[#a3a3a3]"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <nav
          id="side-panel-category"
          role="tabpanel"
          aria-labelledby="side-tab-category"
          hidden={tab !== "category"}
          className="flex-1 overflow-y-auto overscroll-contain px-5 pb-6"
        >
          <ul>
            {categories.map((c) => {
              const isOpen = expanded === c.id;
              return (
                <li key={c.id}>
                  {c.children ? (
                    <>
                      <button
                        type="button"
                        onClick={() => setExpanded(isOpen ? null : c.id)}
                        aria-expanded={isOpen}
                        className="flex w-full items-center justify-between py-3.5 text-[15px] font-bold text-ink"
                      >
                        {c.name}
                        <ChevronIcon width={18} height={18} className={`text-sub transition-transform ${isOpen ? "rotate-90" : ""}`} />
                      </button>
                      <ul className={`grid grid-cols-2 gap-y-3 pb-4 pt-1 text-[14px] text-sub ${isOpen ? "" : "hidden"}`}>
                        <li>
                          <Link href={`/category/${c.id}`} onClick={close}>전체보기</Link>
                        </li>
                        {c.children.map((s) => (
                          <li key={s.id}>
                            <Link href={`/category/${s.id}`} onClick={close}>{s.name}</Link>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <Link
                      href={`/category/${c.id}`}
                      onClick={close}
                      className={`block py-3.5 text-[15px] font-bold ${c.accent ? "text-brand" : "text-ink"}`}
                    >
                      {c.name}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        <nav
          id="side-panel-community"
          role="tabpanel"
          aria-labelledby="side-tab-community"
          hidden={tab !== "community"}
          className="flex-1 overflow-y-auto overscroll-contain px-5 pb-6"
        >
          <ul>
            {COMMUNITY_LINKS.map((it) => (
              <li key={it.href}>
                <Link href={it.href} onClick={close} className="block py-3.5 text-[15px] font-bold text-ink">
                  {it.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
    </div>
  );
}
