"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, fetchMe, notifyAuthChanged, onAuthChanged, type Me } from "@/lib/client/api";

/** 로그인 상태에 따라 '로그인/회원가입' 또는 '○○님 · 마이페이지 · 로그아웃' 을 보여준다 */
export function AccountLinks({ className = "", linkClassName = "" }: { className?: string; linkClassName?: string }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [leaving, setLeaving] = useState(false);
  const router = useRouter();

  async function logout() {
    setLeaving(true);
    await api("/api/auth/logout", { method: "POST" }).catch(() => null);
    notifyAuthChanged();
    // 회원 전용 화면에 있었다면 첫 화면으로
    if (window.location.pathname.startsWith("/mypage")) router.replace("/");
    router.refresh();
    setLeaving(false);
  }

  useEffect(() => {
    let alive = true;
    const load = () => fetchMe().then((m) => alive && setMe(m));
    load();
    const off = onAuthChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, []);

  // 확인 전에는 자리만 잡아 깜빡임을 줄인다
  if (me === undefined) return <span className={`${className} inline-block w-[92px]`} aria-hidden />;

  return me ? (
    <span className={`inline-flex items-center whitespace-nowrap ${className}`}>
      <Link href="/mypage" className={linkClassName}>
        <b className="text-ink">{me.name}</b>님 · 마이페이지
      </Link>
      <span className="mx-2 text-[#ccc]" aria-hidden>|</span>
      <button type="button" onClick={logout} disabled={leaving} className={`hover:text-ink ${linkClassName}`}>
        로그아웃
      </button>
    </span>
  ) : (
    <span className={className}>
      <Link href="/login" className={`font-bold text-brand ${linkClassName}`}>
        로그인
      </Link>
      <span className="mx-1 text-[#ccc]">/</span>
      <Link href="/join" className={`font-bold text-brand ${linkClassName}`}>
        회원가입
      </Link>
    </span>
  );
}
