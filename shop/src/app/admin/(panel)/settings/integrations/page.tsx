import type { Metadata } from "next";
import { Suspense } from "react";
import { PaymentKeysForm } from "@/components/admin/PaymentKeysForm";
import { SettingsScreen } from "@/components/admin/SettingsScreen";
import { Card } from "@/components/admin/ui";
import { getAdmin } from "@/lib/server/admin/auth";
import { siteUrl } from "@/lib/server/mail/send";
import { canStoreSecrets, secretStatuses } from "@/lib/server/payments/secrets";

export const metadata: Metadata = { title: "외부 서비스 연결" };

export default function IntegrationSettingsPage() {
  return (
    <>
      <SettingsScreen title="외부 서비스 연결" desc="방문 분석·광고 도구와 이전 쇼핑몰 주소 연결, 결제 연동 키를 설정합니다. 코드를 고치지 않고 ID·키만 넣으면 됩니다." only={["integrations", "legacy"]} />
      <Suspense fallback={null}>
        <PaymentKeys />
      </Suspense>
    </>
  );
}

/** 결제 비밀 키 (대표에게만 보인다. 값은 화면으로 내려오지 않는다) */
async function PaymentKeys() {
  const admin = await getAdmin();
  if (admin?.role !== "owner") return null;
  let webhookUrl = "/api/payments/toss/webhook";
  try {
    webhookUrl = `${siteUrl()}${webhookUrl}`;
  } catch {
    // SITE_URL 이 없는 서버: 경로만 보인다
  }
  return (
    <div className="mt-5">
      <Card id="pay-keys" title="결제 연동 키 (토스페이먼츠)">
        <PaymentKeysForm initial={await secretStatuses()} canStore={canStoreSecrets()} webhookUrl={webhookUrl} />
      </Card>
    </div>
  );
}
