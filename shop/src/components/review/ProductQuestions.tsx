"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, fetchMe, onAuthChanged } from "@/lib/client/api";
import { inputCls } from "@/components/shop/ui";
import { day } from "./Stars";
import { useHashScroll } from "./useHashScroll";

type Question = {
  id: number;
  title: string;
  content: string | null;
  answer: string | null;
  answered: boolean;
  answeredAt: string | null;
  secret: boolean;
  mine: boolean;
  author: string;
  createdAt: string;
};
type Res = { page: number; pages: number; total: number; questions: Question[] };

const Lock = () => (
  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 shrink-0 fill-[#999]" aria-label="비밀글">
    <path d="M5 7V5a3 3 0 1 1 6 0v2h.5A1.5 1.5 0 0 1 13 8.5v5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 13.5v-5A1.5 1.5 0 0 1 4.5 7H5zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2z" />
  </svg>
);

export function ProductQuestions({ productId }: { productId: string }) {
  const [data, setData] = useState<Res | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [writing, setWriting] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const seq = useRef(0);

  const load = useCallback(
    async (p: number) => {
      const mine = ++seq.current;
      setError(false);
      try {
        const r = await api<Res>(`/api/products/${productId}/questions?page=${p}`);
        if (mine === seq.current) setData(r);
      } catch {
        if (mine === seq.current) setError(true);
      }
    },
    [productId],
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 페이지가 바뀌면 해당 페이지를 불러온다
    load(page);
  }, [load, page]);

  useEffect(() => {
    const check = () => fetchMe().then((m) => setLoggedIn(!!m));
    check();
    return onAuthChanged(() => {
      check();
      load(page);
    });
  }, [load, page]);

  const remove = async (id: number) => {
    if (!confirm("문의를 삭제할까요?")) return;
    try {
      await api(`/api/me/questions/${id}`, { method: "DELETE" });
      await load(page);
    } catch (e) {
      alert(e instanceof ApiError ? e.message : "삭제하지 못했습니다.");
      await load(page);
    }
  };

  useHashScroll("qna", data !== null);

  return (
    <section id="qna" className="mt-14 scroll-mt-20 border-t border-line pt-8">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="text-[16px] font-bold text-ink">
          상품문의 <span className="text-brand">{data?.total ?? 0}</span>
        </h2>
        {loggedIn === false ? (
          <Link
            href={`/login?next=${encodeURIComponent(`/product/${productId}#qna`)}`}
            className="inline-flex h-9 items-center rounded-lg border border-ink px-3.5 text-[13px] font-bold text-ink hover:bg-[#f6f6f6]"
          >
            로그인 후 문의하기
          </Link>
        ) : (
          loggedIn && (
            <button
              type="button"
              onClick={() => setWriting((v) => !v)}
              aria-expanded={writing}
              className="inline-flex h-9 items-center rounded-lg border border-ink px-3.5 text-[13px] font-bold text-ink hover:bg-[#f6f6f6]"
            >
              {writing ? "작성 취소" : "문의하기"}
            </button>
          )
        )}
      </div>

      {writing && (
        <QuestionForm
          productId={productId}
          onDone={() => {
            setWriting(false);
            if (page === 1) load(1);
            else setPage(1);
          }}
        />
      )}

      {error ? (
        <p className="py-10 text-center text-[13px] text-sub">
          문의를 불러오지 못했습니다.{" "}
          <button type="button" className="underline" onClick={() => load(page)}>
            다시 시도
          </button>
        </p>
      ) : !data ? (
        <p className="py-10 text-center text-[13px] text-sub">불러오는 중…</p>
      ) : data.questions.length === 0 ? (
        <p className="py-10 text-center text-[13px] text-sub">
          아직 등록된 문의가 없습니다.
          <br />
          사이즈·재고·배송 등 궁금한 점을 남겨 주세요.
        </p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {data.questions.map((qn) => {
            const readable = qn.content !== null;
            const expanded = openId === qn.id;
            return (
              <li key={qn.id}>
                <button
                  type="button"
                  disabled={!readable}
                  aria-expanded={readable ? expanded : undefined}
                  onClick={() => setOpenId(expanded ? null : qn.id)}
                  className="flex w-full items-start gap-3 py-4 text-left disabled:cursor-default"
                >
                  <span
                    className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold ${qn.answered ? "bg-brand/10 text-brand" : "bg-[#f2f2f2] text-sub"}`}
                  >
                    {qn.answered ? "답변완료" : "답변대기"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className={`flex items-center gap-1 text-[14px] ${readable ? "text-ink" : "text-[#999]"}`}>
                      {qn.secret && <Lock />}
                      <span className="truncate">{qn.title}</span>
                    </span>
                    <span className="mt-0.5 block text-[12px] text-[#999]">
                      {qn.author} · {day(qn.createdAt)}
                      {qn.mine && <span className="ml-1 font-semibold text-brand">내 문의</span>}
                    </span>
                  </span>
                </button>
                {expanded && readable && (
                  <div className="space-y-3 pb-5 pl-[68px] pr-1">
                    <p className="whitespace-pre-line text-[13px] leading-6 text-ink">{qn.content}</p>
                    {qn.answer ? (
                      <div className="rounded-lg bg-[#f7f7f8] p-3.5">
                        <p className="text-[12px] font-bold text-ink">
                          답변 {qn.answeredAt && <span className="ml-1 font-normal text-[#999]">{day(qn.answeredAt)}</span>}
                        </p>
                        <p className="mt-1 whitespace-pre-line text-[13px] leading-6 text-sub">{qn.answer}</p>
                      </div>
                    ) : (
                      qn.mine && (
                        <button type="button" onClick={() => remove(qn.id)} className="text-[12px] text-sub underline hover:text-ink">
                          삭제
                        </button>
                      )
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {data && data.pages > 1 && (
        <nav aria-label="문의 페이지" className="mt-4 flex justify-center gap-1">
          {Array.from({ length: data.pages }, (_, i) => i + 1).map((p) => (
            <button
              key={p}
              type="button"
              aria-current={p === data.page ? "page" : undefined}
              onClick={() => setPage(p)}
              className={`h-8 min-w-8 rounded-lg px-2 text-[13px] ${p === data.page ? "bg-ink font-bold text-white" : "text-sub hover:bg-[#f2f2f2]"}`}
            >
              {p}
            </button>
          ))}
        </nav>
      )}
    </section>
  );
}

function QuestionForm({ productId, onDone }: { productId: string; onDone: () => void }) {
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [secret, setSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) return setErr("제목을 2자 이상 입력해 주세요.");
    if (content.trim().length < 5) return setErr("내용을 5자 이상 입력해 주세요.");
    setBusy(true);
    setErr("");
    try {
      await api(`/api/products/${productId}/questions`, { body: { title: title.trim(), content: content.trim(), secret } });
      onDone();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "등록하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="mb-5 space-y-2.5 rounded-2xl border border-line p-4">
      <input className={inputCls} placeholder="제목 (2–60자)" maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} aria-label="문의 제목" />
      <textarea
        className={`${inputCls} h-28 resize-none py-2.5 leading-6`}
        placeholder="문의 내용 (5–1000자). 주문·배송 관련 개인정보는 적지 마세요."
        maxLength={1000}
        value={content}
        onChange={(e) => setContent(e.target.value)}
        aria-label="문의 내용"
      />
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-1.5 text-[13px] text-sub">
          <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} className="h-4 w-4 accent-ink" />
          비밀글로 문의
        </label>
        <button type="submit" disabled={busy} className="inline-flex h-10 items-center rounded-lg bg-ink px-4 text-[13px] font-bold text-white disabled:bg-[#c8c8c8]">
          {busy ? "등록 중…" : "등록"}
        </button>
      </div>
      {err && <p role="alert" className="text-[12px] text-[#e5484d]">{err}</p>}
    </form>
  );
}
