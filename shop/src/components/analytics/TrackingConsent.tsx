"use client";

import Link from "next/link";
import { useSyncExternalStore, type ReactNode } from "react";
import { readTrackChoice, saveTrackChoice, subscribeTrackChoice } from "@/lib/client/track-consent";

/**
 * 방문자 동의 뒤에만 측정 도구를 싣는다 (설정 integrations.consentFirst).
 * 아직 고르지 않은 방문자에게는 화면 아래에 동의 띠를 보여 주고, 동의하면 children(픽셀·애널리틱스 스크립트)을 붙인다.
 * 거절하면 스크립트를 싣지 않고 띠도 다시 띄우지 않는다. 서버에서 그릴 때와 처음 붙을 때는 아무것도 그리지 않는다.
 */
export function TrackingConsent({ children }: { children: ReactNode }) {
  const choice = useSyncExternalStore<"yes" | "no" | null | "server">(subscribeTrackChoice, readTrackChoice, () => "server");
  if (choice === "yes") return <>{children}</>;
  if (choice !== null) return null;
  return (
    <section
      aria-label="방문 기록 수집 동의"
      className="fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+68px)] z-30 mx-auto max-w-[720px] rounded-xl border border-line bg-white p-4 shadow-[0_8px_30px_rgba(0,0,0,0.12)] lg:bottom-6"
    >
      <p className="text-[13px] leading-5 text-ink">
        더 나은 쇼핑 환경과 광고 안내를 위해 방문 기록을 수집하는 도구를 사용합니다. 동의하지 않아도 쇼핑몰은 그대로 이용할 수 있습니다.{" "}
        <Link href="/privacy" className="whitespace-nowrap font-semibold underline underline-offset-2">
          개인정보처리방침
        </Link>
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={() => saveTrackChoice("no")} className="inline-flex h-10 items-center rounded-lg border border-line px-4 text-[13px] font-semibold text-ink hover:bg-[#f6f6f6]">
          동의 안 함
        </button>
        <button type="button" onClick={() => saveTrackChoice("yes")} className="inline-flex h-10 items-center rounded-lg bg-ink px-4 text-[13px] font-semibold text-white hover:bg-black">
          동의
        </button>
      </div>
    </section>
  );
}
