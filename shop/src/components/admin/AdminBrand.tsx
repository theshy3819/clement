import type { ReactNode } from "react";
import { getSettings } from "@/lib/server/settings";

/** 관리자 화면에 보이는 쇼핑몰 로고: 올린 로고 이미지, 없으면 글자 로고(없으면 쇼핑몰 이름) */
export async function AdminBrand({ size = "md" }: { size?: "md" | "lg" }) {
  const { shopName, branding } = await getSettings();
  const text = branding.logoText || shopName;
  if (branding.logoUrl) {
    return (
      // 로고는 저장소 주소가 여러 종류이고 크기도 제각각이라 그대로 싣는다
      // eslint-disable-next-line @next/next/no-img-element
      <img src={branding.logoUrl} alt={text} className={`${size === "lg" ? "max-h-10" : "max-h-7"} w-auto max-w-[160px] object-contain`} />
    );
  }
  return (
    <span className={`block max-w-full truncate font-extrabold leading-tight text-logo ${branding.logoFont === "serif" ? "font-serif" : ""} ${size === "lg" ? "text-[24px]" : "text-[18px]"}`}>
      {text}
    </span>
  );
}

/** 로그인·비밀번호 찾기·설치 화면의 가운데 상자 */
export function AuthCard({ title, desc, children, footer }: { title: string; desc?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="rounded-2xl border border-line bg-white p-6 shadow-[0_8px_30px_rgba(0,0,0,0.04)] sm:p-8">
          <AdminBrand size="lg" />
          <h1 className="mt-4 text-[16px] font-bold text-ink">{title}</h1>
          {desc && <p className="mt-1 text-[13px] leading-5 text-sub">{desc}</p>}
          <div className="mt-6">{children}</div>
        </div>
        {footer && <div className="mt-4 text-center text-[12px] text-sub">{footer}</div>}
      </div>
    </div>
  );
}
