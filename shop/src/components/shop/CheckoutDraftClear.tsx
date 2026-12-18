"use client";

import { useEffect } from "react";
import { STORAGE } from "@/lib/app-keys";

/** 주문이 끝난 화면에서 쓰던 주문서(임시 저장)를 지운다. 취소된 주문 화면에는 두지 않는다 (다시 주문할 때 주소가 남아 있게) */
export function CheckoutDraftClear() {
  useEffect(() => {
    try {
      sessionStorage.removeItem(STORAGE.checkoutDraft);
    } catch {
      // 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)에서는 지울 것도 없다
    }
  }, []);
  return null;
}
