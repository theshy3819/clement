import type { Metadata } from "next";
import { NotFoundLinks } from "@/components/NotFoundLinks";

export const metadata: Metadata = { title: "페이지를 찾을 수 없습니다", robots: { index: false } };

/** 어느 화면에도 없는 주소 (쇼핑몰·관리자 공통). 쇼핑몰 안에서 부른 notFound() 는 (shop)/not-found.tsx 가 받는다 */
export default function RootNotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 px-6 text-center">
      <p className="text-[13px] font-semibold tracking-[0.2em] text-neutral-400">404</p>
      <h1 className="text-[20px] font-bold text-neutral-900">페이지를 찾을 수 없습니다</h1>
      <p className="text-[14px] leading-6 text-neutral-500">주소가 바뀌었거나 없어진 화면입니다. 주소를 다시 확인해 주세요.</p>
      <NotFoundLinks />
    </main>
  );
}
