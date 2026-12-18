import type { Metadata } from "next";
import { Suspense } from "react";
import { adminBtn, adminInput, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";

export const metadata: Metadata = { title: "회원엑셀파일" };

export default function MemberExportPage() {
  return (
    <>
      <PageHeader title="회원엑셀파일" desc="조건에 맞는 회원을 엑셀에서 열 수 있는 CSV 파일로 내려받습니다. 개인정보가 담긴 파일이라 대표 관리자만 받을 수 있고, 받은 기록이 남습니다." />
      <Suspense fallback={<TableSkeleton rows={3} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  await requireAdmin("owner");
  return (
    // 파일을 내려받는 주소라 일반 form 으로 보낸다 (화면 이동 없음)
    <form action="/api/admin/members/export" method="get" className="space-y-4 rounded-xl border border-line bg-white p-5">
      <p className="text-[14px] font-bold text-ink">회원 검색 조건</p>
      <div className="flex flex-wrap items-center gap-2">
        <input name="q" aria-label="검색어" placeholder="이름·이메일·휴대폰·회원번호 (비우면 전체)" className={`${adminInput} max-w-[320px]`} />
        <select name="status" aria-label="회원 상태" className={`${adminInput} max-w-[130px]`}>
          <option value="">이용 중</option>
          <option value="withdrawn">탈퇴</option>
          <option value="all">전체</option>
        </select>
        <label className="flex items-center gap-1.5 px-1 text-[13px] text-ink">
          <input type="checkbox" name="marketing" value="1" /> 마케팅 수신 동의만 (이메일·문자 중 하나라도)
        </label>
      </div>
      <button className={adminBtn.primary}>엑셀파일 다운로드</button>
      <p className="text-[12px] text-sub">회원 정보 수정은 [회원관리]에서 할 수 있습니다.</p>
    </form>
  );
}