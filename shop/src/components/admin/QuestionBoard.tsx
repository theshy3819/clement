"use client";

import Link from "next/link";
import { useState } from "react";
import { thumbSrc } from "@/lib/image";
import { ReplyActions } from "./ReplyActions";
import { adminBtn, fmtDate } from "./ui";

export type BoardQuestion = {
  id: number;
  productId: number;
  productName: string;
  productImage: string | null;
  authorName: string;
  customerId: number | null;
  title: string;
  content: string;
  secret: boolean;
  status: "visible" | "hidden" | "pending";
  answer: string | null;
  answeredAt: string | null;
  /** 작성자가 마이페이지에서 답변을 읽은 시각 */
  answerSeenAt: string | null;
  createdAt: string;
};

/** 넓은 화면의 열: 상품 / 질문 / 작성자 / 답변 / 관리 */
const COLS = "md:grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)_110px_56px_56px] md:items-center md:gap-3 md:px-3";

/** 상품문의 목록: 상품 / 질문(누르면 문의 내용·답변) / 작성자 / 답변 / 관리. 좁은 화면에서는 카드로 보인다 */
export function QuestionBoard({ rows, editable, memberLink }: { rows: BoardQuestion[]; editable: boolean; memberLink: boolean }) {
  // 답변 안 한 문의는 처음부터 펼쳐 둔다
  const [open, setOpen] = useState<number[]>(() => rows.filter((r) => !r.answeredAt).map((r) => r.id));
  const toggle = (id: number) => setOpen((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-white">
      <div aria-hidden className={`hidden border-b border-line bg-[#fafafa] py-3 text-[12px] font-semibold text-sub ${COLS}`}>
        <span>상품</span>
        <span>질문</span>
        <span>작성자</span>
        <span className="text-center">답변</span>
        <span>관리</span>
      </div>
      <ul className="divide-y divide-line text-[13px]">
        {rows.map((r) => {
          const opened = open.includes(r.id);
          const panelId = `question-${r.id}-detail`;
          return (
            <li key={r.id} className={r.status === "hidden" ? "bg-[#fafafa]" : ""}>
              <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 ${COLS}`}>
                <Link href={`/product/${r.productId}`} target="_blank" className="flex w-full min-w-0 items-center gap-2.5 text-ink hover:text-brand md:w-auto">
                  {r.productImage ? (
                    // eslint-disable-next-line @next/next/no-img-element -- 작은 썸네일
                    <img src={thumbSrc(r.productImage)} alt="" loading="lazy" decoding="async" className="h-11 w-11 shrink-0 rounded border border-line object-cover" />
                  ) : (
                    <span className="h-11 w-11 shrink-0 rounded border border-line bg-[#f4f4f5]" />
                  )}
                  <span className="line-clamp-2 min-w-0 font-semibold break-all">{r.productName}</span>
                </Link>
                <button type="button" onClick={() => toggle(r.id)} aria-expanded={opened} aria-controls={panelId} className="w-full min-w-0 text-left text-ink hover:text-brand md:w-auto">
                  <span className="break-all">{r.title}</span>
                  {r.secret && <span className="ml-1 text-[11px] font-semibold text-sub">비밀글</span>}
                  {r.status === "hidden" && <span className="ml-1 rounded bg-[#f2f2f2] px-1 py-0.5 text-[11px] font-semibold text-[#d93036]">숨김</span>}
                  <span className="ml-1.5 text-[12px] text-sub underline">{opened ? "닫기" : "열기"}</span>
                  {/* 답변한 문의: 고객이 마이페이지에서 답변을 읽었는지 */}
                  {r.answeredAt && r.customerId != null && (
                    <span className={`block text-[12px] ${r.answerSeenAt ? "text-sub" : "font-semibold text-[#b25e00]"}`}>{r.answerSeenAt ? `고객 확인함 · ${fmtDate(r.answerSeenAt)}` : "아직 안 읽음"}</span>
                  )}
                </button>
                <div className="min-w-0 text-[12px] text-sub">
                  {r.customerId && memberLink ? (
                    <Link href={`/admin/members/${r.customerId}#orders`} title="이 회원의 주문 내역 보기" className="text-[13px] text-ink underline decoration-line underline-offset-2 hover:decoration-ink">
                      {r.authorName}
                    </Link>
                  ) : (
                    <span className="text-[13px] text-ink">{r.authorName}</span>
                  )}
                  <span className="ml-2 md:ml-0 md:block">{fmtDate(r.createdAt, false)}</span>
                </div>
                <span className={`rounded px-1.5 py-0.5 text-center text-[12px] font-bold ${r.answeredAt ? "bg-brand/10 text-brand" : "bg-[#fff0f0] text-[#d93036]"}`}>{r.answeredAt ? "완료" : "대기"}</span>
                <button type="button" onClick={() => toggle(r.id)} aria-expanded={opened} aria-controls={panelId} className={`${adminBtn.small} ml-auto md:ml-0`}>
                  {editable ? "답변" : "보기"}
                </button>
              </div>
              {opened && (
                <div id={panelId} className="border-t border-line bg-[#fcfcfd] px-4 py-4 md:px-5">
                  <p className="text-[12px] font-bold text-sub">문의 내용</p>
                  <p className="mt-1 whitespace-pre-line break-words text-[13px] leading-6 text-ink">{r.content}</p>
                  {r.answer && (
                    <div className="mt-3 rounded-lg bg-[#f1f1f4] p-3 text-[13px]">
                      <p className="text-[12px] font-bold text-ink">답변 · {fmtDate(r.answeredAt)}</p>
                      <p className="mt-1 whitespace-pre-line break-words leading-6 text-sub">{r.answer}</p>
                    </div>
                  )}
                  {editable && (
                    <div className="mt-3">
                      <ReplyActions endpoint={`/api/admin/questions/${r.id}`} field="answer" initial={r.answer} status={r.status} label="답변" />
                    </div>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {rows.length === 0 && <p className="py-16 text-center text-[13px] text-sub">조건에 맞는 문의가 없습니다.</p>}
    </div>
  );
}
