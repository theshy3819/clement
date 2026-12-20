"use client";

import { useEffect } from "react";

export const UNSAVED_MESSAGE = "저장하지 않은 변경이 있습니다. 이 화면을 떠나면 사라집니다. 떠날까요?";

/** 이 링크를 누르면 지금 화면을 떠나는가 (새 창·내려받기·같은 화면 안 이동은 아니다) */
export function leavesPage(a: { href: string; target?: string; download?: boolean }, here: string): boolean {
  if (a.download || (a.target && a.target !== "_self")) return false;
  let to: URL;
  let from: URL;
  try {
    from = new URL(here);
    to = new URL(a.href, from);
  } catch {
    return false;
  }
  if (to.protocol !== "http:" && to.protocol !== "https:") return false;
  return to.origin !== from.origin || to.pathname !== from.pathname || to.search !== from.search;
}

/**
 * 저장하지 않은 변경이 있을 때 화면을 떠나려 하면 한 번 묻는다.
 * - 탭 닫기·새로 고침·다른 사이트로 가기: 브라우저의 기본 확인창 (beforeunload)
 * - 화면 안의 링크(메뉴, 목록으로 등): 누르는 순간 확인창을 띄우고, 취소하면 이동을 막는다
 * 브라우저의 뒤로 가기는 막지 못한다 (앱 라우터가 주소를 먼저 바꾼다).
 */
export function useUnsavedGuard(dirty: boolean, message = UNSAVED_MESSAGE) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!a) return;
      if (!leavesPage({ href: a.getAttribute("href") ?? "", target: a.target, download: a.hasAttribute("download") }, window.location.href)) return;
      // 다른 사이트로 가는 링크는 beforeunload 가 묻는다 (두 번 묻지 않게)
      if (new URL(a.href, window.location.href).origin !== window.location.origin) return;
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    // 캡처 단계: 링크 컴포넌트가 이동을 시작하기 전에 먼저 받는다
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", onClick, true);
    };
  }, [dirty, message]);
}
