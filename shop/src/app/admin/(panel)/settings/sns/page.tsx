import type { Metadata } from "next";
import { SettingsScreen } from "@/components/admin/SettingsScreen";

export const metadata: Metadata = { title: "SNS 링크" };

export default function SnsSettingsPage() {
  return <SettingsScreen title="SNS 링크" desc="화면 오른쪽에 떠 있는 카카오톡·인스타그램 버튼의 연결 주소입니다. 주소를 비워 두면 그 버튼은 화면에 나오지 않습니다." only={["sns"]} />;
}
