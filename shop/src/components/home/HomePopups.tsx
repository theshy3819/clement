"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import type { PublicPopup } from "@/lib/server/content";
import { imageSources } from "@/lib/image";
import { STORAGE } from "@/lib/app-keys";
import { popupFitWidth, POPUP_ROW } from "@/lib/popup-fit";

const KEY = STORAGE.popupHide;
const DAY = 86_400_000;

/** floating: 배경막 없이 떠 있고 뒤 화면을 그대로 쓸 수 있다 · modal: 어두운 배경막을 깔고 닫을 때까지 팝업만 쓴다 */
export type PopupMode = "floating" | "modal";

/** 숨긴 팝업 { version: 다시 보일 시각 } */
function readHidden(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, number>;
    const now = Date.now();
    return Object.fromEntries(Object.entries(raw).filter(([, until]) => typeof until === "number" && until > now));
  } catch {
    return {};
  }
}

function hideForDay(version: string) {
  const hidden = readHidden();
  hidden[version] = Date.now() + DAY;
  try {
    localStorage.setItem(KEY, JSON.stringify(hidden));
  } catch {
    // 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)는 이번에만 닫는다
  }
}

/**
 * 메인 화면 팝업. 서버 렌더에는 그리지 않고(숨김 여부가 기기마다 달라서) 화면이 뜬 뒤에 띄운다.
 * 여러 개여도 한 자리에 겹쳐 한 장씩만 보인다: 맨 앞 팝업을 닫으면 다음 팝업이 나온다 (좁은 화면을 팝업이 다 덮지 않게).
 * 모양은 쇼핑몰 설정 popup.mode.
 */
