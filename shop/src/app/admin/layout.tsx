import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getSettings } from "@/lib/server/settings";

export async function generateMetadata(): Promise<Metadata> {
  const { shopName } = await getSettings();
  return {
    title: { default: `${shopName} 관리자`, template: `%s | ${shopName} 관리자` },
    robots: { index: false, follow: false },
  };
}

export default function AdminRootLayout({ children }: { children: ReactNode }) {
  return <div className="min-h-dvh bg-[#f7f7f9]">{children}</div>;
}
