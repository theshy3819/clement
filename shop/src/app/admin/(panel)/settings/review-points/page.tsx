import type { Metadata } from "next";
import { SettingsScreen } from "@/components/admin/SettingsScreen";

export const metadata: Metadata = { title: "후기 적립금" };

export default function ReviewPointsPage() {
  return (
    <SettingsScreen
      title="후기 적립금"
      desc="고객이 구매 후기를 썼을 때 주는 적립금입니다. 후기를 승인(노출)하는 시점에 주고, 같은 상품에는 한 번만 줍니다. 0 으로 두면 그 유형의 후기에는 주지 않습니다."
      only={["reviewPoints"]}
    />
  );
}
