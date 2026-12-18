"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, api, fetchMe, notifyCartChanged } from "@/lib/client/api";
import { pixelContents, pixelTrack } from "@/lib/client/pixel";
import { searchAddress } from "@/lib/client/postcode";
import {
  CHECKOUT_LOGIN_HREF,
  EMPTY_CHECKOUT_FORM,
  checkoutFieldError,
  draftWorthSaving,
  firstErrorField,
  formatPhone,
  parseCheckoutDraft,
  serverFieldErrors,
  validateCheckoutForm,
  type CheckoutErrors,
  type CheckoutField,
  type CheckoutForm,
  type CustomsCodeMode,
} from "@/lib/checkout";
import { computeCoupons, couponBlocker, couponExcludedCount, type CouponRule, type CouponSelection } from "@/lib/coupon-calc";
import { applyGradeDiscount, purchasePoints } from "@/lib/grade-calc";
import { minusWon, won } from "@/lib/format";
import { thumbSrc } from "@/lib/image";
import { pointLimit, type PointRule } from "@/lib/point-rules";
import { paymentMethodLabel, type CartView, type CreatedOrder, type PaymentMethod } from "@/lib/shop-types";
import { EmptyState, Field, Skeleton, SummaryRows, btn, inputCls } from "./ui";
import { STORAGE } from "@/lib/app-keys";

const memoPresets = ["문 앞에 놔주세요", "경비실에 맡겨주세요", "배송 전 연락 바랍니다"];

/** 관세청 유니패스 개인통관고유부호 조회·발급 */
const CUSTOMS_CODE_URL = "https://unipass.customs.go.kr/csp/persIndex.do";

export const LAST_ORDER_KEY = STORAGE.lastOrder;

type Benefits = {
  points: { available: number; pending: number; rule: PointRule };
  minPayment: number;
  coupons: (CouponRule & { description: string; expiresAt: string })[];
  /** 회원 등급 (없으면 null). 등급 할인은 상품 단가에 먼저 걸고, 쿠폰·적립금은 그 뒤 금액으로 계산한다 */
  grade?: { name: string; discountPercent: number; pointRateBp: number } | null;
  /** 지난 주문의 배송지 (없으면 null). 빈 주문서에만 채운다 */
  lastAddress?: { name: string; phone: string; zipcode: string; address1: string; address2: string } | null;
  /** 주소록에 저장한 배송지 (기본 배송지가 맨 앞). 기본 배송지가 있으면 지난 배송지보다 먼저 채운다 */
  addresses?: SavedAddress[];
};

type SavedAddress = { id: number; label: string; recipientName: string; recipientPhone: string; zipcode: string; address1: string; address2: string; deliveryMemo: string; isDefault: boolean };

/** 주소록에 저장할 수 있는 배송지 수 (서버 MAX_ADDRESSES 와 같다. 꽉 차면 '저장' 체크를 숨긴다) */
const ADDRESS_BOOK_MAX = 20;

type Props = {
  /** 지금 받을 수 있는 결제수단 (설정 + 카드 게이트웨이 준비 여부) */
  methods: PaymentMethod[];
  bankAccounts: string[];
  deadlineHours: number;
  /** 카드결제가 데모 결제인지 (설정 pay.demoMode. 실제 결제가 일어나지 않는다) */
  cardMock: boolean;
  /** 로그인하지 않은 주문 (비회원 주문 안내를 보인다) */
  guest: boolean;
  /** 개인통관고유부호 칸: off 숨김 · optional 접어 둔 선택 입력 · required 필수 */
  customsCode: CustomsCodeMode;
};

const methodNote: Record<PaymentMethod, string> = {
  card: "주문하기를 누르면 결제창이 열립니다. 카드·간편결제로 결제할 수 있습니다.",
  card_simple: "결제창에서 카드 정보를 입력해 바로 결제합니다.",
  card_manual: "카드 결제 링크가 열립니다. 결제 링크에서 결제를 마쳐 주세요.",
  bank: "",
};

const storage = {
  get(key: string) {
    try {
      return sessionStorage.getItem(key);
    } catch {
      return null; // 저장소를 못 쓰는 브라우저 (사생활 보호 모드 등): 임시 저장 없이 그대로 쓴다
    }
  },
  set(key: string, value: string) {
    try {
      sessionStorage.setItem(key, value);
    } catch {
      // 위와 같음
    }
  },
};

