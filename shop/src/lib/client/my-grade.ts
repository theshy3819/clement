"use client";

// 내 등급 (등급가 표시용). 상품 화면·목록 카드가 같이 쓴다.
// - 등급은 /api/me 응답에 들어 있고(헤더가 이미 부르는 요청), 받은 값은 lib/client/api.ts 의 gradeStore 에 한 번만 담긴다.
//   카드가 몇 장이든 요청은 늘지 않는다 (아직 받은 적이 없을 때만 한 번 부르고, 동시에 부른 것은 fetchMe 가 하나로 묶는다).
// - 비회원·등급 없음·할인 없는 등급은 null → 화면에 아무것도 그리지 않는다.
// - 금액은 lib/grade-calc.ts 의 gradeUnitPrice (주문 금액과 같은 함수)로 계산한다.

import { useSyncExternalStore } from "react";
import type { MyGrade } from "@/lib/grade-calc";
import { fetchMe, gradeStore, onAuthChanged } from "./api";

let users = 0;
let offAuth: (() => void) | null = null;

function subscribe(fn: () => void) {
  const off = gradeStore.subscribe(fn);
  users += 1;
  // 로그인·로그아웃하면 다시 받는다 (듣는 곳은 하나만 둔다)
  offAuth ??= onAuthChanged(() => void fetchMe());
  if (!gradeStore.known()) void fetchMe();
  return () => {
    off();
    users -= 1;
    if (users === 0) {
      offAuth?.();
      offAuth = null;
    }
  };
}

const none = () => null;

/** 로그인한 회원의 등급 (할인율이 있을 때만). 서버에서 그릴 때와 받기 전에는 null */
export function useMyGrade(): MyGrade | null {
  return useSyncExternalStore(subscribe, gradeStore.get, none);
}
