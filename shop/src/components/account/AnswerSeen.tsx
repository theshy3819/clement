"use client";

// 문의 답변 '읽음' 처리와 '새 답변' 표시.
// - MarkAnswersSeen: 마이페이지 문의 목록에 답변이 보이면 서버에 읽었다고 알린다 (화면의 '새 답변' 표시는 이번 방문 동안 그대로 둔다).
// - NewAnswerDot: 헤더·하단 탭의 마이페이지 아이콘에 찍는 점. 로그인 확인(/api/me)에 같이 실려 오는 수를 쓴다.
import { useEffect, useState } from "react";
import { api, fetchMe, onAuthChanged } from "@/lib/client/api";

const SEEN_EVENT = "answers:seen";

export function MarkAnswersSeen({ kind, ids }: { kind: "inquiries" | "questions"; ids: number[] }) {
  const key = ids.join(",");
  useEffect(() => {
    if (!key) return;
    api("/api/me/answers/seen", { body: { kind, ids: key.split(",").map(Number) } })
      .then(() => window.dispatchEvent(new Event(SEEN_EVENT)))
      .catch(() => {
        // 실패하면 다음에 목록을 열 때 다시 보낸다
      });
  }, [kind, key]);
  return null;
}

export function NewAnswerDot({ className = "" }: { className?: string }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    const load = () => fetchMe().then((m) => alive && setOn((m?.newAnswers ?? 0) > 0));
    load();
    const off = onAuthChanged(load);
    window.addEventListener(SEEN_EVENT, load);
    return () => {
      alive = false;
      off();
      window.removeEventListener(SEEN_EVENT, load);
    };
  }, []);
  if (!on) return null;
  return (
    <span className={`h-2 w-2 rounded-full bg-brand ${className}`}>
      <span className="sr-only">새 답변이 있습니다</span>
    </span>
  );
}
