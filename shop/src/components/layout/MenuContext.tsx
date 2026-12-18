"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

type MenuState = {
  open: boolean;
  setOpen: (v: boolean) => void;
  /** 지금 화면 주소. 화면이 뜨기 전(서버 렌더)에는 null — RouteWatcher 가 채운다 */
  pathname: string | null;
  /** 이 쇼핑몰 안에서 화면을 한 번이라도 옮겼는지 (뒤로가기가 쇼핑몰 안에 머무는지) */
  moved: boolean;
  /** 보고 있는 상품의 분류 (상품 화면에서만) */
  productCategory: string | null;
  setRoute: (pathname: string, moved: boolean) => void;
  setProductCategory: (id: string | null) => void;
};

const MenuContext = createContext<MenuState | null>(null);

export function MenuProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [route, setRouteState] = useState<{ pathname: string | null; moved: boolean }>({ pathname: null, moved: false });
  const [productCategory, setProductCategory] = useState<string | null>(null);
  const setRoute = (pathname: string, moved: boolean) => setRouteState((r) => (r.pathname === pathname && r.moved === moved ? r : { pathname, moved }));
  return <MenuContext.Provider value={{ open, setOpen, ...route, productCategory, setRoute, setProductCategory }}>{children}</MenuContext.Provider>;
}

export function useMenu() {
  const ctx = useContext(MenuContext);
  if (!ctx) throw new Error("useMenu must be used inside MenuProvider");
  return ctx;
}

/**
 * 화면 주소를 헤더에 알려 준다 (현재 분류 표시, 모바일 뒤로가기 버튼).
 * usePathname 을 쓰므로 레이아웃의 Suspense 안에 둔다. 헤더는 Suspense 밖이라 직접 못 읽는다.
 */
export function RouteWatcher() {
  const pathname = usePathname();
  const { setRoute } = useMenu();
  const first = useRef<string | null>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (first.current === null) first.current = pathname;
    else if (first.current !== pathname) moved.current = true;
    setRoute(pathname, moved.current);
    // setRoute 는 매번 새로 만들어지지만 하는 일은 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  return null;
}

/** 상품 화면이 자기 분류를 헤더에 알려 준다 (메뉴에서 그 분류를 표시). 화면을 떠나면 지운다 */
export function ActiveCategory({ id }: { id: string }) {
  const { setProductCategory } = useMenu();
  useEffect(() => {
    setProductCategory(id);
    return () => setProductCategory(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return null;
}
