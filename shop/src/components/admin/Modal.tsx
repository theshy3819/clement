"use client";

// 관리자 화면의 확인창. 브라우저 confirm()/alert() 대신 쓴다 (긴 내용이 잘리지 않고, 휴대폰에서도 읽기 쉽게).
// <dialog> 의 showModal() 을 써서 포커스가 창 안에 갇히고 Esc 로 닫힌다.
import { useEffect, useId, useRef, type ReactNode } from "react";

type Props = {
  title: string;
  /** 닫기 (Esc, 바깥 누르기, 닫기 버튼). busy 인 동안에는 닫히지 않는다 */
  onClose: () => void;
  busy?: boolean;
  children: ReactNode;
  /** 아래 버튼 줄 */
  footer?: ReactNode;
};

export default function Modal({ title, onClose, busy = false, children, footer }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) d.showModal();
    return () => {
      if (d.open) d.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        // Esc: 처리 중에는 닫지 않는다
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        // 창 바깥(backdrop)을 누르면 닫는다
        if (e.target === ref.current && !busy) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-24px)] w-[calc(100%-24px)] max-w-[560px] overflow-hidden rounded-2xl border border-line bg-white p-0 text-left font-normal whitespace-normal text-ink shadow-xl backdrop:bg-black/45"
    >
      <div className="flex max-h-[calc(100dvh-24px)] flex-col">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <h2 id={titleId} className="text-[16px] font-bold leading-6 text-ink">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="닫기"
            className="-mr-2 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-lg text-[18px] text-sub hover:bg-[#f4f4f5] hover:text-ink disabled:opacity-40"
          >
            <span aria-hidden>×</span>
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-[13px] leading-6">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3.5">{footer}</div>}
      </div>
    </dialog>
  );
}
