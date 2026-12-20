import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard } from "@/components/admin/AdminBrand";
import { AdminResetForm } from "@/components/admin/LoginForm";
import { PASSWORD_MIN_LENGTH } from "@/lib/server/password";

// 주소에 토큰이 실리므로 다른 사이트로 나갈 때 주소를 알리지 않는다
export const metadata: Metadata = { title: "비밀번호 재설정", referrer: "no-referrer" };

export default function AdminResetPage() {
  return (
    <AuthCard title="비밀번호 재설정" desc="새로 쓸 비밀번호를 정해 주세요.">
      <Suspense
        fallback={
          <p role="status" className="py-6 text-center text-[13px] text-sub">
            링크를 확인하고 있습니다…
          </p>
        }
      >
        <AdminResetForm minLength={PASSWORD_MIN_LENGTH} />
      </Suspense>
    </AuthCard>
  );
}