export function CheckoutClient({ methods, bankAccounts, deadlineHours, cardMock, guest, customsCode }: Props) {
  const router = useRouter();
  const [cart, setCart] = useState<CartView | null>(null);
  const [cartFailed, setCartFailed] = useState(false);
  const [form, setForm] = useState<CheckoutForm>(EMPTY_CHECKOUT_FORM);
  const [errors, setErrors] = useState<CheckoutErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ text: string; login?: boolean } | null>(null);
  /** 주문 요청의 응답을 받지 못함: 주문이 접수됐을 수도 있다 (장바구니가 비었으면 접수된 것) */
  const [unsure, setUnsure] = useState(false);
  const [remote, setRemote] = useState<{ zipcode: string; fee: number; zone: string | null } | null>(null);
  const [benefits, setBenefits] = useState<Benefits | null>(null);
  const [couponSel, setCouponSel] = useState<CouponSelection>({ order: null, items: {} });
  const [pointsInput, setPointsInput] = useState(0);
  const [method, setMethod] = useState<PaymentMethod | null>(methods[0] ?? null);
  const [bankAccount, setBankAccount] = useState(bankAccounts[0] ?? "");
  const [depositor, setDepositor] = useState("");
  const [extraOpen, setExtraOpen] = useState(false);
  const [addressBusy, setAddressBusy] = useState(false);
  /** '이 배송지를 주소록에 저장' 체크. null: 손대지 않음 (저장한 배송지가 없는 회원이면 켜 둔다) */
  const [saveChoice, setSaveChoice] = useState<boolean | null>(null);
  /** 필수 동의: 구매 동의(모두) · 개인정보 수집·이용 동의(비회원) */
  const [agree, setAgree] = useState({ purchase: false, privacy: false });
  /** 체크하지 않고 주문하기를 눌렀을 때 체크 칸 아래에 보이는 안내 */
  const [agreeError, setAgreeError] = useState<{ purchase?: string; privacy?: string }>({});
  const isBank = method === "bank";

  const checkoutTracked = useRef(false);
  /** 임시 저장을 읽어 온 뒤에만 저장한다 (빈 주문서로 덮어쓰지 않게) */
  const restored = useRef(false);
  const sending = useRef(false);
  const addressButton = useRef<HTMLButtonElement>(null);

  const loadCart = useCallback(
    () =>
      api<{ cart: CartView }>("/api/cart")
        .then(({ cart }) => {
          setCartFailed(false);
          setCart(cart);
          // 메타 픽셀: 주문서 진입 (한 번만)
          if (cart.lines.length && !checkoutTracked.current) {
            checkoutTracked.current = true;
            pixelTrack("InitiateCheckout", pixelContents(cart.lines.map((l) => ({ id: l.productId, quantity: l.kind === "option" ? l.quantity : 0 })), cart.subtotal));
          }
        })
        .catch(() => setCartFailed(true)),
    [],
  );

  useEffect(() => {
    loadCart();
    // 쓰던 주문서(새로고침·결제 취소 뒤)를 되살리고, 회원이면 빈 칸에 회원 정보를 채운다. 이미 입력한 칸은 건드리지 않는다
    fetchMe().then((me) => {
      const draft = parseCheckoutDraft(storage.get(STORAGE.checkoutDraft));
      restored.current = true;
      if (draft) {
        if (methods.includes(draft.method as PaymentMethod)) setMethod(draft.method as PaymentMethod);
        if (bankAccounts.includes(draft.bankAccount)) setBankAccount(draft.bankAccount);
        setDepositor((d) => d || draft.depositor);
        if (customsCode === "optional" && draft.form.customsCode) setExtraOpen(true);
      }
      setForm((f) => {
        const typed = draftWorthSaving(f);
        const base = draft && !typed ? { ...draft.form, customsCode: customsCode === "off" ? "" : draft.form.customsCode } : f;
        if (!me) return base;
        return {
          ...base,
          ordererName: base.ordererName || me.name,
          ordererPhone: base.ordererPhone || formatPhone(me.phone),
          ordererEmail: base.ordererEmail || me.email,
        };
      });
      if (me) {
        api<Benefits>("/api/me/benefits")
          .then((b) => {
            setBenefits(b);
            const d = b.addresses?.find((x) => x.isDefault);
            const a = d
              ? { name: d.recipientName, phone: d.recipientPhone, zipcode: d.zipcode, address1: d.address1, address2: d.address2, memo: d.deliveryMemo }
              : b.lastAddress
                ? { ...b.lastAddress, memo: "" }
                : null;
            // 기본 배송지(없으면 지난 배송지): 주소를 아직 넣지 않았을 때만 채운다 (받는 분이 주문자와 다르면 그 이름·연락처도)
            if (a)
              setForm((f) => {
                if (f.zipcode || f.address1 || f.address2) return f;
                const same = a.name === (f.ordererName || me.name) && a.phone.replace(/\D/g, "") === (f.ordererPhone || me.phone).replace(/\D/g, "");
                return {
                  ...f,
                  zipcode: a.zipcode,
                  address1: a.address1,
                  address2: a.address2,
                  memo: f.memo || a.memo,
                  ...(same || !f.sameAsOrderer || f.name || f.phone ? {} : { sameAsOrderer: false, name: a.name, phone: formatPhone(a.phone) }),
                };
              });
          })
          .catch(() => {});
      }
    });
    // 처음 한 번만 (설정값은 화면이 떠 있는 동안 바뀌지 않는다)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 쓰던 주문서를 이 탭에 남긴다. 새로고침하거나 결제를 취소하고 돌아와도 다시 적지 않게 (쿠폰·적립금은 남기지 않는다: 그 사이 바뀔 수 있다)
  useEffect(() => {
    if (!restored.current || !draftWorthSaving(form)) return;
    storage.set(STORAGE.checkoutDraft, JSON.stringify({ form, method, depositor, bankAccount }));
  }, [form, method, depositor, bankAccount]);

  // 도서산간 추가배송비 안내 (실제 금액은 주문 생성 때 서버가 다시 계산한다)
  useEffect(() => {
    const zipcode = form.zipcode;
    if (!/^\d{5}$/.test(zipcode)) return;
    let alive = true;
    api<{ remoteFee: number; zone: string | null }>(`/api/shipping-fee?zipcode=${zipcode}`)
      .then((r) => alive && setRemote({ zipcode, fee: r.remoteFee, zone: r.zone }))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [form.zipcode]);
  const remoteFee = remote && remote.zipcode === form.zipcode ? remote.fee : 0;

  // 쿠폰·적립금 (회원). 금액은 미리보기이며 주문 생성 때 서버가 다시 확인한다
  // 회원 등급 할인을 먼저 건다 (서버 주문 생성과 같은 함수). 쿠폰은 등급 할인 뒤 단가로 계산한다
  const graded = applyGradeDiscount((cart?.lines ?? []).filter((l) => l.available), benefits?.grade?.discountPercent ?? 0);
  const couponLines = graded.lines;
  const gradeDiscount = graded.discount;
  // 배송비 무료 쿠폰은 기본 배송비(cart.shippingBase)만큼 할인한다. 상품 개별 배송비·도서산간 추가배송비는 그대로
  const shippingBase = cart?.shippingBase ?? 0;
  const couponResult = benefits ? computeCoupons(couponLines, benefits.coupons, couponSel, method, shippingBase) : null;
  const couponDiscount = couponResult?.total ?? 0;
  /** 쿠폰 할인 중 상품 금액에서 빠지는 몫 (배송비 무료 쿠폰 몫 제외) */
  const itemCouponDiscount = couponDiscount - (couponResult?.shippingDiscount ?? 0);
  const beforePoints = (cart?.total ?? 0) + remoteFee - gradeDiscount - couponDiscount;
  const limit = benefits
    ? pointLimit(benefits.points.rule, {
        available: benefits.points.available,
        itemsAfterCoupon: (cart?.subtotal ?? 0) - gradeDiscount - itemCouponDiscount,
        payBeforePoints: beforePoints,
        minPayment: benefits.minPayment,
      })
    : { max: 0, reason: null };
  const maxPoints = limit.max;
  const canUsePoints = maxPoints > 0;
  const unit = benefits?.points.rule.unit ?? 1;
  const pointsUsed = canUsePoints ? Math.floor(Math.min(pointsInput, maxPoints) / unit) * unit : 0;

  const total = beforePoints - pointsUsed;
  // 구매 적립 예정: 실결제 상품 금액(등급 할인·쿠폰·적립금 사용 뒤, 배송비 제외) × 등급 적립률
  const earnPoints = purchasePoints((cart?.subtotal ?? 0) - gradeDiscount - itemCouponDiscount - pointsUsed, benefits?.grade?.pointRateBp ?? 0);

  // 주소록 (회원). 지금 주문서의 배송지와 같은 저장 주소가 있으면 그 주소를 고른 것으로 본다
  const savedAddresses = benefits?.addresses ?? [];
  const recipientName = (form.sameAsOrderer ? form.ordererName : form.name).trim();
  const matchedAddress = savedAddresses.find((a) => a.zipcode === form.zipcode && a.address1 === form.address1 && a.address2 === form.address2.trim() && a.recipientName === recipientName);
  const canSaveAddress = !guest && !!benefits && !matchedAddress && savedAddresses.length < ADDRESS_BOOK_MAX;
  const saveAddress = canSaveAddress && (saveChoice ?? savedAddresses.length === 0);

  /** 저장한 배송지를 골라 주문서에 채운다. 빈 값이면 주소 칸을 비워 새로 적게 한다 */
  const chooseAddress = (id: string) => {
    const a = savedAddresses.find((x) => String(x.id) === id);
    setErrors((e) => ({ ...e, name: undefined, phone: undefined, address1: undefined, address2: undefined }));
    setForm((f) => {
      if (!a) return { ...f, zipcode: "", address1: "", address2: "" };
      const same = a.recipientName === f.ordererName.trim() && a.recipientPhone === f.ordererPhone.replace(/\D/g, "");
      return {
        ...f,
        zipcode: a.zipcode,
        address1: a.address1,
        address2: a.address2,
        memo: a.deliveryMemo || f.memo,
        sameAsOrderer: same,
        name: same ? f.name : a.recipientName,
        phone: same ? f.phone : formatPhone(a.recipientPhone),
      };
    });
  };

  const set = <K extends keyof CheckoutForm>(k: K, v: CheckoutForm[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => (k === "zipcode" ? { ...e, address1: undefined } : { ...e, [k]: undefined }));
  };

  /** 칸을 떠날 때: 그 칸만 다시 본다 (아직 손대지 않은 다른 칸에는 오류를 띄우지 않는다) */
  const check = (field: CheckoutField) => setErrors((e) => ({ ...e, [field]: checkoutFieldError(field, form, customsCode) }));

  /** 오류가 난 첫 칸으로 옮긴다. 주소는 직접 칠 수 없는 칸이라 '주소 검색' 버튼으로 간다 */
  const focusField = (field: CheckoutField) => {
    if (field === "customsCode") setExtraOpen(true); // 접혀 있으면 펼친다 (입력칸은 접혀도 DOM 에 남아 있다)
    window.setTimeout(() => {
      const el = field === "address1" || field === "zipcode" ? addressButton.current : document.querySelector<HTMLElement>(`[name="${field}"]`);
      el?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      el?.focus({ preventScroll: true });
    });
  };

  const showErrors = (found: CheckoutErrors) => {
    setErrors(found);
    const first = firstErrorField(found);
    if (!first) return false;
    const count = Object.values(found).filter(Boolean).length;
    setMessage({ text: count > 1 ? `확인이 필요한 칸이 ${count}곳 있어요. 표시된 칸을 고쳐 주세요.` : (found[first] ?? "입력한 내용을 확인해 주세요.") });
    focusField(first);
    return true;
  };

  const pickAddress = async () => {
    setAddressBusy(true);
    try {
      const r = await searchAddress();
      if (r) {
        set("zipcode", r.zipcode);
        set("address1", r.address);
        window.setTimeout(() => document.querySelector<HTMLInputElement>('[name="address2"]')?.focus());
      }
    } catch (e) {
      setErrors((x) => ({ ...x, address1: e instanceof Error ? `${e.message} 잠시 뒤 다시 눌러 주세요.` : "주소 검색을 열지 못했습니다. 잠시 뒤 다시 눌러 주세요." }));
    } finally {
      setAddressBusy(false);
    }
  };

  const onSubmit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (sending.current || !cart) return;
    setMessage(null);
    if (showErrors(validateCheckoutForm(form, customsCode))) return;
    if (!method) {
      setMessage({ text: "결제수단을 선택해 주세요." });
      return;
    }
    // 필수 동의: 빠진 체크 칸 아래에 안내를 띄우고 그 칸으로 옮긴다
    const missing = {
      privacy: guest && !agree.privacy ? "개인정보 수집·이용에 동의해 주세요." : undefined,
      purchase: !agree.purchase ? "주문 내용을 확인하고 구매에 동의해 주세요." : undefined,
    };
    setAgreeError(missing);
    const firstMissing = missing.privacy ? "agreePrivacy" : missing.purchase ? "agreePurchase" : null;
    if (firstMissing) {
      const el = document.querySelector<HTMLInputElement>(`[name="${firstMissing}"]`);
      el?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      el?.focus({ preventScroll: true });
      return;
    }

    sending.current = true;
    setSubmitting(true);
    try {
      const { order } = await api<{ order: CreatedOrder }>("/api/orders", {
        body: {
          orderer: { name: form.ordererName, phone: form.ordererPhone, email: form.ordererEmail.trim() },
          shipping: {
            name: form.sameAsOrderer ? form.ordererName : form.name,
            phone: form.sameAsOrderer ? form.ordererPhone : form.phone,
            zipcode: form.zipcode,
            address1: form.address1,
            address2: form.address2,
            memo: form.memo,
          },
          pointsToUse: pointsUsed,
          coupons: couponSel,
          paymentMethod: method,
          bankAccount: isBank ? bankAccount : undefined,
          depositorName: isBank ? depositor.trim() || form.ordererName : undefined,
          customsCode: customsCode === "off" ? "" : form.customsCode.trim().toUpperCase(),
          saveAddress,
          agree: { purchase: agree.purchase, privacy: guest ? agree.privacy : false },
        },
      });
      storage.set(LAST_ORDER_KEY, JSON.stringify({ orderNo: order.orderNo, phone: form.ordererPhone }));

      notifyCartChanged();
      // 무통장입금: 주문 접수로 끝 (입금은 고객이, 확인은 관리자가). 카드: 결제 화면으로
      // 주문서 임시 저장은 여기서 지우지 않는다: 카드 결제를 취소하고 돌아오면 다시 쓴다 (주문이 끝난 화면에서 지운다)
      router.push(
        order.paymentMethod === "bank" ? `/order/complete?orderNo=${encodeURIComponent(order.orderNo)}` : `/order/pay/${encodeURIComponent(order.orderNo)}`,
      );
      // 화면이 넘어갈 때까지 버튼을 잠근 채로 둔다 (같은 주문서를 두 번 보내지 않게)
    } catch (e) {
      sending.current = false;
      setSubmitting(false);
      if (!(e instanceof ApiError)) {
        // 응답을 받지 못했다. 주문이 접수됐는지 모르므로 장바구니를 다시 읽는다 (접수됐으면 비어 있다)
        setUnsure(true);
        setMessage({ text: "연결이 끊겨 주문이 접수됐는지 확인하지 못했어요. 인터넷 연결을 확인한 뒤 다시 시도해 주세요." });
        loadCart();
        return;
      }
      if (e.code === "VALIDATION_ERROR" && showErrors(serverFieldErrors(e.details, form.sameAsOrderer))) return;
      setMessage({ text: e.message, login: e.code === "LOGIN_REQUIRED" });
      if (e.code.startsWith("COUPON_") || e.code.includes("POINTS")) {
        api<Benefits>("/api/me/benefits").then(setBenefits).catch(() => {});
      }
      if (e.code === "CART_NOT_ORDERABLE") loadCart();
    }
  };

  if (!cart) {
    return cartFailed ? (
      <div className="py-20 text-center">
        <p role="alert" className="text-[15px] font-bold text-ink">
          주문할 상품을 불러오지 못했습니다
        </p>
        <p className="mt-1.5 text-[13px] text-sub">인터넷 연결을 확인한 뒤 다시 시도해 주세요.</p>
        <button
          type="button"
          onClick={() => {
            setCartFailed(false);
            loadCart();
          }}
          className={`${btn.outline} mt-6 h-11 text-[14px]`}
        >
          다시 불러오기
        </button>
      </div>
    ) : (
      <div aria-busy="true" aria-label="주문서를 불러오는 중">
        <Skeleton className="h-96" />
      </div>
    );
  }
  if (!cart.lines.length) {
    return unsure ? (
      <EmptyState
        title="주문이 접수됐을 수 있어요"
        desc="장바구니가 비어 있습니다. 주문 내역에서 방금 주문을 확인해 주세요."
        action={{ href: guest ? "/orders/lookup" : "/mypage#orders", label: "주문 내역 확인하기" }}
      />
    ) : (
      <EmptyState title="주문할 상품이 없습니다" desc="장바구니에 상품을 담은 뒤 주문해 주세요." action={{ href: "/", label: "쇼핑하러 가기" }} />
    );
  }

  const customsField = (required: boolean) => (
    <>
      <Field label={required ? "개인통관고유부호" : "개인통관고유부호 (선택)"} required={required} error={errors.customsCode}>
        <input
          name="customsCode"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={13}
          placeholder="P로 시작하는 13자리"
          className={inputCls}
          value={form.customsCode}
          onChange={(e) => set("customsCode", e.target.value.toUpperCase().replace(/[^P0-9]/g, ""))}
          onBlur={() => check("customsCode")}
        />
      </Field>
      <p className="text-[12px] leading-5 text-sub">
        받는 분 이름과 통관부호 명의가 같아야 통관이 늦어지지 않습니다.{" "}
        <a href={CUSTOMS_CODE_URL} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap font-semibold text-brand underline underline-offset-2">
          관세청에서 조회·발급<span className="sr-only"> (새 창)</span> ↗
        </a>
      </p>
    </>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="grid grid-cols-1 gap-8 pb-10 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      <div className="min-w-0 space-y-10">
        {guest && (
          <p className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-[#f8f8fa] px-4 py-3 text-[13px] leading-5 text-sub">
            <span>비회원으로 주문하고 있어요. 로그인하면 쿠폰·적립금을 쓰고 주문 내역을 한곳에서 볼 수 있어요.</span>
            <Link href={CHECKOUT_LOGIN_HREF} className="shrink-0 font-semibold text-ink underline underline-offset-4">
              로그인하고 주문하기
            </Link>
          </p>
        )}

        <section>
          <h2 className="mb-4 text-[16px] font-bold text-ink">주문 상품 {cart.lines.length}건</h2>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {cart.lines.map((l) => (
              <li key={l.itemId} className="flex items-center gap-3 p-3">
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-md" style={{ background: l.tone }}>
                  {l.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumbSrc(l.imageUrl)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="min-w-0 flex-1 text-[13px]">
                  <p className="truncate font-semibold text-ink">{l.productName}</p>
                  <p className="truncate text-sub">
                    {l.optionName} · {l.quantity}개
                  </p>
                  {!l.available && <p className="font-semibold text-[#e5484d]">{l.limitIssue ?? "재고 부족"} · 장바구니에서 수정해 주세요</p>}
                </div>
                <p className="shrink-0 text-[14px] font-bold text-ink">{won(l.lineTotal)}</p>
              </li>
            ))}
          </ul>
          {!cart.orderable && (
            <p role="alert" className="mt-3 rounded-lg bg-[#fff0f0] px-4 py-3 text-[13px] leading-5 text-[#d93036]">
              품절됐거나 재고가 부족한 상품이 있어 주문할 수 없습니다.{" "}
              <Link href="/cart" className="font-semibold underline underline-offset-4">
                장바구니에서 수정하기
              </Link>
            </p>
          )}
        </section>

        <section className="space-y-4">
          <h2 className="text-[16px] font-bold text-ink">주문자 정보</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="이름" required error={errors.ordererName}>
              <input
                name="ordererName"
                autoComplete="name"
                maxLength={30}
                className={inputCls}
                value={form.ordererName}
                onChange={(e) => set("ordererName", e.target.value)}
                onBlur={() => check("ordererName")}
              />
            </Field>
            <Field label="휴대폰" required error={errors.ordererPhone}>
              <input
                name="ordererPhone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                placeholder="010-0000-0000"
                className={inputCls}
                value={form.ordererPhone}
                onChange={(e) => set("ordererPhone", formatPhone(e.target.value))}
                onBlur={() => check("ordererPhone")}
              />
            </Field>
          </div>
          <Field label={guest ? "이메일 (주문 안내를 받을 주소 · 선택)" : "이메일 (주문 안내를 받을 주소)"} error={errors.ordererEmail}>
            <input
              name="ordererEmail"
              type="email"
              inputMode="email"
              autoComplete="email"
              maxLength={100}
              placeholder="name@example.com"
              className={inputCls}
              value={form.ordererEmail}
              onChange={(e) => set("ordererEmail", e.target.value)}
              onBlur={() => check("ordererEmail")}
            />
          </Field>
          {guest && <p className="text-[12px] leading-5 text-sub">비회원 주문은 주문번호와 휴대폰 번호로 조회합니다. 이메일을 적으면 주문번호를 메일로도 보내 드려요.</p>}
        </section>

        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[16px] font-bold text-ink">배송지</h2>
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-sub">
              <input type="checkbox" checked={form.sameAsOrderer} onChange={(e) => set("sameAsOrderer", e.target.checked)} className="h-4 w-4 accent-brand" />
              주문자와 동일
            </label>
          </div>
          {savedAddresses.length > 0 && (
            <Field label="배송지 선택">
              <select name="savedAddress" className={inputCls} value={matchedAddress ? String(matchedAddress.id) : ""} onChange={(e) => chooseAddress(e.target.value)}>
                <option value="">새 배송지 직접 입력</option>
                {savedAddresses.map((a) => (
                  <option key={a.id} value={a.id}>
                    {`${a.isDefault ? "[기본] " : ""}${a.label || a.recipientName} · ${a.address1} ${a.address2}`.trim()}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {!form.sameAsOrderer && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="받는 분" required error={errors.name}>
                <input name="name" autoComplete="shipping name" maxLength={30} className={inputCls} value={form.name} onChange={(e) => set("name", e.target.value)} onBlur={() => check("name")} />
              </Field>
              <Field label="받는 분 휴대폰" required error={errors.phone}>
                <input
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="shipping tel"
                  placeholder="010-0000-0000"
                  className={inputCls}
                  value={form.phone}
                  onChange={(e) => set("phone", formatPhone(e.target.value))}
                  onBlur={() => check("phone")}
                />
              </Field>
            </div>
          )}
          <Field label="주소" required error={errors.address1 ?? errors.address2}>
            <div className="flex gap-2">
              <input name="zipcode" aria-label="우편번호" readOnly tabIndex={-1} placeholder="우편번호" className={`${inputCls} min-w-0 flex-1 bg-[#f8f8fa] sm:w-32 sm:flex-none`} value={form.zipcode} />
              <button ref={addressButton} type="button" disabled={addressBusy} className={`${btn.outline} h-11 shrink-0 px-4 text-[13px]`} onClick={pickAddress}>
                {addressBusy ? "여는 중…" : form.zipcode ? "주소 다시 검색" : "주소 검색"}
              </button>
            </div>
            <input name="address1" aria-label="기본 주소" readOnly tabIndex={-1} placeholder="주소 검색을 눌러 주세요" className={`${inputCls} mt-2 bg-[#f8f8fa]`} value={form.address1} />
            <input
              name="address2"
              aria-label="상세 주소"
              placeholder="상세 주소 (동·호수)"
              autoComplete="address-line2"
              maxLength={200}
              className={`${inputCls} mt-2`}
              value={form.address2}
              onChange={(e) => set("address2", e.target.value)}
              onBlur={() => check("address2")}
            />
          </Field>
          <Field label="배송 메모" error={errors.memo}>
            <input
              name="memo"
              list="memo-presets"
              placeholder="선택 또는 직접 입력"
              maxLength={200}
              className={inputCls}
              value={form.memo}
              onChange={(e) => set("memo", e.target.value)}
              onBlur={() => check("memo")}
            />
          </Field>
          <datalist id="memo-presets">
            {memoPresets.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          {canSaveAddress && (
            <label className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px] text-ink">
              <input type="checkbox" name="saveAddress" checked={saveAddress} onChange={(e) => setSaveChoice(e.target.checked)} className="h-4 w-4 accent-brand" />
              이 배송지를 주소록에 저장
            </label>
          )}
          {customsCode === "required" && customsField(true)}
        </section>

        {customsCode === "optional" && (
          <section>
            <h2 className="text-[16px] font-bold text-ink">
              <button
                type="button"
                aria-expanded={extraOpen}
                aria-controls="checkout-extra"
                onClick={() => setExtraOpen((v) => !v)}
                className="flex min-h-9 w-full items-center justify-between text-left"
              >
                추가 입력
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden
                  className={`h-5 w-5 text-sub transition-transform motion-reduce:transition-none ${extraOpen ? "rotate-180" : ""}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m6 9 6 6 6-6" />
                </svg>
              </button>
            </h2>
            <div id="checkout-extra" hidden={!extraOpen} className="mt-4 space-y-2">
              {customsField(false)}
            </div>
          </section>
        )}

        {benefits && (
          <section className="space-y-4">
            <h2 className="text-[16px] font-bold text-ink">할인 · 적립금</h2>
            <CouponPicker benefits={benefits} lines={couponLines} method={method} sel={couponSel} onChange={setCouponSel} result={couponResult} shippingBase={shippingBase} />
            <Field label={`적립금 (보유 ${won(benefits.points.available)})`}>
              <div className="flex gap-2">
                <input
                  name="points"
                  aria-label="사용할 적립금"
                  inputMode="numeric"
                  disabled={!canUsePoints}
                  className={`${inputCls} min-w-0 text-right`}
                  value={pointsInput ? pointsInput.toLocaleString() : ""}
                  placeholder="0"
                  onChange={(e) => setPointsInput(Math.min(maxPoints, Number(e.target.value.replace(/\D/g, "")) || 0))}
                />
                <button type="button" disabled={!canUsePoints} onClick={() => setPointsInput(pointsInput >= maxPoints ? 0 : maxPoints)} className={`${btn.outline} h-11 shrink-0 px-4 text-[13px]`}>
                  {pointsInput >= maxPoints && pointsInput > 0 ? "사용 취소" : "모두 사용"}
                </button>
              </div>
              <p className="mt-1.5 text-[12px] text-sub">
                {!canUsePoints
                  ? limit.reason
                  : `이 주문에 최대 ${won(maxPoints)}까지 ${won(unit)} 단위로 쓸 수 있습니다.${pointsInput > 0 && pointsInput !== pointsUsed ? ` (${won(pointsUsed)} 적용)` : ""}`}
                {benefits.points.pending > 0 && ` 적립 예정 ${won(benefits.points.pending)}`}
              </p>
            </Field>
          </section>
        )}

        <section>
          <h2 className="mb-4 text-[16px] font-bold text-ink">결제 수단</h2>
          {methods.length === 0 ? (
            <p className="rounded-xl border border-line px-4 py-4 text-[13px] leading-6 text-sub">
              지금은 주문을 받을 수 없습니다. 담아 둔 상품은 장바구니에 그대로 있어요. 고객센터로 문의해 주세요.
            </p>
          ) : (
            <div role="radiogroup" aria-label="결제 수단" className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {methods.map((v) => (
                <label
                  key={v}
                  className={`flex h-12 cursor-pointer items-center justify-center rounded-lg border text-[14px] font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand ${
                    method === v ? "border-brand bg-brand-soft text-brand" : "border-line text-ink"
                  }`}
                >
                  <input type="radio" name="paymentMethod" value={v} checked={method === v} onChange={() => setMethod(v)} className="sr-only" />
                  {paymentMethodLabel[v]}
                </label>
              ))}
            </div>
          )}
          {isBank ? (
            <div className="space-y-4 rounded-xl border border-line p-4">
              <Field label="입금 계좌">
                {bankAccounts.length > 1 ? (
                  <select name="bankAccount" className={inputCls} value={bankAccount} onChange={(e) => setBankAccount(e.target.value)}>
                    {bankAccounts.map((a) => (
                      <option key={a}>{a}</option>
                    ))}
                  </select>
                ) : (
                  <p className="break-all py-2 text-[14px] font-semibold text-ink">{bankAccount}</p>
                )}
              </Field>
              <Field label="입금자명">
                <input
                  name="depositorName"
                  maxLength={30}
                  placeholder={form.ordererName || "주문자 이름과 같으면 비워 두세요"}
                  className={inputCls}
                  value={depositor}
                  onChange={(e) => setDepositor(e.target.value)}
                />
              </Field>
              <p className="rounded-lg bg-[#fff4e5] px-3 py-2.5 text-[13px] font-semibold leading-5 text-[#b25e00]">
                주문 후 {deadlineHours}시간 안에 입금해 주세요. 기한이 지나면 주문은 자동 취소됩니다.
              </p>
            </div>
          ) : method ? (
            <p className="rounded-xl border border-line px-4 py-4 text-[13px] leading-6 text-sub">
              {methodNote[method]}
              {cardMock && method === "card" && <span className="block font-semibold text-[#8a5a00]">데모 결제입니다. 실제 결제는 이루어지지 않습니다.</span>}
            </p>
          ) : null}
        </section>
      </div>

      <aside className="min-w-0 rounded-xl border border-line p-5 lg:sticky lg:top-24">
        <h2 className="sr-only">결제 금액</h2>
        <SummaryRows
          subtotal={cart.subtotal}
          gradeDiscount={gradeDiscount}
          shippingFee={cart.shippingFee + remoteFee}
          remoteFee={remoteFee}
          productExtraFee={cart.shippingExtra}
          discount={couponDiscount + pointsUsed}
          couponDiscount={couponDiscount}
          pointsUsed={pointsUsed}
          total={total}
          freeThreshold={cart.freeShippingThreshold}
        />
        {benefits?.grade && (gradeDiscount > 0 || earnPoints > 0) && (
          <p className="mt-2 text-[12px] leading-5 text-sub">
            {benefits.grade.name} 등급 혜택
            {gradeDiscount > 0 && ` · ${benefits.grade.discountPercent}% 할인`}
            {earnPoints > 0 && ` · 배송완료 후 ${won(earnPoints)} 적립 예정`}
          </p>
        )}
        {remoteFee > 0 && remote?.zone && (
          <p className="mt-2 text-[12px] text-sub">{remote.zone} 지역은 추가배송비 {won(remoteFee)}이 붙습니다.</p>
        )}
        {message && (
          <p role="alert" className="mt-4 rounded-lg bg-[#fff0f0] px-3 py-2.5 text-[13px] leading-5 text-[#d93036]">
            {message.text}
            {message.login && (
              <>
                {" "}
                <Link href={CHECKOUT_LOGIN_HREF} className="font-semibold underline underline-offset-4">
                  로그인하기
                </Link>
              </>
            )}
          </p>
        )}
        {/* 필수 동의. 체크하지 않고 누르면 아래에 안내가 뜬다 (버튼을 막아 두지 않는다: 왜 안 되는지 알 수 있게) */}
        <div className="mt-5 space-y-3 border-t border-line pt-4">
          {guest && (
            <div>
              <label className="flex cursor-pointer items-start gap-2 text-[13px] leading-5 text-ink">
                <input
                  type="checkbox"
                  name="agreePrivacy"
                  checked={agree.privacy}
                  onChange={(e) => {
                    setAgree((a) => ({ ...a, privacy: e.target.checked }));
                    setAgreeError((x) => ({ ...x, privacy: undefined }));
                  }}
                  aria-invalid={!!agreeError.privacy}
                  aria-describedby={agreeError.privacy ? "agree-privacy-error" : undefined}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
                />
                <span>
                  <span className="text-sub">[필수]</span> 주문을 위한 개인정보 수집·이용에 동의합니다.
                </span>
              </label>
              <details className="ml-6 mt-1 text-[12px] leading-5 text-sub">
                <summary className="cursor-pointer underline underline-offset-2">내용 보기</summary>
                <dl className="mt-1.5 space-y-0.5 rounded-lg bg-[#f8f8fa] px-3 py-2.5">
                  <div className="flex gap-2">
                    <dt className="shrink-0 font-semibold text-ink">수집 항목</dt>
                    <dd>이름·연락처·주소·이메일</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="shrink-0 font-semibold text-ink">이용 목적</dt>
                    <dd>주문 처리와 배송</dd>
                  </div>
                  <div className="flex gap-2">
                    <dt className="shrink-0 font-semibold text-ink">보관 기간</dt>
                    <dd>관련 법령에 따른 보관 기간</dd>
                  </div>
                  <div className="pt-1">
                    <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline underline-offset-2">
                      개인정보처리방침 전체 보기<span className="sr-only"> (새 창)</span>
                    </a>
                  </div>
                </dl>
              </details>
              {agreeError.privacy && (
                <p id="agree-privacy-error" role="alert" className="ml-6 mt-1 text-[12px] font-semibold text-[#d93036]">
                  {agreeError.privacy}
                </p>
              )}
            </div>
          )}
          <div>
            <label className="flex cursor-pointer items-start gap-2 text-[13px] leading-5 text-ink">
              <input
                type="checkbox"
                name="agreePurchase"
                checked={agree.purchase}
                onChange={(e) => {
                  setAgree((a) => ({ ...a, purchase: e.target.checked }));
                  setAgreeError((x) => ({ ...x, purchase: undefined }));
                }}
                aria-invalid={!!agreeError.purchase}
                aria-describedby={agreeError.purchase ? "agree-purchase-error" : undefined}
                className="mt-0.5 h-4 w-4 shrink-0 accent-brand"
              />
              <span>
                <span className="text-sub">[필수]</span> 주문 내용과 결제 금액을 확인했으며 구매에 동의합니다.
              </span>
            </label>
            {agreeError.purchase && (
              <p id="agree-purchase-error" role="alert" className="ml-6 mt-1 text-[12px] font-semibold text-[#d93036]">
                {agreeError.purchase}
              </p>
            )}
          </div>
        </div>
        <button type="submit" disabled={submitting || !cart.orderable || !method} aria-busy={submitting} className={`${btn.brand} mt-4 w-full`}>
          {submitting ? "주문을 접수하고 있어요…" : isBank ? `${won(total)} 주문하기` : `${won(total)} 결제하기`}
        </button>
        {!cart.orderable && (
          <Link href="/cart" className="mt-3 block text-center text-[13px] text-sub underline underline-offset-4">
            장바구니에서 수정하기
          </Link>
        )}
      </aside>
    </form>
  );
}

type PickerLine = CartView["lines"][number];

/** 주문서 쿠폰 한 장 + 상품마다 상품 쿠폰 한 장 */
function CouponPicker({
  benefits,
  lines,
  method,
  sel,
  onChange,
  result,
  shippingBase,
}: {
  benefits: Benefits;
  lines: PickerLine[];
  method: PaymentMethod | null;
  sel: CouponSelection;
  onChange: (s: CouponSelection) => void;
  result: ReturnType<typeof computeCoupons> | null;
  /** 이 주문의 기본 배송비 (배송비 무료 쿠폰을 쓸 수 있는지 판단) */
  shippingBase: number;
}) {
  const orderCoupons = benefits.coupons.filter((c) => c.scope === "order");
  const itemCoupons = benefits.coupons.filter((c) => c.scope === "item");
  // 쿠폰 제외 상품에는 상품 쿠폰 칸을 만들지 않는다
  const products = [...new Map(lines.filter((l) => l.kind === "option" && !l.couponExcluded).map((l) => [l.productId, l.productName])).entries()];
  const excluded = couponExcludedCount(lines);
  const chosen = new Set([sel.order, ...Object.values(sel.items)].filter(Boolean) as number[]);
  const label = (c: CouponRule & { description: string }, productId?: number) => {
    const why = couponBlocker(c, lines, method, productId, productId === undefined ? shippingBase : undefined);
    return { why, text: `${c.name}${why ? ` (${why})` : ""}` };
  };
  const err = result ? Object.values(result.errors)[0] : undefined;

  if (!benefits.coupons.length) {
    return (
      <Field label="쿠폰">
        <select disabled className={inputCls} aria-label="쿠폰">
          <option>보유한 쿠폰이 없습니다</option>
        </select>
      </Field>
    );
  }
  return (
    <div className="space-y-3">
      {itemCoupons.length > 0 &&
        products.map(([pid, name]) => {
          const usable = itemCoupons.filter((c) => c.eligibleProductIds.includes(pid));
          if (!usable.length) return null;
          const cur = sel.items[pid] ?? null;
          return (
            <Field key={pid} label={`상품 쿠폰 · ${name}`}>
              <select
                className={inputCls}
                aria-label={`${name} 상품 쿠폰`}
                value={cur ?? ""}
                onChange={(e) => {
                  const items = { ...sel.items };
                  if (e.target.value) items[pid] = Number(e.target.value);
                  else delete items[pid];
                  onChange({ ...sel, items });
                }}
              >
                <option value="">쿠폰을 선택하세요</option>
                {usable.map((c) => {
                  const l = label(c, pid);
                  return (
                    <option key={c.id} value={c.id} disabled={!!l.why || (chosen.has(c.id) && cur !== c.id)}>
                      {l.text}
                    </option>
                  );
                })}
              </select>
              {cur && result?.itemDiscounts[pid] ? <span className="mt-1 block text-[12px] text-brand">{minusWon(result.itemDiscounts[pid])}</span> : null}
            </Field>
          );
        })}
      <Field label={`주문서 쿠폰 (보유 ${orderCoupons.length}장)`}>
        <select
          name="coupon"
          className={inputCls}
          aria-label="주문서 쿠폰"
          value={sel.order ?? ""}
          onChange={(e) => onChange({ ...sel, order: e.target.value ? Number(e.target.value) : null })}
          disabled={!orderCoupons.length}
        >
          <option value="">{orderCoupons.length ? "쿠폰을 선택하세요" : "쓸 수 있는 주문서 쿠폰이 없습니다"}</option>
          {orderCoupons.map((c) => {
            const l = label(c);
            return (
              <option key={c.id} value={c.id} disabled={!!l.why}>
                {l.text}
              </option>
            );
          })}
        </select>
        {sel.order && result && result.orderDiscount + result.shippingDiscount > 0 ? (
          <span className="mt-1 block text-[12px] text-brand">
            {result.shippingDiscount > 0 ? `배송비 무료 ${minusWon(result.shippingDiscount)}` : minusWon(result.orderDiscount)}
          </span>
        ) : null}
      </Field>
      {excluded > 0 && <p className="text-[12px] text-sub">쿠폰 제외 상품 {excluded}개는 할인에서 빠집니다.</p>}
      {err && <p className="text-[12px] text-[#e5484d]">{err}</p>}
    </div>
  );
}
