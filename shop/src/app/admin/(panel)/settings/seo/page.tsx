import type { Metadata } from "next";
import { SettingsScreen } from "@/components/admin/SettingsScreen";

export const metadata: Metadata = { title: "검색 노출" };

export default function SeoSettingsPage() {
  return <SettingsScreen title="검색 노출" desc="검색 결과에 보이는 제목·설명과 검색엔진 소유 확인 값을 관리합니다." only={["seo"]} />;
}
