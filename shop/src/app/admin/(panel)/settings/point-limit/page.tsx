import type { Metadata } from "next";
import { SettingsScreen } from "@/components/admin/SettingsScreen";

export const metadata: Metadata = { title: "적립금 사용 한도" };

export default function PointLimitPage() {
  return (
    <SettingsScreen
      title="적립금 사용 한도"
      desc="주문서에서 적립금을 쓸 수 있는 조건과 한 주문에 쓸 수 있는 최대 금액입니다. 모든 상품에 같은 한도가 적용됩니다."
      only={["pointLimit"]}
    />
  );
}