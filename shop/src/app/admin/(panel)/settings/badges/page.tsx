import type { Metadata } from "next";
import { SettingsScreen } from "@/components/admin/SettingsScreen";

export const metadata: Metadata = { title: "상품 배지 · 종류" };

export default function BadgeSettingsPage() {
  return (
    <SettingsScreen
      title="상품 배지 · 종류"
      desc="상품 사진 위에 붙는 배지(신상품·인기·할인 등)와 파는 상품의 종류를 정합니다. 저장하면 쇼핑몰 화면과 상품 등록 화면에 바로 반영됩니다."
      only={["badges", "productKinds"]}
    />
  );
}
