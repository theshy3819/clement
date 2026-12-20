import type { Metadata } from "next";
import { SettingsScreen } from "@/components/admin/SettingsScreen";

export const metadata: Metadata = { title: "디자인" };

export default function DesignSettingsPage() {
  return <SettingsScreen title="디자인" desc="로고와 쇼핑몰 화면의 색·글꼴·모양을 정합니다. 미리 보기로 확인한 뒤 저장하세요." only={["branding", "theme"]} />;
}
