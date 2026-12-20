"use client";

import { useEffect, useState } from "react";
import { CloseIcon } from "../icons";
import { STORAGE } from "@/lib/app-keys";

const KEY = STORAGE.announcementHidden;

export function AnnouncementBar({ text }: { text: string }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const until = Number(localStorage.getItem(KEY) ?? 0);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage는 클라이언트에서만 읽을 수 있음
    setVisible(Date.now() > until);
  }, []);

  if (!visible) return null;

  const hideToday = () => {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    localStorage.setItem(KEY, String(end.getTime()));
    setVisible(false);
  };

  return (
    <div className="bg-brand text-on-brand">
      <div className="shell relative flex h-9 items-center justify-center text-[12px] font-medium tracking-[0.04em] lg:h-10 lg:text-[13px]">
        <p className="truncate">{text}</p>
        <div className="absolute right-[clamp(16px,4vw,80px)] flex items-center gap-2 text-[11px] font-normal text-white/80">
          <button type="button" onClick={hideToday} className="hidden hover:text-white sm:block">
            오늘 하루 보지 않기
          </button>
          <button type="button" onClick={() => setVisible(false)} aria-label="공지 닫기" className="p-1 hover:text-white">
            <CloseIcon width={16} height={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
