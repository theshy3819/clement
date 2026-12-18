"use client";

import { useState } from "react";
import {
  ADMIN_MENUS,
  MENU_KEYS,
  type AdminMenu,
  type PermissionLevel,
  type Permissions,
} from "@/lib/admin-permissions";
import { api } from "@/lib/client/api";
import { adminBtn, adminInput, fmtDate } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";

export type StaffRow = {
  id: number;
  email: string;
  name: string;
  role: "owner" | "staff";
  permissions: Permissions;
  active: boolean;
  locked: boolean;
  lastLoginAt: string | null;
};

const LEVELS: [PermissionLevel | "none", string][] = [
  ["none", "없음"],
  ["read", "보기"],
  ["write", "관리"],
];

/** 메뉴별 없음/보기/관리 고르기 */
function PermissionEditor({
  value,
  onChange,
  disabled,
}: {
  value: Permissions;
  onChange: (p: Permissions) => void;
  disabled?: boolean;
}) {
  return (
    <table className="w-full text-[13px]">
      <thead className="text-left text-[12px] text-sub">
        <tr>
          <th className="py-2 pr-3 font-semibold">메뉴</th>
          <th className="py-2 font-semibold">권한</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {MENU_KEYS.map((k) => {
          const menu = ADMIN_MENUS[k];
          const cur = value[k] ?? "none";
          return (
            <tr key={k}>
              <td className="py-2.5 pr-3 align-top">
                <p className="font-semibold text-ink">{menu.label}</p>
                <p className="text-[12px] text-sub">{menu.desc}</p>
              </td>
              <td className="py-2.5 align-top">
                <div
                  role="radiogroup"
                  aria-label={`${menu.label} 권한`}
                  className="inline-flex overflow-hidden rounded-lg border border-line"
                >
                  {LEVELS.filter(
                    ([l]) =>
                      l === "none" ||
                      (menu.levels as readonly string[]).includes(l),
                  ).map(([l, label]) => (
                    <button
                      key={l}
                      type="button"
                      role="radio"
                      aria-checked={cur === l}
                      disabled={disabled}
                      onClick={() => {
                        const next = { ...value };
                        if (l === "none") delete next[k as AdminMenu];
                        else next[k as AdminMenu] = l;
                        onChange(next);
                      }}
                      className={`h-8 px-3 text-[12px] font-semibold ${cur === l ? "bg-ink text-white" : "bg-white text-sub hover:text-ink"} disabled:opacity-50`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

const summary = (p: Permissions) => {
  const keys = MENU_KEYS.filter((k) => p[k]);
  if (!keys.length) return "권한 없음";
  return keys
    .map((k) => `${ADMIN_MENUS[k].label}${p[k] === "write" ? "" : "(보기)"}`)
    .join(", ");
};

export function StaffManager({ rows }: { rows: StaffRow[] }) {
  const [creating, setCreating] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          className={adminBtn.primary}
          onClick={() => setCreating((v) => !v)}
          aria-expanded={creating}
        >
          {creating ? "닫기" : "직원 추가"}
        </button>
      </div>
      {creating && <CreateStaff onDone={() => setCreating(false)} />}
      <ul className="space-y-3">
        {rows.map((r) => (
          <StaffCard key={r.id} row={r} />
        ))}
      </ul>
    </div>
  );
}

function CreateStaff({ onDone }: { onDone: () => void }) {
  const { busy, error, run } = useAdminAction();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [perms, setPerms] = useState<Permissions>({ orders: "write" });
  return (
    <form
      className="space-y-4 rounded-xl border border-ink bg-white p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (
          await run(() =>
            api("/api/admin/staff", {
              body: { email, name, password, permissions: perms },
            }),
          )
        )
          onDone();
      }}
    >
      <h2 className="text-[14px] font-bold text-ink">직원 추가</h2>
      <div className="grid gap-2 sm:grid-cols-3">
        <input
          className={adminInput}
          placeholder="이메일 (로그인 아이디)"
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-label="이메일"
          autoComplete="off"
        />
        <input
          className={adminInput}
          placeholder="이름"
          required
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="이름"
        />
        <input
          className={adminInput}
          placeholder="처음 비밀번호 (10자 이상)"
          type="password"
          required
          minLength={10}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-label="처음 비밀번호"
          autoComplete="new-password"
        />
      </div>
      <p className="text-[12px] text-sub">
        처음 비밀번호는 직원에게 따로 전하고, 직원이 로그인한 뒤 &apos;내
        계정&apos;에서 바꾸게 해 주세요.
      </p>
      <PermissionEditor value={perms} onChange={setPerms} />
      <ErrorNote error={error} />
      <button className={adminBtn.brand} disabled={busy}>
        {busy ? "만드는 중…" : "직원 만들기"}
      </button>
    </form>
  );
}

function StaffCard({ row }: { row: StaffRow }) {
  const { busy, error, run } = useAdminAction();
  const [editing, setEditing] = useState(false);
  const [perms, setPerms] = useState<Permissions>(row.permissions);
  const [resetting, setResetting] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const patch = (body: Record<string, unknown>) =>
    run(() => api(`/api/admin/staff/${row.id}`, { method: "PATCH", body }));
  const isOwner = row.role === "owner";

  return (
    <li
      className={`rounded-xl border border-line bg-white p-5 ${row.active ? "" : "opacity-70"}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[14px] font-bold text-ink">
            {row.name}
            <span
              className={`ml-2 rounded px-1.5 py-0.5 text-[11px] ${isOwner ? "bg-brand/10 text-brand" : "bg-[#f2f2f2] text-sub"}`}
            >
              {isOwner ? "대표" : "직원"}
            </span>
            {!row.active && (
              <span className="ml-1.5 rounded bg-[#fff0f0] px-1.5 py-0.5 text-[11px] text-[#d93036]">
                사용 중지
              </span>
            )}
            {row.locked && (
              <span className="ml-1.5 rounded bg-[#fff0f0] px-1.5 py-0.5 text-[11px] text-[#d93036]">
                로그인 잠김
              </span>
            )}
          </p>
          <p className="mt-0.5 text-[12px] text-sub">
            {row.email} · 최근 로그인{" "}
            {row.lastLoginAt ? fmtDate(row.lastLoginAt) : "-"}
          </p>
          <p className="mt-1.5 text-[12px] text-ink">
            {isOwner ? "모든 메뉴 관리" : summary(row.permissions)}
          </p>
        </div>
        {!isOwner && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              className={adminBtn.small}
              disabled={busy}
              onClick={() => setEditing((v) => !v)}
            >
              {editing ? "권한 닫기" : "권한 바꾸기"}
            </button>
            <button
              type="button"
              className={adminBtn.small}
              disabled={busy}
              onClick={() => setResetting((v) => !v)}
            >
              비밀번호 재설정
            </button>
            {row.locked && (
              <button
                type="button"
                className={adminBtn.small}
                disabled={busy}
                onClick={() => patch({ unlock: true })}
              >
                잠금 풀기
              </button>
            )}
            <button
              type="button"
              className={adminBtn.small}
              disabled={busy}
              onClick={() => {
                if (
                  row.active &&
                  !confirm(
                    `${row.name} 계정을 사용 중지할까요? 로그인해 있던 기기에서도 바로 로그아웃됩니다.`,
                  )
                )
                  return;
                patch({ active: !row.active });
              }}
            >
              {row.active ? "사용 중지" : "다시 사용"}
            </button>
          </div>
        )}
      </div>

      {editing && (
        <div className="mt-4 space-y-3 border-t border-line pt-4">
          <PermissionEditor value={perms} onChange={setPerms} disabled={busy} />
          <button
            type="button"
            className={adminBtn.primary}
            disabled={busy}
            onClick={async () => {
              const body = Object.fromEntries(
                MENU_KEYS.map((k) => [k, perms[k] ?? null]),
              );
              if (await patch({ permissions: body })) setEditing(false);
            }}
          >
            권한 저장
          </button>
        </div>
      )}

      {resetting && (
        <form
          className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await patch({ password: newPassword })) {
              setResetting(false);
              setNewPassword("");
            }
          }}
        >
          <input
            className={`${adminInput} max-w-[260px]`}
            type="password"
            minLength={10}
            required
            placeholder="새 비밀번호 (10자 이상)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            aria-label="새 비밀번호"
            autoComplete="new-password"
          />
          <button className={adminBtn.primary} disabled={busy}>
            재설정
          </button>
          <span className="text-[12px] text-sub">
            재설정하면 이 직원은 모든 기기에서 로그아웃됩니다.
          </span>
        </form>
      )}
      <div className="mt-2">
        <ErrorNote error={error} />
      </div>
    </li>
  );
}
