import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { CouponManager } from "@/components/admin/CouponManager";
import { PageHeader, TableSkeleton, adminBtn } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { describeCoupon, issueLabel, listAdminCoupons } from "@/lib/server/coupons";

export const metadata: Metadata = { title: "쿠폰 발급·조회" };

const kst = (d: Date) => d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "2-digit", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

export default function CouponsPage() {
  return (
    <>
      <PageHeader
        title="쿠폰 발급·조회"
        desc="쿠폰은 상품 금액(배송비 제외)에서 깎습니다. 쿠폰을 고치면 고객이 이미 받은 안 쓴 쿠폰에도 적용되고, 지우면 안 쓴 쿠폰은 회수됩니다. 회원 한 명에게 직접 주려면 회원 상세에서 지급하세요."
        action={
          <Suspense fallback={null}>
            <HeaderActions />
          </Suspense>
        }
      />
      <Suspense fallback={<TableSkeleton rows={5} />}>
        <Body />
      </Suspense>
    </>
  );
}

/** 만들기·지급은 대표 관리자만 할 수 있어, 대표에게만 버튼을 보인다 */
async function HeaderActions() {
  const admin = await requireAdmin("coupons");
  if (admin.role !== "owner") return null;
  return (
    <div className="flex flex-wrap gap-2">
      <Link href="/admin/coupons/give" className={adminBtn.outline}>
        쿠폰 지급
      </Link>
      <Link href="/admin/coupons/new" className={adminBtn.primary}>
        쿠폰 만들기
      </Link>
    </div>
  );
}

async function Body() {
  const admin = await requireAdmin("coupons");
  const rows = await listAdminCoupons();
  const now = new Date();
  return (
    <CouponManager
      canEdit={admin.role === "owner"}
      coupons={rows.map(({ c, issued, used, discount }) => ({
        id: c.id,
        name: c.name,
        summary: describeCoupon(c),
        issue: issueLabel(c),
        code: c.code,
        period:
          c.periodMode === "fixed" && c.startsAt && c.endsAt
            ? `${kst(c.startsAt)} ~ ${kst(c.endsAt)}`
            : `받은 날부터 ${c.validDays}일${c.issueUntil ? ` · ${kst(c.issueUntil)}까지 발급` : ""}`,
        issueLimit: c.issueLimit,
        active: c.active,
        // 고정 기간 쿠폰은 사용 기간이, 받은 날부터 N일 쿠폰은 발급 기간이 끝났는지
        ended: c.periodMode === "fixed" ? !!c.endsAt && c.endsAt < now : !!c.issueUntil && c.issueUntil < now,
        issued: Number(issued),
        used: Number(used),
        discount: Number(discount),
      }))}
    />
  );
}
