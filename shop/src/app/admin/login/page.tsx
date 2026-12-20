import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { AuthCard } from "@/components/admin/AdminBrand";
import { LoginForm } from "@/components/admin/LoginForm";
import { getAdmin } from "@/lib/server/admin/auth";
import { hasAnyAdmin } from "@/lib/server/admin/setup";

export const metadata: Metadata = { title: "로그인" };

export default function AdminLoginPage() {
  return (
    <AuthCard title="관리자 로그인">
      <LoginForm />
      <Suspense fallback={null}>
        <Gate />
      </Suspense>
    </AuthCard>
  );
}

/** 관리자 계정이 아직 없으면 설치 화면으로, 이미 로그인했으면 관리자 홈으로 보낸다 */
async function Gate() {
  await connection();
  if (!(await hasAnyAdmin())) redirect("/admin/setup");
  if (await getAdmin()) redirect("/admin");
  return null;
}
