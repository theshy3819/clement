"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { api, ApiError } from "@/lib/client/api";
import { DetailBuilder } from "./DetailBuilder";
import Modal from "./Modal";
import { ProductPicker, type PickedProduct } from "./ProductPicker";
import { ImageListEditor } from "./ImageListEditor";
import { ThumbSlidesEditor } from "./ThumbSlidesEditor";
import { ProductPhraseField } from "./ProductPhraseField";
import { blockImages, isTemplateAsset, type DetailBlock } from "@/lib/detail-layout";
import { adminBtn, adminInput } from "./ui";
import type { Badge } from "@/lib/badges";
import { won } from "@/lib/format";
import { fromKstInput, toKstInput } from "@/lib/kst-input";
import { effectivePrice, periodSalePrice, type SaleType } from "@/lib/price-rules";
import {
  initOptionState,
  initSupplyState,
  OptionEditor,
  Seg,
  optionPayload,
  SupplyEditor,
  supplyPayload,
  type InitialSupply,
  type InitialVariant,
  type OptionState,
  type SupplyState,
} from "./OptionEditor";
import { NOTICE_DEFAULT_WARRANTY, noticeTemplateOfKind, type NoticeKey, type ProductNotice } from "@/lib/product-notice";
import { FieldShell } from "@/components/form-field";
import { isAnimatedImage, LARGE_UPLOAD_MAX_BYTES, listAnimationSrc, MAX_DETAIL_IMAGES, thumbSrc } from "@/lib/image";
import { uploadImage } from "@/lib/client/upload";
import { useUnsavedGuard } from "@/lib/client/useUnsavedGuard";
import { cleanKeywords, KEYWORD_COUNT_MAX, KEYWORDS_MAX, keywordsProblem, splitKeywords } from "@/lib/product-keywords";
import { MAX_RELATED } from "@/lib/product-relations";
import type { ShippingType } from "@/lib/shipping-calc";

/** 상품 종류 id (쇼핑몰 설정의 productKinds) */
type Kind = string;
/** 쇼핑몰 설정의 상품 종류 한 줄: 이름 · 상품정보제공고시 틀 · 사이즈 안내 틀 */
export type ProductKindOption = { id: string; label: string; notice?: string; sizeGuide?: string };
type Status = "active" | "hidden" | "soldout";

export type ProductFormValue = {
  id?: number;
  name: string;
  code?: string | null;
  brand?: string;
  /** 브랜드를 달리 부르는 말 · 그 밖의 검색어 (쉼표로 여러 개, 쇼핑몰 검색에만 쓰임) */
  brandKeywords?: string;
  keywords?: string;
  videoUrl?: string;
  kind: Kind;
  categoryId: string;
  price: number;
  salePrice: number | null;
  description: string;
  images: string[];
  /** 전환 썸네일 (2~5장, 없으면 []) */
  thumbSlides: string[];
  detailImages: string[];
  /** 상세페이지 빌더 블록 */
  detailLayout?: DetailBlock[];
  showDetailTop: boolean;
  showDetailBottom: boolean;
  tone: string;
  badges: Badge[];
  notice?: ProductNotice;
  status: Status;
  sort: number;
  extraCategoryIds: string[];
  saleType: SaleType;
  saleValue: number;
  saleStart: string | null;
  saleEnd: string | null;
  benefitExcluded: boolean;
  /** 판매 조건: 한 번에 살 수 있는 최소·최대 수량 (최대 0 = 제한 없음) · 쿠폰 사용 제외 · 가격 문의 상품 */
  minQty?: number;
  maxQty?: number;
  couponExcluded?: boolean;
  priceInquiry?: boolean;
  /** 상품별 배송비 (lib/shipping-calc.ts) */
  shippingType?: ShippingType;
  shippingExtra?: number;
  optionSubjects: string[];
  variants: InitialVariant[];
  /** 지운 선택옵션 조합 (수정 화면). [모든 옵션 품목추가] 가 되살리지 않게 */
  removedOptions?: string[][];
  supplies: InitialSupply[];
  /** 지운 추가옵션 [추가옵션명, 항목] (수정 화면). [모든 추가옵션 품목추가] 가 되살리지 않게 */
  removedSupplies?: string[][];
  /** 관련상품 (보이는 순서대로) */
  related?: PickedProduct[];
};

/** 사진 올리기 안내에 쓰는 큰 파일 한도 (MB) */
const LARGE_MB = Math.round(LARGE_UPLOAD_MAX_BYTES / 1024 / 1024);
const MAX_IMAGES = 10;

/** 모든 상품 상세페이지의 처음·끝에 들어가는 공통 이미지 (관리자 > 상세 공통 이미지) */
type DetailBlocks = { top: string[]; bottom: string[] };

/**
 * 상품 등록·수정 폼.
 * 등록 화면은 다른 화면으로 가도 지워지지 않고 숨겨진 채 남는다 (cacheComponents 의 Activity: 입력 중이던 글을 지키려는 동작).
 * 그래서 등록에 성공한 폼이 그대로 남아, 다시 [상품 등록]을 열면 방금 등록한 내용과 '저장 중…' 버튼이 보였다.
 * 등록에 성공하면 key 를 바꿔 폼을 통째로 새로 만든다. 저장하지 않고 나갔다 돌아오면 쓰던 내용은 그대로 남는다.
 */
export function ProductForm(props: Omit<Parameters<typeof ProductFormBody>[0], "onCreated">) {
  const [round, setRound] = useState(0);
  return <ProductFormBody key={round} {...props} onCreated={() => setRound((n) => n + 1)} />;
}

