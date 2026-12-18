import type { Metadata } from "next";
import { SettingsScreen } from "@/components/admin/SettingsScreen";

export const metadata: Metadata = { title: "기본 설정" };

export default function BasicSettingsPage() {
  return <SettingsScreen title="기본 설정" desc="쇼핑몰 이름, 상단 공지 문구, 메인 배너 아래 흐르는 문구, 하단에 표시되는 사업자 정보를 관리합니다." only={["basic", "company", "lookbook"]} />;
}
