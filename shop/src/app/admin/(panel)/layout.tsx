import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { AdminBrand } from "@/components/admin/AdminBrand";
import { AdminNav, LogoutButton, ReadOnlyNote } from "@/components/admin/AdminNav";
import { can } from "@/lib/admin-permissions";
import { requireAdmin } from "@/lib/server/admin/auth";
import { navBadges, navOrderCounts } from "@/lib/server/admin/nav-counts";

// 각 페이지도 스스로 requireAdmin() 을 호출한다. (레이아웃과 페이지는 따로 렌더링되므로 레이아웃만 믿지 않는다)
export default function AdminPanelLayout({ children }: { children: ReactNode }) {
  return (
    <div className="lg:flex">
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-ink focus:px-3 focus:py-2 focus:text-[13px] focus:font-bold focus:text-white">
        본문으로 건너뛰기
      </a>
      <aside className="sticky top-0 z-20 border-b border-line bg-white lg:flex lg:h-dvh lg:w-[220px] lg:shrink-0 lg:flex-col lg:border-r lg:border-b-0">
        {/* 메뉴가 길어도 아래 계정 상자와 겹치지 않게 메뉴만 스크롤 */}
        <div className="flex items-center justify-between gap-4 px-4 py-3 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:items-stretch lg:justify-start lg:overflow-y-auto lg:px-5 lg:py-6">
          <Link href="/admin" className="flex min-w-0 items-center gap-2">
            <AdminBrand />
            <span className="shrink-0 text-[11px] font-bold tracking-widest text-sub">ADMIN</span>
          </Link>
          {/* 좁은 화면: 오른쪽 햄버거 버튼(펼치면 헤더 아래로 메뉴), 넓은 화면: 세로 메뉴 */}
          <div className="min-w-0 lg:mt-8">
            {/* 현재 주소로 메뉴 강조 → 요청 시점 값이라 Suspense 안에서 */}
            <Suspense fallback={<div className="h-10" />}>
              <Nav />
            </Suspense>
          </div>
        </div>
        <div className="hidden border-t border-line px-5 py-4 lg:block">
          <Suspense fallback={null}>
            <AdminUserBox />
          </Suspense>
          <Link href="/" target="_blank" className="mt-3 block text-[12px] text-sub hover:text-ink">
            쇼핑몰 보기 ↗
          </Link>
        </div>
      </aside>
      <main id="admin-main" className="min-w-0 flex-1 px-4 py-6 lg:px-10 lg:py-10">
        <div className="mx-auto max-w-[1400px]">
          <Suspense fallback={null}>
            <Note />
          </Suspense>
          {children}
        </div>
      </main>
    </div>
  );
}

async function Nav() {
  const { role, permissions, name, email } = await requireAdmin();
  // 주문 메뉴를 볼 수 있는 관리자에게만 처리 대기 건수를 보여 준다. 세지 못해도 메뉴는 나온다
  const badges = can({ role, permissions }, "orders")
    ? await navOrderCounts()
        .then(navBadges)
        .catch(() => ({}))
    : {};
  return <AdminNav access={{ role, permissions }} user={{ name, email, role }} badges={badges} />;
}

async function Note() {
  const { role, permissions } = await requireAdmin();
  return <ReadOnlyNote access={{ role, permissions }} />;
}

async function AdminUserBox() {
  const admin = await requireAdmin();
  return (
    <div>
      <p className="truncate text-[13px] font-bold text-ink">
        {admin.name} <span className="font-normal text-sub">· {admin.role === "owner" ? "대표" : "직원"}</span>
      </p>
      <p className="mb-1 truncate text-[12px] text-sub">{admin.email}</p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link href="/admin/account" className="text-[12px] text-sub hover:text-ink">
          내 계정
        </Link>
        <LogoutButton />
      </div>
    </div>
  );
}
