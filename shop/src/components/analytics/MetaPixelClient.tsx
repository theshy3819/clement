"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { pixelContents, pixelPageView, pixelTrack, setMetaPixelId, whenPixelReady } from "@/lib/client/pixel";
import { pixelOffPath } from "@/lib/meta-events";
import { STORAGE } from "@/lib/app-keys";

/**
 * 메타 픽셀: fbevents.js 로드 + 화면이 바뀔 때마다 PageView.
 * 첫 화면에서 픽셀을 켜면서 PageView 를 넣고, 그 뒤 화면 이동(클라이언트 라우팅)은 주소가 바뀔 때 보낸다.
 * 주소에 비밀값이 실리는 화면(비밀번호 재설정)에서는 스크립트도 싣지 않고 아무것도 보내지 않는다.
 */
export function MetaPixelClient({ pixelId }: { pixelId: string }) {
  const pathname = usePathname();
  const last = useRef<string | null>(null);

  useEffect(() => {
    // 픽셀 ID 를 먼저 알리고 (기다리던 이벤트가 이때 나간다) 화면 조회를 보낸다
    setMetaPixelId(pixelId);
    if (last.current === pathname) return;
    last.current = pathname;
    pixelPageView();
  }, [pathname, pixelId]);

  if (!pixelId || pixelOffPath(pathname)) return null;
  return <Script id="meta-pixel" src="https://connect.facebook.net/en_US/fbevents.js" strategy="afterInteractive" />;
}

type Item = { id: string | number; quantity: number; item_price?: number };

/**
 * 화면이 뜰 때 이벤트를 한 번 보낸다 (상품 상세의 ViewContent, 주문 완료의 Purchase).
 * onceKey 를 주면 같은 브라우저에서 다시 열어도(새로고침·주문 내역 재방문) 또 보내지 않는다.
 */
export function PixelEvent({ event, items, value, name, eventId, onceKey }: { event: string; items: Item[]; value: number; name?: string; eventId?: string; onceKey?: string }) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    whenPixelReady(() => {
      const key = onceKey ? `${STORAGE.pixelOnce}${onceKey}` : null;
      try {
        if (key && localStorage.getItem(key)) return;
        if (key) localStorage.setItem(key, "1");
      } catch {
        // 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)에서는 그냥 보낸다
      }
      pixelTrack(event, { ...pixelContents(items, value), ...(name ? { content_name: name } : {}) }, eventId);
    });
    // 화면이 뜰 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

type TagWindow = { dataLayer?: unknown[]; wcs_add?: Record<string, string>; wcs?: unknown; wcs_do?: () => void };

/**
 * 구글 애널리틱스(GA4)·네이버 애널리틱스. 관리자 > 외부 서비스 연결에 ID 를 넣은 쇼핑몰만 싣는다.
 * 관리자로 로그인한 브라우저와, 주소에 비밀값이 실리는 화면(비밀번호 재설정)에서는 싣지 않는다.
 */
export function SiteTags({ gaId, naverId, adminCookie }: { gaId: string; naverId: string; adminCookie: string }) {
  const pathname = usePathname();
  const [on, setOn] = useState(false);
  const off = pixelOffPath(pathname);

  // 쿠키는 브라우저에서만 알 수 있어 화면이 붙은 뒤에 켠다
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOn(!new RegExp(`(?:^|;\\s*)${adminCookie}=`).test(document.cookie));
  }, [adminCookie]);

  // 네이버는 화면이 바뀔 때마다 직접 알려야 한다 (GA4 는 주소 변경을 스스로 감지한다)
  useEffect(() => {
    if (!on || off || !naverId) return;
    const w = window as unknown as TagWindow;
    if (w.wcs && w.wcs_do) w.wcs_do();
  }, [pathname, on, off, naverId]);

  if (!on || off) return null;
  return (
    <>
      {gaId && (
        <>
          <Script id="ga-lib" src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`} strategy="afterInteractive" />
          <Script id="ga-init" strategy="afterInteractive">
            {`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(gaId)});`}
          </Script>
        </>
      )}
      {naverId && (
        <Script
          id="naver-analytics"
          src="https://wcs.naver.net/wcslog.js"
          strategy="afterInteractive"
          onLoad={() => {
            const w = window as unknown as TagWindow;
            w.wcs_add ??= {};
            w.wcs_add.wa = naverId;
            if (w.wcs && w.wcs_do) w.wcs_do();
          }}
        />
      )}
    </>
  );
}
