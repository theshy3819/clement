import { NOTICE_DEFAULT_WARRANTY, noticeTemplateOfKind, type ProductNotice } from "@/lib/product-notice";
import { getSettings } from "@/lib/server/settings";

/**
 * 상품정보제공고시 표 (상품 상세 아래). 항목은 그 상품 종류에 연결된 고시 틀을 따른다 (쇼핑몰 설정 > 상품 종류).
 * 비운 항목은 '상세페이지 참조', 품질보증기준·A/S 는 쇼핑몰 기본 문구로 채운다.
 */
export async function ProductNoticeTable({ kind, notice }: { kind: string; notice: ProductNotice }) {
  const settings = await getSettings();
  const { fields } = noticeTemplateOfKind(settings.productKinds, kind);
  const contact = [settings.company.name, settings.company.tel].filter(Boolean).join(" ");
  const fallback = (key: string) => (key === "warranty" ? NOTICE_DEFAULT_WARRANTY : key === "asContact" && contact ? contact : "상세페이지 참조");
  return (
    <section aria-labelledby="product-notice-title" className="mt-14 border-t border-line pt-8 lg:mt-20">
      <h2 id="product-notice-title" className="mb-4 text-[16px] font-bold text-ink">
        상품정보제공고시
      </h2>
      <dl className="mx-auto max-w-[860px] border-t border-line text-[13px] leading-6">
        {fields.map(([key, label]) => (
          <div key={key} className="grid border-b border-line sm:grid-cols-[220px_1fr]">
            <dt className="bg-[#fafafa] px-4 py-2 font-semibold text-ink sm:py-3">{label}</dt>
            <dd className="whitespace-pre-line break-words px-4 py-2 text-sub sm:py-3">{notice[key]?.trim() || fallback(key)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