export function HomePopups({ popups, mode = "floating" }: { popups: PublicPopup[]; mode?: PopupMode }) {
  const [open, setOpen] = useState<PublicPopup[]>([]);
  /** 팝업 이미지의 가로÷세로 비율 (이미지가 뜬 뒤에 안다) */
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const front = useRef<HTMLElement>(null);
  /** 팝업이 뜨기 전에 초점이 있던 곳 (modal 을 다 닫으면 돌려준다) */
  const before = useRef<HTMLElement | null>(null);
  const modal = mode === "modal";

  // ref 로도 부르는 함수라 매번 새로 만들면 렌더할 때마다 다시 불려 setState 가 반복된다.
  // 고정된 함수로 두어 이미지가 붙을 때 한 번 재고, 나중에 다 받아지는 이미지는 onLoad 에서 잰다.
  const measure = useCallback((img: HTMLImageElement | null) => {
    const version = img?.dataset.version;
    if (!version || !img.complete || !img.naturalWidth || !img.naturalHeight) return;
    const r = img.naturalWidth / img.naturalHeight;
    setRatios((cur) => (cur[version] === r ? cur : { ...cur, [version]: r }));
  }, []);

  useEffect(() => {
    const hidden = readHidden();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage 는 클라이언트에서만 읽을 수 있음
    setOpen(popups.filter((p) => !hidden[p.version]));
  }, [popups]);

  const frontVersion = open[0]?.version;

  // Esc 는 맨 앞 팝업을 닫는다. modal 은 Tab 이 팝업 밖으로 나가지 않게 한다
  useEffect(() => {
    if (!frontVersion) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") return setOpen((cur) => cur.slice(1));
      if (!modal || e.key !== "Tab") return;
      const items = front.current?.querySelectorAll<HTMLElement>("a[href], button:not([disabled])");
      if (!items?.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (!front.current?.contains(active)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [frontVersion, modal]);

  // modal: 맨 앞 팝업의 [닫기]로 초점을 옮기고, 다 닫으면 원래 자리로 돌려준다. floating 은 초점을 뺏지 않는다
  useEffect(() => {
    if (!modal) return;
    if (frontVersion) {
      if (!before.current) before.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      front.current?.querySelector<HTMLElement>("[data-close]")?.focus({ preventScroll: true });
    } else if (before.current) {
      if (before.current.isConnected && before.current !== document.body) before.current.focus({ preventScroll: true });
      before.current = null;
    }
  }, [frontVersion, modal]);

  if (!open.length) return null;
  const close = (p: PublicPopup, forDay: boolean) => {
    if (forDay) hideForDay(p.version);
    setOpen((cur) => cur.filter((x) => x.version !== p.version));
  };

  // 뒤 팝업은 숨겨 두기만 해서(invisible) 이미지가 미리 받아지고 초점·낭독에서도 빠진다.
  // 이미지만 있는 팝업이 화면 높이에 안 들어가면 이미지를 자르지 않고 상자 폭을 줄여 비율 그대로 보여 준다 (lib/popup-fit.ts).
  // 글이 있는 팝업이거나 이미지가 아직 안 떴으면 폭을 그대로 두고, 넘치는 만큼은 내용 칸 안에서 스크롤된다.
  return (
    <div
      // z-[60]: 헤더·메뉴 위. floating 은 팝업 밖을 그대로 누를 수 있다(pointer-events-none): PC 는 왼쪽 위(헤더 아래), 좁은 화면은 아래·가운데
      className={`fixed inset-0 z-[60] flex items-end justify-center p-4 [container-type:size] sm:items-center ${
        modal ? "bg-black/40" : "pointer-events-none lg:items-start lg:justify-start lg:pl-8 lg:pt-32"
      }`}
      onClick={modal ? (e) => e.target === e.currentTarget && setOpen((cur) => cur.slice(1)) : undefined}
    >
      {/* 이 칸은 누르기를 받지 않는다: modal 은 팝업 옆 빈 곳을 눌러도 배경막이 받아 닫히고, floating 은 뒤 화면이 받는다 */}
      <div className={`pointer-events-none grid max-h-full w-full max-w-[400px] items-end justify-items-center sm:items-center ${modal ? "" : "lg:items-start lg:justify-items-start"}`}>
        {open.map((p, i) => {
          const body = (
            <>
              {p.imageUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- 관리자가 올린 팝업 이미지
                <img {...imageSources(p.imageUrl, "400px", { animate: true })} data-version={p.version} ref={measure} onLoad={(e) => measure(e.currentTarget)} alt={p.content ? "" : p.title} decoding="async" className="block w-full" />
              )}
              {p.content && (
                <div className="px-5 py-4">
                  <p className="text-[16px] font-bold text-ink">{p.title}</p>
                  <p className="mt-1.5 whitespace-pre-line break-words text-[13px] leading-6 text-sub">{p.content}</p>
                </div>
              )}
            </>
          );
          const external = p.href && /^https:\/\//.test(p.href);
          const ratio = p.imageUrl && !p.content ? ratios[p.version] : undefined;
          const style: CSSProperties = { zIndex: open.length - i, ...(ratio && { width: popupFitWidth(ratio) }) };
          return (
            <section
              key={p.version}
              ref={i === 0 ? front : undefined}
              role="dialog"
              aria-modal={modal || undefined}
              aria-label={open.length > 1 && i === 0 ? `${p.title} (팝업 ${open.length}개 중 첫 번째)` : p.title}
              style={style}
              className={`pointer-events-auto col-start-1 row-start-1 flex max-h-[100cqh] w-full flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-2xl ${i > 0 ? "invisible" : ""}`}
            >
              {/* 화면보다 길어지면 내용 칸만 줄어들고(안에서 스크롤) 아래 버튼 줄은 항상 남는다 */}
              <div className="min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:none]">
                {p.href ? (
                  <Link href={p.href} onClick={() => close(p, false)} {...(external && { target: "_blank", rel: "noopener noreferrer" })} className="block">
                    {body}
                  </Link>
                ) : (
                  body
                )}
              </div>
              <div className="flex shrink-0 border-t border-line text-[13px]" style={{ height: POPUP_ROW }}>
                <button type="button" onClick={() => close(p, true)} className="min-w-fit flex-1 whitespace-nowrap px-1.5 text-sub hover:text-ink">
                  오늘 하루 보지 않기
                </button>
                <button type="button" data-close onClick={() => close(p, false)} className="min-w-fit flex-1 whitespace-nowrap border-l border-line px-1.5 font-semibold text-ink">
                  닫기{open.length > 1 && <span className="ml-1 font-normal tabular-nums text-sub">1/{open.length}</span>}
                </button>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
