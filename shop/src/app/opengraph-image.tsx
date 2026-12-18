import { connection } from "next/server";
import { SHARE_IMAGE_SIZE, shareImage } from "@/lib/server/brand-assets";

// 주소를 메신저·SNS 에 붙였을 때 보이는 이미지. 올린 공유 이미지, 없으면 로고(또는 쇼핑몰 이름)와 한 줄 소개로 그린다 (lib/server/brand-assets.tsx).
// 상품 화면은 자기 상품 사진을 쓴다
export const alt = "쇼핑몰 대표 이미지";
export const size = SHARE_IMAGE_SIZE;
export const contentType = "image/png";

export default async function OpengraphImage() {
  await connection();
  return shareImage();
}
