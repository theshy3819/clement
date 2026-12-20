"use client";

import { useEffect, useRef } from "react";

/** 목록을 클라이언트에서 늦게 불러오는 구역은 #id 링크로 들어와도 브라우저가 못 찾으므로, 준비되면 한 번 스크롤한다 */
export function useHashScroll(id: string, ready: boolean) {
  const done = useRef(false);
  useEffect(() => {
    if (!ready || done.current) return;
    done.current = true;
    if (window.location.hash === `#${id}`) document.getElementById(id)?.scrollIntoView();
  }, [id, ready]);
}
