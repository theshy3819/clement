import Link from "next/link";
import { links } from "@/lib/links";

type Item = { id: number; question: string; answer: string };

/** 메인 화면 '자주 묻는 질문' (관리자 > FAQ 관리에서 '메인 화면에도 보이기'를 켠 질문). 없으면 구역을 그리지 않는다 */
export function Faq({ items }: { items: Item[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="home-faq" className="bg-[#f8f8fa] px-4 py-10 lg:px-14 lg:py-14">
      <div className="mb-6 text-center">
        <p className="text-[12px] font-bold tracking-[0.2em] text-brand" aria-hidden>
          FAQ
        </p>
        <h2 id="home-faq" className="mt-1 scroll-mt-28 text-[22px] font-bold text-ink">
          자주 묻는 질문
        </h2>
      </div>
      <FaqList items={items} />
      <p className="mt-5 text-center">
        <Link href={links.faq} className="text-[13px] font-semibold text-sub underline-offset-2 hover:text-ink hover:underline">
          자주 묻는 질문 전체 보기 <span aria-hidden>→</span>
        </Link>
      </p>
    </section>
  );
}

/** 질문을 누르면 답이 펼쳐지는 목록 (/faq 화면도 쓴다) */
export function FaqList({ items }: { items: Item[] }) {
  return (
    <div className="mx-auto max-w-[760px] divide-y divide-line border-y border-line bg-white">
      {items.map((f) => (
        <details key={f.id} className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-4 text-[14px] font-semibold text-ink lg:px-5 [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className="mr-2 text-brand" aria-hidden>
                Q.
              </span>
              {f.question}
            </span>
            <span aria-hidden className="text-[18px] leading-none text-sub transition-transform group-open:rotate-45">
              +
            </span>
          </summary>
          <p className="whitespace-pre-line break-words px-4 pb-5 text-[13px] leading-6 text-sub lg:px-5">{f.answer}</p>
        </details>
      ))}
    </div>
  );
}
