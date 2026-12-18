import { connection } from "next/server";
import { brandIcon } from "@/lib/server/brand-assets";

// 홈 화면에 추가했을 때의 아이콘. 기기가 모서리를 둥글리므로 꽉 채워 그린다 (lib/server/brand-assets.tsx)
export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default async function AppleIcon() {
  await connection();
  return brandIcon({ size: size.width, rounded: false });
}