function ProductFormBody({
  categories,
  detailBlocks,
  phrases,
  kinds,
  badgeOptions,
  initial,
  listHref = "/admin/products",
  onCreated,
}: {
  categories: { id: string; label: string }[];
  detailBlocks: DetailBlocks;
  /** 상품 문구 목록 (쇼핑몰 설정의 productPhrases) */
  phrases: string[];
  /** 상품 종류 목록 (쇼핑몰 설정의 productKinds). 하나뿐이면 고르는 칸을 숨긴다 */
  kinds: ProductKindOption[];
  /** 배지 목록 (쇼핑몰 설정의 badges) */
  badgeOptions: { id: string; label: string }[];
  initial?: ProductFormValue;
  /** 저장·삭제 뒤 돌아갈 상품 목록 주소. 목록에서 검색한 채로 들어왔으면 그 검색 조건이 붙어 있다 */
  listHref?: string;
  /** 새 상품 등록에 성공했을 때 (폼을 비우는 데 쓴다) */
  onCreated?: () => void;
}) {
  const router = useRouter();
  const editing = initial?.id != null;
  const [name, setName] = useState(initial?.name ?? "");
  const [code, setCode] = useState(initial?.code ?? "");
  const [brand, setBrand] = useState(initial?.brand ?? "");
  const [brandKeywords, setBrandKeywords] = useState(initial?.brandKeywords ?? "");
  const [keywords, setKeywords] = useState(initial?.keywords ?? "");
  const [related, setRelated] = useState<PickedProduct[]>(initial?.related ?? []);
  const [videoUrl, setVideoUrl] = useState(initial?.videoUrl ?? "");
  const [notice, setNotice] = useState<ProductNotice>(initial?.notice ?? {});
  const [kind, setKind] = useState<Kind>(initial?.kind ?? kinds[0]?.id ?? "general");
  // 설정에서 지운 종류로 등록된 상품이면 그 값도 목록에 보여 준다 (저장할 때 말없이 다른 종류로 바뀌지 않게)
  const kindOptions = kinds.some((k) => k.id === kind) ? kinds : [...kinds, { id: kind, label: `${kind} (지운 종류)` }];
  const noticeFields = noticeTemplateOfKind(kinds, kind).fields;
  // 사이즈 안내 틀: 이 상품 종류에 연결된 것을 먼저, 그 뒤에 다른 종류에 연결된 것. 하나도 없으면 빌더에 실측 사이즈 탭이 나오지 않는다
  const sizeGuides = [...new Set([kinds.find((k) => k.id === kind)?.sizeGuide, ...kinds.map((k) => k.sizeGuide)].filter((v): v is string => !!v))];
  const [categoryId, setCategoryId] = useState(initial?.categoryId ?? "");
  const [price, setPrice] = useState(initial ? String(initial.price) : "");
  const [salePrice, setSalePrice] = useState(initial?.salePrice != null ? String(initial.salePrice) : "");
  // 할인율 칸. 할인율을 넣으면 할인가를 계산해 채우고, 할인가를 직접 넣으면 할인율을 거꾸로 계산해 보여 준다.
  const [salePct, setSalePct] = useState(() => pctFromSalePrice(initial ? String(initial.price) : "", initial?.salePrice != null ? String(initial.salePrice) : ""));
  // 마지막으로 손댄 쪽이 할인율이면 true: 정가를 바꿀 때 할인율을 지키고 할인가를 다시 계산한다.
  const [pctDriven, setPctDriven] = useState(false);

  function changePrice(v: string) {
    setPrice(v);
    if (pctDriven && salePct) setSalePrice(salePriceFromPct(v, salePct));
    else setSalePct(pctFromSalePrice(v, salePrice));
  }
  function changeSalePct(raw: string) {
    const digits = raw.replace(/\D/g, "").slice(0, 2); // 1 ~ 99 %
    const v = digits ? String(Number(digits)) : "";
    setSalePct(v);
    setPctDriven(true);
    setSalePrice(salePriceFromPct(price, v));
  }
  function changeSalePrice(v: string) {
    setSalePrice(v);
    setPctDriven(false);
    setSalePct(pctFromSalePrice(price, v));
  }
  const [description, setDescription] = useState(initial?.description ?? "");
  const [images, setImages] = useState<string[]>(initial?.images ?? []);
  const [thumbSlides, setThumbSlides] = useState<string[]>(initial?.thumbSlides ?? []);
  const [detailImages, setDetailImages] = useState<string[]>(initial?.detailImages ?? []);
  const [detailLayout, setDetailLayout] = useState<DetailBlock[]>(initial?.detailLayout ?? []);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderApplied, setBuilderApplied] = useState(false);
  /** 확인창: 상품 삭제 · 빌더 그만 쓰기 */
  const [ask, setAsk] = useState<"remove" | "dropBuilder" | null>(null);
  // 새 상품은 공통 이미지를 넣은 상태로 시작한다
  const [showDetailTop, setShowDetailTop] = useState(initial?.showDetailTop ?? true);
  const [showDetailBottom, setShowDetailBottom] = useState(initial?.showDetailBottom ?? true);
  const [tone, setTone] = useState(initial?.tone ?? "#EEEEEE");
  const [badges, setBadges] = useState<Badge[]>(initial?.badges ?? []);
  const [status, setStatus] = useState<Status>(initial?.status ?? "active");
  const [sort, setSort] = useState(String(initial?.sort ?? 0));
  const [extraCategoryIds, setExtraCategoryIds] = useState<string[]>(initial?.extraCategoryIds ?? []);
  const [saleType, setSaleType] = useState<SaleType>(initial?.saleType ?? "none");
  const [saleValue, setSaleValue] = useState(initial?.saleValue ? String(initial.saleValue) : "");
  const [saleStart, setSaleStart] = useState(toKstInput(initial?.saleStart));
  const [saleEnd, setSaleEnd] = useState(toKstInput(initial?.saleEnd));
  const [benefitExcluded, setBenefitExcluded] = useState(initial?.benefitExcluded ?? false);
  const [minQty, setMinQty] = useState(String(initial?.minQty ?? 1));
  const [maxQty, setMaxQty] = useState(initial?.maxQty ? String(initial.maxQty) : "");
  const [couponExcluded, setCouponExcluded] = useState(initial?.couponExcluded ?? false);
  const [priceInquiry, setPriceInquiry] = useState(initial?.priceInquiry ?? false);
  const [shippingType, setShippingType] = useState<ShippingType>(initial?.shippingType ?? "default");
  const [shippingExtra, setShippingExtra] = useState(initial?.shippingExtra ? String(initial.shippingExtra) : "");
  const [options, setOptions] = useState<OptionState>(() => initOptionState(initial?.optionSubjects ?? [], initial?.variants ?? [], initial?.removedOptions));
  const [supplies, setSupplies] = useState<SupplyState>(() => initSupplyState(initial?.supplies ?? [], initial?.removedSupplies));
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setError(null);
    try {
      for (const file of Array.from(files).slice(0, MAX_IMAGES - images.length)) {
        const url = await uploadImage(file, "/api/admin/uploads");
        setImages((cur) => [...cur, url]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "이미지를 올리지 못했습니다.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  /** 저장할 값 (옵션은 따로: 검사에서 걸리면 오류 글자가 온다) */
  const fields = useMemo(
    () => ({
      name,
      code: code.trim() || null,
      brand: brand.trim(),
      brandKeywords,
      keywords,
      videoUrl: videoUrl.trim(),
      kind,
      categoryId,
      price: Number(price || 0),
      salePrice: salePrice.trim() ? Number(salePrice) : null,
      description,
      imageUrl: images[0] ?? null,
      images,
      thumbSlides,
      detailImages,
      detailLayout,
      showDetailTop,
      showDetailBottom,
      tone,
      badges,
      notice,
      status,
      sort: Number(sort || 0),
      extraCategoryIds: extraCategoryIds.filter((c) => c !== categoryId),
      relatedIds: related.map((r) => r.id),
      saleType,
      saleValue: saleType === "none" ? 0 : Number(saleValue || 0),
      saleStart: saleType === "none" ? null : fromKstInput(saleStart),
      saleEnd: saleType === "none" ? null : fromKstInput(saleEnd),
      benefitExcluded,
      minQty: Math.max(1, Number(minQty || 1)),
      maxQty: Number(maxQty || 0),
      couponExcluded,
      priceInquiry,
      shippingType,
      shippingExtra: shippingType === "extra" ? Number(shippingExtra || 0) : 0,
    }),
    // prettier-ignore
    [name, code, brand, brandKeywords, keywords, videoUrl, kind, categoryId, price, salePrice, description, images, thumbSlides, detailImages, detailLayout, showDetailTop, showDetailBottom, tone, badges, notice, status, sort, extraCategoryIds, related, saleType, saleValue, saleStart, saleEnd, benefitExcluded, minQty, maxQty, couponExcluded, priceInquiry, shippingType, shippingExtra],
  );
  // 화면을 연 뒤 바뀐 것이 있는지: 저장할 값과 옵션 편집 상태를 글자로 바꿔 처음 값과 견준다
  const snapshot = useMemo(() => JSON.stringify([fields, options, supplies]), [fields, options, supplies]);
  const [opened] = useState(snapshot);
  /** 저장·삭제에 성공해 목록으로 가는 중 (떠날 때 묻지 않는다) */
  const [done, setDone] = useState(false);
  const dirty = !done && snapshot !== opened;
  useUnsavedGuard(dirty);

  async function save() {
    setError(null);
    const opt = optionPayload(options);
    const sup = supplyPayload(supplies);
    if (typeof opt === "string" || typeof sup === "string") {
      setError(typeof opt === "string" ? opt : (sup as string));
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    setSaving(true);
    const body = { ...fields, ...opt, supplies: sup };
    try {
      if (editing) {
        await api(`/api/admin/products/${initial!.id}`, { method: "PUT", body });
      } else {
        await api("/api/admin/products", { body });
        onCreated?.();
      }
      setDone(true);
      router.push(listHref);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  async function remove() {
    setAsk(null);
    setSaving(true);
    try {
      await api(`/api/admin/products/${initial!.id}`, { method: "DELETE" });
      setDone(true);
      router.push(listHref);
      router.refresh();
    } catch (e) {
      setError(errorMessage(e));
      setSaving(false);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  const builderPhotos = detailLayout.reduce((n, b) => n + blockImages(b).length, 0);
  const submitLabel = saving ? "저장 중…" : editing ? "변경 내용 저장" : "상품 등록";

  const priceFields = {
    price: Number(price || 0),
    salePrice: salePrice.trim() ? Number(salePrice) : null,
    saleType,
    saleValue: Number(saleValue || 0),
    saleStart: fromKstInput(saleStart),
    saleEnd: fromKstInput(saleEnd),
  };
  const periodPrice = saleType !== "none" && Number(saleValue) > 0 ? periodSalePrice(priceFields) : null;
  const sellingNow = effectivePrice(priceFields);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
      // 좁은 화면에서는 저장 버튼 줄이 아래에 붙어 있어 그만큼 비워 둔다
      className="grid gap-5 pb-24 xl:grid-cols-[1fr_340px] xl:pb-0"
    >
      <div className="min-w-0 space-y-5">
        {error && (
          <p role="alert" className="rounded-lg border border-[#f3c4c6] bg-[#fff5f5] px-4 py-3 text-[13px] text-[#d93036]">
            {error}
          </p>
        )}

        <Section title="기본 정보">
          <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
            <Label text="상품명" required>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required className={adminInput} />
            </Label>
            <Label text="자체 상품코드">
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[\s,|]/g, ""))}
                maxLength={40}
                placeholder="선택 (엑셀 수정용)"
                className={adminInput}
              />
            </Label>
          </div>
          <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
            <Label text="브랜드">
              <input value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={60} placeholder="선택 (브랜드 모아보기)" className={adminInput} />
            </Label>
            <KeywordsField
              label="브랜드 검색어"
              value={brandKeywords}
              onChange={setBrandKeywords}
              placeholder="브랜드를 달리 부르는 말, 쉼표로 여러 개 (예: 우리브랜드,ourbrand)"
              hint="이 상품 브랜드의 다른 표기만 넣으세요. 고객 화면에는 보이지 않고 검색에만 쓰입니다."
            />
          </div>
          <Label text="동영상 주소">
            <input
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              maxLength={300}
              placeholder="유튜브·비메오·인스타그램 주소 (상세 설명 위에 들어갑니다)"
              className={adminInput}
            />
          </Label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Label text="카테고리" required>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required className={adminInput}>
                <option value="">선택하세요</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Label>
            {/* 종류가 하나뿐인 상점에는 고를 것이 없다 */}
            {kindOptions.length > 1 && (
              <Label text="상품 종류">
                <select value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={adminInput}>
                  {kindOptions.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </Label>
            )}
          </div>
          <ExtraCategories categories={categories} primary={categoryId} value={extraCategoryIds} onChange={setExtraCategoryIds} />
          <div>
            <div className="grid gap-4 sm:grid-cols-[1fr_130px_1fr]">
              <Label text="정가 (원)" required>
                <input value={price} onChange={(e) => changePrice(e.target.value.replace(/\D/g, ""))} inputMode="numeric" required className={adminInput} />
              </Label>
              <Label text="할인율 (%)">
                <input value={salePct} onChange={(e) => changeSalePct(e.target.value)} inputMode="numeric" placeholder="예: 20" className={adminInput} />
              </Label>
              <Label text="할인가 (원)">
                <input
                  value={salePrice}
                  onChange={(e) => changeSalePrice(e.target.value.replace(/\D/g, ""))}
                  inputMode="numeric"
                  placeholder="할인하지 않으면 비워 두세요"
                  className={adminInput}
                />
              </Label>
            </div>
            <p className="mt-1.5 text-[12px] text-sub">
              {Number(price) > 0 && Number(salePrice) > 0 && Number(salePrice) < Number(price) ? (
                <>
                  정가 {won(Number(price))}에서 <b className="text-ink">{won(Number(price) - Number(salePrice))}</b> 할인 → 할인가 <b className="text-ink">{won(Number(salePrice))}</b>
                </>
              ) : salePct && !Number(price) ? (
                "정가를 넣으면 할인가가 계산됩니다."
              ) : (
                "할인율을 넣으면 할인가가 자동으로 계산됩니다. 할인가를 직접 넣어도 됩니다."
              )}
            </p>
          </div>
          <div className="rounded-lg border border-line p-4">
            <p className="text-[13px] font-semibold text-ink">기간 할인</p>
            <p className="mt-0.5 text-[12px] text-sub">
              기간 중에는 정가에서 깎은 값으로 팔고, 기간 밖에는 위의 할인가(없으면 정가)로 팝니다. 시작만 넣으면 끝없이, 끝만 넣으면 지금부터 적용됩니다.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-[150px_140px_1fr_1fr]">
              <select aria-label="기간 할인 방식" value={saleType} onChange={(e) => setSaleType(e.target.value as SaleType)} className={adminInput}>
                <option value="none">할인 안 함</option>
                <option value="percent">정률 (%)</option>
                <option value="amount">정액 (원)</option>
              </select>
              {saleType !== "none" && (
                <>
                  <input
                    aria-label={saleType === "percent" ? "할인율 (%)" : "할인 금액 (원)"}
                    value={saleValue}
                    onChange={(e) => setSaleValue(e.target.value.replace(/\D/g, ""))}
                    inputMode="numeric"
                    placeholder={saleType === "percent" ? "예: 20 (%)" : "예: 30000 (원)"}
                    className={adminInput}
                  />
                  <input aria-label="기간 할인 시작" type="datetime-local" value={saleStart} onChange={(e) => setSaleStart(e.target.value)} className={adminInput} />
                  <input aria-label="기간 할인 종료" type="datetime-local" value={saleEnd} onChange={(e) => setSaleEnd(e.target.value)} className={adminInput} />
                </>
              )}
            </div>
            {periodPrice != null && Number(price) > 0 && (
              <p className="mt-2 text-[12px] text-ink">
                기간 중 판매가 <b>{won(periodPrice)}</b> · 지금 판매가 <b>{won(sellingNow)}</b>
                {sellingNow === periodPrice ? " (기간 할인 중)" : " (기간 밖)"}
              </p>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-4">
              <p className="text-[13px] font-semibold text-ink">고객 혜택 할인</p>
              <Seg label="고객 혜택 할인" value={!benefitExcluded} onChange={(on) => setBenefitExcluded(!on)} options={[[true, "적용"], [false, "적용 안 함"]]} small />
              <p className="w-full text-[12px] text-sub">
                {benefitExcluded
                  ? "이 상품은 고객 혜택 대상(전체 상품·분류·특정 상품)이어도 혜택 할인을 받지 않고, 위에서 정한 값(기간 할인 · 할인가 · 정가)으로만 팝니다."
                  : "고객 혜택 대상이면 혜택가와 위에서 정한 값 중 더 싼 쪽으로 팝니다. 겹쳐서 깎지는 않습니다."}
              </p>
            </div>
          </div>
          <ProductPhraseField value={description} onChange={setDescription} initialPhrases={phrases} />
          <KeywordsField
            label="검색 키워드"
            value={keywords}
            onChange={setKeywords}
            placeholder="예: 선물, 데일리, 집들이"
            hint={`쉼표로 구분 (${KEYWORD_COUNT_MAX}개까지, 같은 말은 하나만 저장). 고객 화면에는 보이지 않고 검색에만 쓰입니다.`}
          />
        </Section>

        <Section title="판매 조건" desc="한 번에 살 수 있는 수량과 쿠폰·가격 문의 여부를 정합니다. 손대지 않으면 제한 없이 팝니다.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Label text="최소 구매 수량">
              <input aria-label="최소 구매 수량" value={minQty} onChange={(e) => setMinQty(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="1" className={adminInput} />
            </Label>
            <Label text="한 번에 살 수 있는 최대 수량">
              <input aria-label="최대 구매 수량" value={maxQty} onChange={(e) => setMaxQty(e.target.value.replace(/\D/g, "").slice(0, 4))} inputMode="numeric" placeholder="비워 두면 제한 없음" className={adminInput} />
            </Label>
          </div>
          <p className="text-[12px] text-sub">옵션이 여러 개인 상품은 고른 옵션의 수량을 모두 더해 따집니다. (예: 최대 5개면 빨강 3개 + 파랑 2개까지)</p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-4">
            <p className="text-[13px] font-semibold text-ink">쿠폰 사용</p>
            <Seg label="쿠폰 사용" value={!couponExcluded} onChange={(on) => setCouponExcluded(!on)} options={[[true, "사용 가능"], [false, "쿠폰 사용 제외"]]} small />
            <p className="w-full text-[12px] text-sub">
              {couponExcluded ? "이 상품 금액은 쿠폰 할인에서 빠집니다. 쿠폰의 최소 주문 금액을 따질 때도 세지 않습니다." : "쿠폰 조건에 맞으면 이 상품에도 쿠폰 할인이 적용됩니다."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line pt-4">
            <p className="text-[13px] font-semibold text-ink">가격 문의 상품</p>
            <Seg label="가격 문의 상품" value={priceInquiry} onChange={setPriceInquiry} options={[[true, "가격 문의 (주문 불가)"], [false, "일반 판매"]]} small />
            <p className="w-full text-[12px] text-sub">
              {priceInquiry
                ? "쇼핑몰에 가격 대신 '가격 문의'라고 보이고, 장바구니·구매 버튼 대신 상품 문의로 가는 버튼이 나옵니다. 주문은 받을 수 없습니다."
                : "가격을 보여 주고 바로 주문을 받습니다."}
            </p>
          </div>
        </Section>

        <Section title="배송비" desc="이 상품에만 다른 배송비를 적용할 수 있습니다. 기본 배송비와 무료배송 기준은 [설정]에서 정합니다.">
          <div className="flex flex-wrap items-center gap-3">
            <Seg
              label="배송비 방식"
              value={shippingType}
              onChange={setShippingType}
              options={[
                ["default", "기본 배송비 따름"],
                ["free", "무료배송"],
                ["extra", "개별 배송비 추가"],
              ]}
            />
            {shippingType === "extra" && (
              <span className="flex items-center gap-2">
                <input
                  aria-label="개별 배송비 (원)"
                  value={shippingExtra}
                  onChange={(e) => setShippingExtra(e.target.value.replace(/\D/g, "").slice(0, 7))}
                  inputMode="numeric"
                  placeholder="예: 5000"
                  className={`${adminInput} w-36`}
                />
                <span className="text-[13px] text-sub">원</span>
              </span>
            )}
          </div>
          <p className="text-[12px] text-sub">
            {shippingType === "free"
              ? "무료배송 상품만 담은 주문은 기본 배송비를 받지 않습니다. 다른 상품과 같이 담으면 기본 배송비(무료배송 기준)는 그대로 적용됩니다."
              : shippingType === "extra"
                ? "기본 배송비와 따로, 이 상품을 주문하면 옵션 한 줄마다 한 번씩 이 금액을 더 받습니다 (수량과 상관없음). 무료배송 기준을 넘거나 배송비 무료 쿠폰을 써도 이 금액은 빠지지 않습니다."
                : "쇼핑몰의 기본 배송비와 무료배송 기준을 그대로 따릅니다."}
          </p>
        </Section>

        {/* 썸네일(목록·상세 대표 칸)을 먼저, 상세에서 넘겨 보는 사진은 그 아래 */}
        <Section
          title="썸네일"
          desc="목록과 상품 상세의 대표 사진 칸에 나오는 사진입니다. 2장 이상(최대 5장) 올리면 2초마다 자동으로 바뀌는 썸네일이 됩니다. 비워 두면 아래 '이미지'의 대표 이미지가 썸네일로 나옵니다. JPG·PNG·WEBP."
        >
          <ThumbSlidesEditor value={thumbSlides} onChange={setThumbSlides} />
        </Section>

        <Section
          title="이미지"
          desc={`상품 상세에서 넘겨 보는 사진입니다. 첫 번째 이미지가 대표 이미지(썸네일을 비웠을 때의 썸네일, 장바구니·주문서 사진)입니다. JPG·PNG·WEBP·GIF (큰 사진은 자동으로 줄여서 올림, GIF 는 ${LARGE_MB}MB 이하), 최대 ${MAX_IMAGES}장.`}
        >
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
            {images.map((src, i) => (
              <div key={src} className="group relative aspect-square overflow-hidden rounded-lg border border-line bg-[#f4f4f5]">
                {/* 움직이는 사진(GIF)은 작은 움직이는 사진으로 보여 준다. 예전에 올려 그 파일이 없으면 정지 사진 */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={listAnimationSrc(src) ?? thumbSrc(src)}
                  onError={(e) => {
                    if (!e.currentTarget.src.endsWith(thumbSrc(src))) e.currentTarget.src = thumbSrc(src);
                  }}
                  alt=""
                  className="h-full w-full object-cover"
                />
                {i === 0 && <span className="absolute top-1.5 left-1.5 rounded bg-ink px-1.5 py-0.5 text-[10px] font-bold text-white">대표</span>}
                {isAnimatedImage(src) && <span className="absolute top-1.5 right-1.5 rounded bg-white/90 px-1.5 py-0.5 text-[10px] font-bold text-ink">움짤</span>}
                {/* 마우스가 없는 화면(휴대폰)에서는 버튼을 늘 보여 준다 */}
                <div className="absolute inset-x-0 bottom-0 flex justify-between gap-1 bg-black/55 p-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100">
                  {i > 0 ? (
                    <button type="button" onClick={() => setImages((c) => [src, ...c.filter((x) => x !== src)])} aria-label={`${i + 1}번째 이미지를 대표로`} className="px-1.5 py-1 text-[11px] text-white">
                      대표로
                    </button>
                  ) : (
                    <span />
                  )}
                  <button type="button" onClick={() => setImages((c) => c.filter((x) => x !== src))} aria-label={`${i + 1}번째 이미지 삭제`} className="px-1.5 py-1 text-[11px] text-white">
                    삭제
                  </button>
                </div>
              </div>
            ))}
            {images.length < MAX_IMAGES && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="grid aspect-square place-items-center rounded-lg border border-dashed border-[#ccc] text-[13px] text-sub hover:border-ink hover:text-ink"
              >
                {uploading ? "올리는 중…" : "+ 이미지 추가"}
              </button>
            )}
          </div>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden onChange={(e) => upload(e.target.files)} />
          {images.length === 0 && (
            <Label text="이미지가 없을 때 배경색">
              <div className="flex items-center gap-2">
                <input type="color" aria-label="이미지가 없을 때 배경색" value={tone} onChange={(e) => setTone(e.target.value.toUpperCase())} className="h-10 w-14 rounded border border-line" />
                <span className="text-[12px] text-sub">{tone}</span>
              </div>
            </Label>
          )}
        </Section>

        <Section
          title="상세페이지"
          desc="쇼핑몰 상품 상세의 '상품 정보'에 위에서 아래 순서로 보입니다. 공통 상단·하단 이미지는 기본으로 들어가고, 이 상품에서만 뺄 수 있습니다."
        >
          <CommonBlock label="공통 상단 이미지" images={detailBlocks.top} on={showDetailTop} onChange={setShowDetailTop} />
          <div>
            <p className="mb-1.5 text-[13px] font-semibold text-ink">상품 상세 이미지</p>
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-[#f6f6f7] px-3.5 py-3">
              <button type="button" className={adminBtn.primary} onClick={() => setBuilderOpen(true)}>
                상세페이지 빌더 열기
              </button>
              <span className="min-w-0 flex-1 basis-[220px] text-[12px] leading-5 text-sub">
                템플릿을 골라 글·사진만 바꾸거나, 사진과 글을 순서대로 쌓아 상세페이지를 만듭니다.
                <span className="lg:hidden"> 빌더는 넓은 화면(PC)에 맞춰져 있습니다. 휴대폰에서는 아래에서 사진을 바로 올리세요.</span>
              </span>
            </div>
            {detailLayout.length > 0 ? (
              <div className="rounded-lg border border-line bg-white px-4 py-3.5">
                <p className="text-[13px] font-semibold text-ink">
                  빌더로 만든 상세페이지를 쓰고 있습니다 <span className="font-normal text-sub">· 블록 {detailLayout.length}개 · 사진 {builderPhotos}장</span>
                </p>
                <p className="mt-1 text-[12px] leading-5 text-sub">
                  고치려면 위의 [상세페이지 빌더 열기]를 누르세요. 빌더를 그만 쓰면 글·표·여백은 없어지고 올린 사진만 순서대로 남습니다 (템플릿의 견본 사진·측정 그림은 남지 않습니다).
                </p>
                <button type="button" className={`${adminBtn.small} mt-2.5`} onClick={() => setAsk("dropBuilder")}>
                  빌더 그만 쓰기 (사진만 남기기)
                </button>
              </div>
            ) : (
              <ImageListEditor value={detailImages} onChange={setDetailImages} max={MAX_DETAIL_IMAGES} emptyText="상세 이미지가 없으면 상세 설명 글만 보입니다." />
            )}
            {builderApplied && (
              <p role="status" className="mt-2 text-[12px] font-semibold text-brand">
                빌더 내용을 넣었습니다. [{editing ? "변경 내용 저장" : "상품 등록"}] 버튼을 눌러야 쇼핑몰에 반영됩니다.
              </p>
            )}
          </div>
          <CommonBlock label="공통 하단 이미지" images={detailBlocks.bottom} on={showDetailBottom} onChange={setShowDetailBottom} />
        </Section>

        <Section
          title="관련상품"
          desc={`상품 상세에 '관련상품'으로 보입니다 (${MAX_RELATED}개까지, 목록 순서대로). 여기에 넣은 상품의 상세에도 이 상품이 함께 올라가고, 빼면 그쪽에서도 빠집니다. 숨김 상품은 쇼핑몰에 보이지 않고 품절 상품은 뒤로 갑니다.`}
        >
          <ProductPicker
            value={related}
            onChange={setRelated}
            categories={categories}
            max={MAX_RELATED}
            ordered
            stack
            excludeId={initial?.id}
            listLabel="관련상품"
            emptyText="관련상품이 없습니다. 위에서 상품을 찾아 [올리기] 하세요. 비워 두면 상품 상세에 관련상품이 보이지 않습니다."
          />
        </Section>

        <Section
          title="상품정보제공고시"
          desc="법으로 상품 페이지에 보여야 하는 정보입니다. 비운 항목은 '상세페이지 참조'로 보이니, 상세 이미지에 이미 있다면 비워 두어도 됩니다."
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {noticeFields.map(([k, label]) => (
              <Label key={k} text={label}>
                <input
                  value={notice[k] ?? ""}
                  onChange={(e) => setNotice((n) => ({ ...n, [k as NoticeKey]: e.target.value }))}
                  maxLength={200}
                  placeholder={k === "warranty" ? NOTICE_DEFAULT_WARRANTY : k === "asContact" ? "비우면 쇼핑몰 상호·전화번호" : "상세페이지 참조"}
                  className={adminInput}
                />
              </Label>
            ))}
          </div>
        </Section>

        <Section
          title="선택옵션 · 재고"
          desc="옵션명을 적고 항목을 하나씩 Enter 로 넣은 뒤(6단계까지) [모든 옵션 품목추가] 를 누르면 조합별 줄이 생깁니다. 나중에 항목을 더할 때는 그 항목만 체크하고 [선택한 옵션 품목추가] 를 누르면 기존 줄은 그대로 두고 맨 아래에 붙습니다. 새 줄은 재고 0 이니 재고를 입력하세요. 재고는 창고재고이고, 주문이 잡은 수량을 뺀 것이 가용재고입니다. 재고를 '사용안함'으로 두면 그 옵션은 재고를 따지지 않아 품절되지 않습니다. 통보수량은 [재고 관리]에서 고칩니다."
        >
          <OptionEditor value={options} onChange={setOptions} price={Number(price || 0)} sellingPrice={sellingNow} />
        </Section>

        <Section
          title="추가옵션"
          desc="본상품과 함께만 살 수 있는 부가 상품입니다 (예: 선물 포장, 쇼핑백). 가격은 그 자체 판매가이며 상품 할인은 적용되지 않습니다."
        >
          <SupplyEditor value={supplies} onChange={setSupplies} />
        </Section>
      </div>

      <div className="space-y-5 xl:sticky xl:top-6 xl:self-start">
        <Section title="판매 설정">
          <div className="space-y-2">
            {(
              [
                ["active", "판매중", "쇼핑몰에 보이고 주문할 수 있습니다."],
                ["soldout", "품절", "보이지만 주문할 수 없습니다."],
                ["hidden", "숨김", "쇼핑몰에 보이지 않습니다."],
              ] as const
            ).map(([v, l, d]) => (
              <label
                key={v}
                className={`flex cursor-pointer gap-2.5 rounded-lg border px-3 py-2.5 ${status === v ? "border-ink" : "border-line"}`}
              >
                <input type="radio" name="status" checked={status === v} onChange={() => setStatus(v)} className="mt-0.5" />
                <span>
                  <span className="block text-[13px] font-semibold text-ink">{l}</span>
                  <span className="text-[12px] text-sub">{d}</span>
                </span>
              </label>
            ))}
          </div>
          {/* 배지를 쓰지 않는 상점(설정의 배지 목록이 빈 경우)에는 칸을 숨긴다 */}
          {badgeOptions.length > 0 && (
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-semibold text-ink">상품유형 (배지)</legend>
              <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                {badgeOptions.map(({ id: b, label }) => (
                  <label key={b} className="flex items-center gap-1.5 text-[13px] text-ink">
                    <input
                      type="checkbox"
                      checked={badges.includes(b)}
                      onChange={(e) => setBadges((cur) => (e.target.checked ? [...cur, b] : cur.filter((x) => x !== b)))}
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <Label text="진열 순서 (작을수록 앞)">
            <input value={sort} onChange={(e) => setSort(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={adminInput} />
          </Label>
        </Section>

        <div className="space-y-2">
          {/* 넓은 화면의 저장 버튼. 좁은 화면에서는 아래에 붙은 버튼 줄을 쓴다 */}
          <button type="submit" disabled={saving || uploading} className={`${adminBtn.brand} hidden h-12 w-full text-[14px] xl:inline-flex`}>
            {submitLabel}
          </button>
          <p aria-live="polite" className="hidden min-h-[18px] text-center text-[12px] font-semibold text-[#b25e00] xl:block">
            {dirty ? "저장하지 않은 변경이 있습니다." : ""}
          </p>
          {editing && (
            <>
              <a href={`/product/${initial!.id}`} target="_blank" rel="noreferrer" className={`${adminBtn.outline} w-full`}>
                쇼핑몰에서 보기 ↗
              </a>
              <button type="button" disabled={saving} onClick={() => setAsk("remove")} className={`${adminBtn.danger} w-full`}>
                상품 삭제
              </button>
            </>
          )}
        </div>
      </div>

      {/* 좁은 화면: 화면 아래에 붙어 있는 저장 버튼 줄 (긴 폼의 어디에서든 저장할 수 있게) */}
      {!builderOpen && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-line bg-white/95 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur xl:hidden">
          <p aria-live="polite" className={`min-w-0 flex-1 text-[12px] font-semibold ${dirty ? "text-[#b25e00]" : "text-sub"}`}>
            {dirty ? "저장하지 않은 변경이 있습니다." : editing ? "바뀐 내용이 없습니다." : "입력한 뒤 등록하세요."}
          </p>
          <button type="submit" disabled={saving || uploading} className={`${adminBtn.brand} h-11 shrink-0 px-5 text-[14px]`}>
            {submitLabel}
          </button>
        </div>
      )}

      {ask === "remove" && (
        <Modal
          title="상품 삭제"
          onClose={() => setAsk(null)}
          footer={
            <>
              <button type="button" onClick={() => setAsk(null)} className={adminBtn.outline}>
                취소
              </button>
              <button type="button" onClick={remove} className={adminBtn.danger}>
                휴지통으로 보내기
              </button>
            </>
          }
        >
          <p className="text-[14px] leading-6 text-ink">
            &lsquo;{name}&rsquo; 상품을 휴지통으로 보냅니다. 쇼핑몰에서 바로 사라지고, 휴지통에서 복구할 수 있습니다.
            {dirty && " 저장하지 않은 변경은 사라집니다."}
          </p>
        </Modal>
      )}
      {ask === "dropBuilder" && (
        <Modal
          title="빌더 그만 쓰기"
          onClose={() => setAsk(null)}
          footer={
            <>
              <button type="button" onClick={() => setAsk(null)} className={adminBtn.outline}>
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  setDetailLayout([]);
                  setBuilderApplied(false);
                  setAsk(null);
                }}
                className={adminBtn.primary}
              >
                사진만 남기기
              </button>
            </>
          }
        >
          <p className="text-[14px] leading-6 text-ink">
            빌더로 만든 상세를 지우고 사진 목록으로 돌아갑니다. 글·표·여백·구분선은 없어지고 올린 사진 {detailImages.length}장만 남습니다. [{editing ? "변경 내용 저장" : "상품 등록"}]을 누르기 전에는 쇼핑몰에 반영되지 않습니다.
          </p>
        </Modal>
      )}
      {builderOpen && (
        <DetailBuilder
          initial={detailLayout}
          productName={name}
          storeKey={initial?.id != null ? String(initial.id) : "new"}
          existingImages={detailImages}
          sizeGuides={sizeGuides}
          onApply={(blocks) => {
            setDetailLayout(blocks);
            // 빌더를 그만 쓰거나 다른 곳(엑셀 등)에서 볼 때를 위해 사진 목록도 같은 순서로 맞춘다.
            // 템플릿의 견본 사진·측정 그림은 올린 사진이 아니므로 목록에 넣지 않는다. 같은 사진을 두 번 넣었으면 한 번만
            if (blocks.length) setDetailImages([...new Set(blocks.flatMap(blockImages).filter((src) => !isTemplateAsset(src)))].slice(0, MAX_DETAIL_IMAGES));
            setBuilderApplied(true);
            setBuilderOpen(false);
          }}
          onClose={() => setBuilderOpen(false)}
        />
      )}
    </form>
  );
}

/** 공통 상단/하단 이미지: 기본으로 들어가 있고 이 상품에서만 빼거나 다시 넣는다 */
function CommonBlock({ label, images, on, onChange }: { label: string; images: string[]; on: boolean; onChange: (v: boolean) => void }) {
  if (images.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-line px-4 py-3 text-[12px] text-sub">
        {label}가 아직 없습니다.{" "}
        <a href="/admin/detail-blocks" target="_blank" className="font-semibold text-ink underline">
          상세 공통 이미지에서 등록 ↗
        </a>
        {!on && " (이 상품은 빼 둔 상태)"}
      </p>
    );
  }
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-lg border p-2.5 ${on ? "border-line bg-[#f6f6f7]" : "border-dashed border-line bg-white"}`}>
      <div className={`flex shrink-0 gap-1 ${on ? "" : "opacity-40 grayscale"}`}>
        {images.slice(0, 3).map((src) => (
          // eslint-disable-next-line @next/next/no-img-element -- 공통 이미지 미리보기
          <img key={src} src={thumbSrc(src)} alt="" className="h-12 w-12 rounded border border-line bg-white object-cover object-top" />
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold text-ink">
          {label} <span className="font-normal text-sub">· {images.length}장</span>
        </p>
        <p className="text-[12px] text-sub">{on ? "이 상품 상세에 들어갑니다." : "이 상품에서는 뺐습니다."}</p>
      </div>
      <button type="button" onClick={() => onChange(!on)} className={adminBtn.small}>
        {on ? "이 상품에서 빼기" : "다시 넣기"}
      </button>
    </div>
  );
}

/** 추가 분류 (다중분류). 기본 분류 말고도 이 상품이 보일 분류들 */
function ExtraCategories({
  categories,
  primary,
  value,
  onChange,
}: {
  categories: { id: string; label: string }[];
  primary: string;
  value: string[];
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(value.length > 0);
  const chosen = value.filter((c) => c !== primary);
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} className="text-[13px] font-semibold text-ink">
        추가 카테고리 {chosen.length > 0 && <span className="text-brand">{chosen.length}개</span>} <span className="text-sub">{open ? "▲" : "▼"}</span>
      </button>
      <p className="text-[12px] text-sub">기본 카테고리 말고도 이 상품을 보여 줄 카테고리입니다.</p>
      {open && (
        <div className="mt-2 grid max-h-56 gap-1 overflow-y-auto rounded-lg border border-line p-3 sm:grid-cols-2">
          {categories
            .filter((c) => c.id !== primary)
            .map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-[13px] text-ink">
                <input
                  type="checkbox"
                  checked={chosen.includes(c.id)}
                  onChange={(e) => onChange(e.target.checked ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))}
                />
                {c.label}
              </label>
            ))}
        </div>
      )}
    </div>
  );
}

/** 할인율(%) → 할인가. 기간 할인(periodSalePrice)과 같은 식으로 1원 단위 반올림. 계산할 수 없으면 빈 칸. */
function salePriceFromPct(price: string, pct: string): string {
  const p = Number(price);
  const n = Number(pct);
  if (!(p > 0) || !(n > 0)) return "";
  return String(Math.round((p * (100 - n)) / 100));
}

/** 할인가 → 할인율(%) 표시용 (반올림). 할인이 아니면 빈 칸. */
function pctFromSalePrice(price: string, salePrice: string): string {
  const p = Number(price);
  const s = Number(salePrice);
  if (!(p > 0) || !salePrice.trim() || s >= p) return "";
  return String(Math.round((1 - s / p) * 100));
}

function errorMessage(e: unknown) {
  if (e instanceof ApiError) {
    if (e.code === "VALIDATION_ERROR" && Array.isArray(e.details) && e.details[0]?.message) {
      const d = e.details[0] as { message: string; path?: (string | number)[] };
      return `입력값을 확인해 주세요: ${d.message}${d.path?.length ? ` (${d.path.join(".")})` : ""}`;
    }
    return e.message;
  }
  return "저장하지 못했습니다.";
}

const Section = ({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) => (
  <section className="rounded-xl border border-line bg-white">
    <div className="border-b border-line px-5 py-3.5">
      <h2 className="text-[14px] font-bold text-ink">{title}</h2>
      {desc && <p className="mt-0.5 text-[12px] text-sub">{desc}</p>}
    </div>
    <div className="space-y-4 p-5">{children}</div>
  </section>
);

/** 검색어 칸: 상품명에 없는 말로도 검색되게. 쇼핑몰 화면에는 보이지 않는다 (서버에서 다시 정리·검사: lib/product-keywords.ts) */
function KeywordsField({ label, value, onChange, placeholder, hint }: { label: string; value: string; onChange: (v: string) => void; placeholder: string; hint: string }) {
  const cleaned = cleanKeywords(value);
  const count = splitKeywords(cleaned).length;
  return (
    <FieldShell
      label={label}
      labelClassName="mb-1.5 block text-[13px] font-semibold text-ink"
      hint={`${hint}${count ? ` · 지금 ${count}개` : ""}`}
      hintClassName="mt-1 block text-[12px] text-sub"
      error={keywordsProblem(cleaned, label)}
      errorClassName="mt-1 block text-[12px] text-[#d93036]"
    >
      <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={KEYWORDS_MAX} placeholder={placeholder} className={adminInput} />
    </FieldShell>
  );
}

const Label = ({ text, required, children }: { text: string; required?: boolean; children: ReactNode }) => (
  <FieldShell label={text} required={required} labelClassName="mb-1.5 block text-[13px] font-semibold text-ink">
    {children}
  </FieldShell>
);
