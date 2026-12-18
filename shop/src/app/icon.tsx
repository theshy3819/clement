import { connection } from "next/server";
import { brandIcon } from "@/lib/server/brand-assets";

// 브라우저 탭 아이콘. 쇼핑몰 설정으로 그린다: 올린 파비콘, 없으면 대표 색 바탕에 쇼핑몰 이름의 머리글자 (lib/server/brand-assets.tsx)
export const size = { width: 64, height: 64 };
export const contentType = "image/png";

export default async function Icon() {
  // 빌드할 때 한 번 그려 두지 않고 요청마다 설정을 읽는다 (설정을 바꾸면 다시 배포하지 않아도 바뀌게)
  await connection();
  return brandIcon({ size: size.width, rounded: true });
}
