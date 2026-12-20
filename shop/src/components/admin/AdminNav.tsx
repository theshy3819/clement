"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ADMIN_MENUS, can, currentNavItem, NAV_GROUPS, NAV_ITEMS, type Permissions } from "@/lib/admin-permissions";
import { api } from "@/lib/client/api";

type Access = { role: "owner" | "staff"; permissions: Permissions };

type AdminUser = { name: string; email: string; role: "owner" | "staff" };

/** 메뉴 옆 건수 배지. 99 를 넘으면 99+ */
function CountBadge({ n, active, label }: { n: number; active?: boolean; label: string }) {
  return (
    <span
      className={`ml-auto inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] leading-none font-bold tabular-nums ${
        active ? "bg-white text-ink" : "bg-brand text-on-brand"
      }`}
    >
      <span aria-hidden>{n > 99 ? "99+" : n}</span>
      <span className="sr-only">
        {label} {n}건
      </span>
    </span>
  );
}

/**
 * 권한 있는 메뉴만 보여 준다 (막는 건 서버가 한다). 넓은 화면은 왼쪽 세로 메뉴, 좁은 화면은 햄버거 메뉴.
 * badges: 메뉴 주소 → 처리 대기 건수 (주문 메뉴 옆에 숫자로 보인다)
 */
