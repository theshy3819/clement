"use client";

import { useState } from "react";
import { api } from "@/lib/client/api";
import { adminBtn, adminInput, Card } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export function AccountForm({
  name: initialName,
  email,
}: {
  name: string;
  email: string;
}) {
  const nameAction = useAdminAction();
  const pwAction = useAdminAction();
  const [name, setName] = useState(initialName);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [done, setDone] = useState("");

  return (
    <div className="grid max-w-[720px] gap-5">
      <Card title="이름">
        <form
          className="flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setDone("");
            if (
              await nameAction.run(() =>
                api("/api/admin/account", { method: "PATCH", body: { name } }),
              )
            )
              setDone("이름을 바꿨습니다.");
          }}
        >
          <input
            className={`${adminInput} max-w-[260px]`}
            value={name}
            maxLength={40}
            required
            onChange={(e) => setName(e.target.value)}
            aria-label="이름"
          />
          <button
            className={adminBtn.primary}
            disabled={nameAction.busy || name.trim() === initialName}
          >
            저장
          </button>
        </form>
        <p className="mt-2 text-[12px] text-sub">
          로그인 이메일: {email} (이메일은 바꿀 수 없습니다)
        </p>
        <div className="mt-2">
          <ErrorNote error={nameAction.error} />
        </div>
      </Card>

      <Card title="비밀번호 바꾸기">
        <form
          className="grid max-w-[320px] gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            setDone("");
            if (next !== confirmPw)
              return pwAction.setError("새 비밀번호가 서로 다릅니다.");
            if (
              await pwAction.run(() =>
                api("/api/admin/account", {
                  method: "PATCH",
                  body: { currentPassword: current, newPassword: next },
                }),
              )
            ) {
              setCurrent("");
              setNext("");
              setConfirmPw("");
              setDone(
                "비밀번호를 바꿨습니다. 다른 기기의 로그인은 끊겼습니다.",
              );
            }
          }}
        >
          <input
            className={adminInput}
            type="password"
            required
            placeholder="지금 비밀번호"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            aria-label="지금 비밀번호"
            autoComplete="current-password"
          />
          <input
            className={adminInput}
            type="password"
            required
            minLength={10}
            placeholder="새 비밀번호 (10자 이상)"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            aria-label="새 비밀번호"
            autoComplete="new-password"
          />
          <input
            className={adminInput}
            type="password"
            required
            minLength={10}
            placeholder="새 비밀번호 확인"
            value={confirmPw}
            onChange={(e) => setConfirmPw(e.target.value)}
            aria-label="새 비밀번호 확인"
            autoComplete="new-password"
          />
          <button className={adminBtn.primary} disabled={pwAction.busy}>
            비밀번호 바꾸기
          </button>
          <ErrorNote error={pwAction.error} />
        </form>
      </Card>
      {done && (
        <p
          role="status"
          className="rounded-lg bg-[#effaf2] px-4 py-2.5 text-[13px] text-[#1a7f37]"
        >
          {done}
        </p>
      )}
    </div>
  );
}
