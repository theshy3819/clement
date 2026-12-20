import Link from "next/link";

const tabs = [
  { href: "/admin/settings", label: "기본 설정" },
  { href: "/admin/settings/shipping", label: "도서산간 배송비" },
];

export function SettingsTabs({ active }: { active: string }) {
  return (
    <div className="mb-5 flex gap-1.5">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          className={`rounded-full border px-3.5 py-1.5 text-[13px] ${
            active === t.href ? "border-ink bg-ink font-bold text-white" : "border-line bg-white text-sub hover:border-ink hover:text-ink"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