export function AdminNav({ access, user, badges = {} }: { access: Access; user: AdminUser; badges?: Record<string, number> }) {
  const pathname = usePathname();
  // 열린 주소를 기억해 두면, 메뉴를 눌러 주소가 바뀔 때 저절로 닫힌다
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === pathname;
  const close = () => setOpenAt(null);
  // 손으로 펼치거나 접은 대메뉴 (안 건드린 대메뉴는 지금 화면이 속한 것만 펼친다)
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const items = NAV_ITEMS.filter((it) => (it.ownerOnly ? access.role === "owner" : !it.menu || can(access, it.menu)));
  // 권한 있는 메뉴가 하나도 없는 대분류는 제목도 숨긴다
  const groups = NAV_GROUPS.map((g) => ({ g, list: items.filter((it) => it.group === g) })).filter((x) => x.list.length);
  const current = currentNavItem(pathname, items);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpenAt(null);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const link = (it: (typeof items)[number], extra = "") => {
    const active = it === current;
    return (
      <Link
        key={it.href}
        href={it.href}
        onClick={close}
        aria-current={active ? "page" : undefined}
        className={`group/nav flex items-center gap-1.5 rounded-lg px-3 py-2 text-[14px] transition-colors ${
          active ? "bg-ink font-bold text-white" : "text-sub hover:bg-[#f0f0f2] hover:text-ink"
        } ${extra}`}
      >
        {/* 긴 이름은 … 으로 줄이고, 올리면 넘친 만큼만 옆으로 흘러 끝까지 보인다 (안 넘치면 그대로) */}
        <span className="@container min-w-0 flex-1 overflow-hidden">
          <span className="block truncate transition-transform duration-[1200ms] ease-linear group-hover/nav:w-max group-hover/nav:translate-x-[min(0px,100cqw-100%)] group-hover/nav:overflow-visible group-focus-visible/nav:w-max group-focus-visible/nav:translate-x-[min(0px,100cqw-100%)] group-focus-visible/nav:overflow-visible motion-reduce:transition-none">
            {it.label}
          </span>
        </span>
        {badges[it.href] ? <CountBadge n={badges[it.href]} active={active} label="처리 대기" /> : null}
      </Link>
    );
  };

  // 대메뉴 하나짜리는 접지 않고 바로 가는 줄로 둔다
  const single = (g: string, list: typeof items) => list.length === 1 && (list[0].label === g || NAV_ITEMS.filter((it) => it.group === g).length === 1);
  const isOpen = (g: string) => picked[g] ?? g === current?.group;

  /** 대메뉴를 누르면 그 아래 메뉴가 펼쳐지고 접힌다. 지금 화면이 속한 대메뉴는 처음부터 펼쳐 둔다 */
  const section = (g: string, list: typeof items, where: "side" | "sheet") => {
    if (single(g, list)) {
      const it = list[0];
      const active = it === current;
      return (
        <Link
          key={g}
          href={it.href}
          onClick={close}
          aria-current={active ? "page" : undefined}
          className={`rounded-lg px-3 py-2.5 text-[15px] transition-colors hover:bg-[#f0f0f2] hover:text-ink ${active ? "font-bold text-ink" : "text-sub"}`}
        >
          {g}
        </Link>
      );
    }
    const opened = isOpen(g);
    // 접혀 있을 때는 묶음 안 메뉴의 건수를 합쳐 제목 옆에 보여 준다
    const groupCount = list.reduce((sum, it) => sum + (badges[it.href] ?? 0), 0);
    const id = `admin-nav-${where}-${NAV_GROUPS.indexOf(g as (typeof NAV_GROUPS)[number])}`;
    return (
      <div key={g} className="flex flex-col">
        <button
          type="button"
          aria-expanded={opened}
          aria-controls={id}
          onClick={() => setPicked((p) => ({ ...p, [g]: !opened }))}
          className={`flex items-center gap-2 rounded-lg px-3 py-2.5 text-left text-[15px] font-bold transition-colors hover:bg-[#f0f0f2] hover:text-ink ${
            opened ? "text-ink" : "text-sub"
          }`}
        >
          <span className="min-w-0 flex-1 truncate">{g}</span>
          {!opened && groupCount > 0 && <CountBadge n={groupCount} label={`${g} 처리 대기`} />}
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
            className={`shrink-0 transition-transform duration-200 motion-reduce:transition-none ${opened ? "rotate-180" : ""}`}
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
        <div
          id={id}
          inert={!opened}
          className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${opened ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
        >
          <div className="min-h-0 overflow-hidden">
            <div className={where === "side" ? "flex flex-col gap-0.5 pt-0.5 pb-2" : "grid grid-cols-2 gap-1 pt-0.5 pb-2 sm:grid-cols-3"}>
              {list.map((it) => link(it, where === "side" ? "" : "py-2.5"))}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <nav className="hidden flex-col gap-0.5 lg:flex">{groups.map(({ g, list }) => section(g, list, "side"))}</nav>

      <div className="flex items-center gap-2 lg:hidden">
        {current && <span className="max-w-[40vw] truncate text-[14px] font-bold text-ink">{current.label}</span>}
        <button
          type="button"
          aria-label={open ? "메뉴 닫기" : "메뉴 열기"}
          aria-expanded={open}
          aria-controls="admin-mobile-menu"
          onClick={() => setOpenAt(open ? null : pathname)}
          className="grid h-10 w-10 place-items-center rounded-lg text-ink hover:bg-[#f0f0f2]"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
          </svg>
        </button>
      </div>

      {open && (
        <div className="lg:hidden">
          <div className="absolute inset-x-0 top-full z-30 h-dvh bg-black/30" onClick={close} aria-hidden />
          <div id="admin-mobile-menu" className="absolute inset-x-0 top-full z-40 max-h-[calc(100dvh-80px)] overflow-y-auto border-b border-line bg-white px-4 pt-3 pb-5 shadow-lg">
            <nav className="flex flex-col gap-0.5">{groups.map(({ g, list }) => section(g, list, "sheet"))}</nav>
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-4">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-bold text-ink">
                  {user.name} <span className="font-normal text-sub">· {user.role === "owner" ? "대표" : "직원"}</span>
                </p>
                <p className="truncate text-[12px] text-sub">{user.email}</p>
              </div>
              <div className="flex shrink-0 items-center gap-4">
                <Link href="/" target="_blank" className="text-[12px] text-sub hover:text-ink">
                  쇼핑몰 보기 ↗
                </Link>
                <LogoutButton />
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** 보기 권한만 있는 메뉴에서 위에 안내를 띄운다 */
export function ReadOnlyNote({ access }: { access: Access }) {
  const pathname = usePathname();
  const item = currentNavItem(pathname);
  if (!item?.menu || can(access, item.menu, "write") || !(ADMIN_MENUS[item.menu].levels as readonly string[]).includes("write")) return null;
  return (
    <p className="mb-4 rounded-lg bg-[#f4f4f6] px-4 py-2.5 text-[13px] text-sub">
      이 메뉴는 <b className="text-ink">보기 권한</b>만 있어 내용을 바꿀 수 없습니다.
    </p>
  );
}

export function LogoutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={async () => {
        await api("/api/admin/auth/logout", { method: "POST" }).catch(() => null);
        router.replace("/admin/login");
        router.refresh();
      }}
      className="text-[12px] text-sub underline-offset-2 hover:text-ink hover:underline"
    >
      로그아웃
    </button>
  );
}
