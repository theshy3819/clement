"use client";

// 카카오(다음) 우편번호 서비스. 팝업 차단을 피하려고 화면 안 레이어(embed)로 띄운다.
// 스크립트는 처음 열 때만 불러온다. https://postcode.map.daum.net/guide

type PostcodeData = { zonecode: string; roadAddress: string; jibunAddress: string; buildingName: string };
type DaumPostcode = new (opts: {
  oncomplete: (d: PostcodeData) => void;
  width?: string;
  height?: string;
}) => { embed: (el: HTMLElement) => void };

declare global {
  interface Window {
    daum?: { Postcode: DaumPostcode };
  }
}

// 2026-12 서비스 공지: t1.daumcdn.net → t1.kakaocdn.net 으로 이전
const SRC = "https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js";
let loading: Promise<void> | null = null;

function load() {
  if (window.daum?.Postcode) return Promise.resolve();
  loading ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error("우편번호 서비스를 불러오지 못했습니다."));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export async function searchAddress(): Promise<{ zipcode: string; address: string } | null> {
  await load();
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "주소 검색");
    overlay.style.cssText = "position:fixed;inset:0;z-index:100;background:rgba(0,0,0,.45);display:grid;place-items:center;padding:16px";
    overlay.innerHTML = `
      <div style="width:100%;max-width:480px;background:#fff;border-radius:14px;overflow:hidden">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid #ececec">
          <strong style="font-size:15px">주소 검색</strong>
          <button type="button" data-close aria-label="닫기" style="font-size:22px;line-height:1;padding:2px 6px">×</button>
        </div>
        <div data-embed style="height:min(470px,70vh)"></div>
      </div>`;

    const done = (v: { zipcode: string; address: string } | null) => {
      document.removeEventListener("keydown", onKey);
      overlay.remove();
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && done(null);
    overlay.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t === overlay || t.closest("[data-close]")) done(null);
    });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(overlay);

    new window.daum!.Postcode({
      width: "100%",
      height: "100%",
      oncomplete: (d) => {
        const extra = d.buildingName ? ` (${d.buildingName})` : "";
        done({ zipcode: d.zonecode, address: (d.roadAddress || d.jibunAddress) + extra });
      },
    }).embed(overlay.querySelector<HTMLElement>("[data-embed]")!);
  });
}
