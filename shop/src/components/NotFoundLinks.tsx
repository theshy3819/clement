"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const btn = "inline-flex h-11 items-center rounded-md px-5 text-[14px] font-semibold";

/** 없는 주소 화면의 돌아가기 버튼. 관리자 주소였으면 관리자 홈을 먼저 보여 준다 */
export function NotFoundLinks() {
  const inAdmin = usePathname()?.startsWith("/admin");
  return (
    <div className="mt-4 flex flex-wrap justify-center gap-2">
      {inAdmin && (
        <Link href="/admin" className={`${btn} bg-neutral-900 text-white`}>
          관리자 홈으로
        </Link>
      )}
      <Link href="/" className={`${btn} ${inAdmin ? "border border-neutral-300 text-neutral-800" : "bg-neutral-900 text-white"}`}>
        쇼핑몰 홈으로
      </Link>
    </div>
  );
}
