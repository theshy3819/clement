"use client";

import { useEffect } from "react";
import { recordRecent } from "@/lib/client/recent";

/** 상품 상세를 열면 '최근 본 상품'에 적는다 (화면에는 아무것도 그리지 않는다) */
export function RecentTracker({ productId }: { productId: string }) {
  useEffect(() => recordRecent(productId), [productId]);
  return null;
}
