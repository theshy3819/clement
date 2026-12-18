import type { Metadata } from "next";
import { Suspense } from "react";
import { PopupManager } from "@/components/admin/PopupManager";
import { SettingChoice } from "@/components/admin/SettingChoice";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminPopups } from "@/lib/server/content";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "팝업 관리" };

export default function PopupsPage() {
  return (
    <>
      <PageHeader title="팝업 관리" desc="메인 화면에 뜨는 팝업(최대 3개). 여러 개여도 한 장씩 보이고, 닫으면 다음 팝업이 나옵니다. 고객이 '오늘 하루 보지 않기'를 누르면 그 기기에서 하루 동안 숨깁니다. 내용을 고치면 다시 보입니다." />
      <Suspense fallback={<TableSkeleton />}>
        <Popups />
      </Suspense>
    </>
  );
}

async function Popups() {
  const admin = await requireAdmin("content");
  const [rows, settings] = await Promise.all([listAdminPopups(), getSettings()]);
  const now = new Date();
  return (
    <div className="space-y-6">
      <SettingChoice
        section="popup"
        field="mode"
        value={settings.popup.mode}
        canEdit={admin.role === "owner"}
        label="팝업 모양"
        desc="세로로 긴 이미지는 자르지 않고 화면 높이에 맞춰 줄여서 보여 줍니다."
        options={[
          { value: "floating", label: "떠 있는 팝업", hint: "배경을 가리지 않습니다. 팝업을 닫지 않아도 쇼핑을 계속할 수 있습니다." },
          { value: "modal", label: "가운데 팝업 (배경 어둡게)", hint: "화면 가운데에 뜨고 닫기 전에는 뒤 화면을 누를 수 없습니다. 꼭 알려야 하는 공지에 맞습니다." },
        ]}
      />
      <PopupManager
      now={now.getTime()}
      rows={rows.map((r) => ({
        id: r.id,
        title: r.title,
        content: r.content,
        imageUrl: r.imageUrl,
        href: r.href,
        sortOrder: r.sortOrder,
        active: r.active,
        startsAt: r.startsAt?.toISOString() ?? null,
        endsAt: r.endsAt?.toISOString() ?? null,
      }))}
    />
    </div>
  );
}
