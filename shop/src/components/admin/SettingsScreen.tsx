import { Suspense } from "react";
import { SettingsForm, type SettingsSection } from "@/components/admin/SettingsForm";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { paygateEnabled } from "@/lib/server/payments/config";
import { getSecret } from "@/lib/server/payments/secrets";
import { CARRIERS, getSettingsState } from "@/lib/server/settings";

/** 쇼핑몰 설정 가운데 몇 묶음만 보여 주는 화면 (메뉴마다 하나씩) */
export function SettingsScreen({ title, desc, only }: { title: string; desc: string; only: SettingsSection[] }) {
  return (
    <>
      <PageHeader title={title} desc={desc} />
      <Suspense fallback={<TableSkeleton rows={4} />}>
        <SettingsBody only={only} />
      </Suspense>
    </>
  );
}

/** 설정 폼 본문. 캐시된 값이 아니라 지금 DB 값을 읽는다 (다른 창이 방금 저장한 값과 어긋나지 않게) */
export async function SettingsBody({ only }: { only: SettingsSection[] }) {
  const admin = await requireAdmin("settings");
  const { settings, revs, broken } = await getSettingsState();
  // 결제수단 묶음을 보이는 화면에서만 결제 연동 상태를 읽는다 (비밀 키 값은 내려보내지 않고 있는지만 알린다)
  const payInfo = only.includes("pay")
    ? { gate: paygateEnabled(), tossSecret: !!(await getSecret("pay.toss.secretKey")), tossEnvClientKey: !!process.env.TOSS_CLIENT_KEY?.trim() }
    : undefined;
  return (
    <SettingsForm
      initial={settings}
      revs={revs}
      broken={broken}
      canEdit={admin.role === "owner"}
      carriers={CARRIERS.map((c) => c.name)}
      only={only}
      payInfo={payInfo}
    />
  );
}
