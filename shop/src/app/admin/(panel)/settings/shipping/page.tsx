import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { SettingsTabs } from "@/components/admin/SettingsTabs";
import { ShippingZones } from "@/components/admin/ShippingZones";
import { Card, PageHeader, TableSkeleton } from "@/components/admin/ui";
import { won } from "@/lib/format";
import { requireAdmin } from "@/lib/server/admin/auth";
import { getSettings } from "@/lib/server/settings";
import { listShippingZones } from "@/lib/server/shipping";

export const metadata: Metadata = { title: "도서산간 배송비" };

export default function ShippingSettingsPage() {
  return (
    <>
      <PageHeader title="쇼핑몰 설정" desc="제주·도서산간 지역은 우편번호 구간으로 추가배송비를 받습니다." />
      <SettingsTabs active="/admin/settings/shipping" />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const admin = await requireAdmin("settings");
  const [zones, { shipping }] = await Promise.all([listShippingZones(), getSettings()]);
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
      <ShippingZones zones={zones.map((z) => ({ id: z.id, name: z.name, zipFrom: z.zipFrom, zipTo: z.zipTo, fee: z.fee }))} canEdit={admin.role === "owner"} />
      <Card title="기본 배송비 정책">
        <dl className="space-y-2 text-[13px]">
          <div className="flex justify-between">
            <dt className="text-sub">기본 배송비</dt>
            <dd className="text-ink">{won(shipping.baseFee)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-sub">무료배송 기준</dt>
            <dd className="text-ink">{shipping.freeThreshold ? `${won(shipping.freeThreshold)} 이상` : "항상 무료"}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-sub">반품 배송비 (편도)</dt>
            <dd className="text-ink">{won(shipping.returnFee)}</dd>
          </div>
        </dl>
        <p className="mt-4 text-[12px] leading-5 text-sub">
          추가배송비는 무료배송 주문에도 붙고, 고객 사유 반품·교환 때는 회수 배송비에도 더해집니다.{" "}
          <Link href="/admin/settings" className="text-brand hover:underline">
            기본 배송비 바꾸기
          </Link>
        </p>
      </Card>
    </div>
  );
}
