import Link from "next/link";
import { missingCompanyFields } from "@/lib/company-info";
import { getSettings } from "@/lib/server/settings";

/**
 * 대시보드 경고: 쇼핑몰 하단(푸터)에 표시해야 하는 사업자 정보 중 비어 있는 항목을 알린다. 다 채웠으면 아무것도 그리지 않는다.
 * canEdit: 설정을 고칠 수 있는 관리자(대표)에게만 입력 화면 링크를 보여 준다.
 */
export async function CompanyInfoNotice({ canEdit }: { canEdit: boolean }) {
  const { company } = await getSettings();
  const missing = missingCompanyFields(company);
  if (!missing.length) return null;
  return (
    <div role="alert" className="rounded-xl border border-[#f0d9a8] bg-[#fff8e6] px-5 py-4 text-[13px] leading-6 text-[#7a5200]">
      <p className="font-bold">쇼핑몰 하단에 표시할 사업자 정보가 비어 있습니다</p>
      <p className="mt-0.5">
        비어 있는 항목: <b className="font-semibold">{missing.join(", ")}</b>. 통신판매업자는 이 정보를 쇼핑몰 화면에 표시해야 합니다. 채우기 전에는 고객 화면 하단에서 해당 항목이 빠져 보입니다.
      </p>
      {canEdit ? (
        <Link href="/admin/settings/basic" className="mt-2 inline-block font-semibold underline underline-offset-2">
          사업자 정보 입력하기
        </Link>
      ) : (
        <p className="mt-1">대표 관리자에게 [설정 &gt; 기본 설정]의 사업자 정보 입력을 요청해 주세요.</p>
      )}
    </div>
  );
}
