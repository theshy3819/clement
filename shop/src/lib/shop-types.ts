// API 응답 타입 (클라이언트/서버 공용). 서버 구현: lib/server/cart.ts, orders.ts

export type CartLine = {
  itemId: number;
  variantId: number;
  productId: number;
  productName: string;
  optionName: string;
  /** option 선택옵션(본상품) · supply 추가옵션 */
  kind: "option" | "supply";
  /** 추가옵션인데 장바구니에 같은 상품의 본상품이 없음 (주문 불가) */
  needsMain: boolean;
  tone: string;
  imageUrl: string | null;
  unitPrice: number;
  /** 단가 중 선택옵션 추가금 (할인 반영). 추가옵션은 0. 주문상품 option_price 로 저장한다 (교환 때 판매가와 나눔) */
  optionPrice: number;
  /** 할인 전 정가 기준 단가 (쿠폰 '할인 전 금액' 계산용) */
  listUnitPrice: number;
  quantity: number;
  lineTotal: number;
  stock: number;
  available: boolean;
  /** 고객 혜택이 판매가를 정한 상품의 줄. 회원 등급 할인을 걸지 않는다 (중복 할인 없음 — lib/grade-calc.ts) */
  benefitPriced?: boolean;
  /** 상품의 한 번 주문 수량 제한 (같은 상품의 선택옵션 수량을 모두 더해 따진다). maxQty 0 = 제한 없음 */
  minQty: number;
  maxQty: number;
  /** 수량 제한·가격 문의 때문에 지금은 주문할 수 없는 이유 (고객에게 보이는 문구). 없으면 칸을 넣지 않는다 */
  limitIssue?: string;
  /** 쿠폰을 쓸 수 없는 상품의 줄 */
  couponExcluded?: boolean;
  /** 상품의 배송비 방식 (lib/shipping-calc.ts) */
  shippingType: "default" | "free" | "extra";
  /** 이 줄에 붙는 개별 배송비 (개별 배송비 상품의 본상품 줄만, 수량과 상관없이 한 번) */
  shippingExtra: number;
};

export type CartView = {
  id: string | null;
  lines: CartLine[];
  subtotal: number;
  /** 기본 배송비 + 상품 개별 배송비 (도서산간 추가배송비는 주문서에서 따로 더한다) */
  shippingFee: number;
  /** shippingFee 중 기본 배송비 (배송비 무료 쿠폰이 면제하는 금액) */
  shippingBase: number;
  /** shippingFee 중 상품 개별 배송비 */
  shippingExtra: number;
  /** 무료배송 기준 (0 이면 안내 없음) */
  freeShippingThreshold: number;
  total: number;
  orderable: boolean;
  /**
   * 로그인한 회원의 등급 (할인율이 있을 때만. 비회원·할인 없는 등급은 칸이 없다).
   * 줄의 단가와 subtotal·total 은 등급 할인 전 금액 그대로다. 장바구니 화면이 lib/grade-calc.ts 의 gradeCartPreview 로 등급가를 보여 준다
   */
  grade?: { name: string; discountPercent: number };
};

export type CreatedOrder = {
  orderNo: string;
  orderName: string;
  amount: number;
  customerName: string;
  paymentMethod: PaymentMethod;
  bankTransfer: BankTransfer | null;
};

/**
 * 결제수단 코드. card 카드결제(결제 공급자: lib/server/payments) · bank 무통장입금.
 * card_simple · card_manual 은 선택 어댑터(payments/paygate)를 켠 상점만 쓰는 수단이다 (기본 꺼짐).
 * 주문서에 어떤 수단이 나오는지는 설정(pay)과 공급자 준비 상태로 정한다 (payments/config.ts 의 availableMethods).
 */
export type PaymentMethod = "card" | "bank" | "card_simple" | "card_manual";
/** 기본 수단 (관리자 화면의 고르기 목록) */
export const PAYMENT_METHODS: PaymentMethod[] = ["card", "bank"];
/** 선택 어댑터 전용 수단 */
export const GATE_PAYMENT_METHODS: PaymentMethod[] = ["card_simple", "card_manual"];
/** 저장될 수 있는 모든 수단 (입력 검증용) */
export const ALL_PAYMENT_METHODS = ["card", "bank", "card_simple", "card_manual"] as const satisfies readonly PaymentMethod[];
/** 카드 수단 (결제 전에는 재고를 잡지 않는 수단) */
export const CARD_METHODS: PaymentMethod[] = ["card", "card_simple", "card_manual"];
export const paymentMethodLabel: Record<PaymentMethod, string> = {
  card: "카드결제",
  bank: "무통장입금",
  card_simple: "간편 카드결제",
  card_manual: "일반 카드결제",
};
export const isCard = (m: string | null | undefined) => m === "card" || m === "card_simple" || m === "card_manual";
/** 선택 어댑터(결제 여부를 물어서 확인하는 방식)로 결제하는 수단인지 */
export const isGateMethod = (m: string | null | undefined) => m === "card_simple" || m === "card_manual";

/** 선택 어댑터의 결제 경로: ksnet 간편 카드결제 · manual 일반 카드결제 */
export type CardGate = "ksnet" | "manual";
export const CARD_GATES: CardGate[] = ["ksnet", "manual"];
export const cardGateLabel: Record<CardGate, string> = { ksnet: "간편 카드결제", manual: "일반 카드결제" };
export const gateOfMethod = (m: string): CardGate => (m === "card_manual" ? "manual" : "ksnet");
/** 선택 어댑터가 결제창을 연 기록 (orders.card_attempts). amounts = 지금까지 결제창에 넣은 금액들(다르면 여러 개) */
export type CardAttempt = { amount: number; amounts: number[]; at: string; url?: string };
export type CardAttempts = { ksnet?: CardAttempt; manual?: CardAttempt; closed?: boolean };

/**
 * [재결제] '카드 결제하기' 버튼을 보일 주문인지. 주문 목록·주문 상세·결제 화면이 이 조건 하나를 같이 쓴다.
 * 카드 주문 && 결제 전 && 미수금 있음 && 받은 금액 없음 && 취소 금액 없음.
 * 카드 승인은 됐는데 입금 처리하지 못한 주문(환불 필요·결제 확인 필요)은 다시 결제하면 안 되므로 뺀다.
 */
export const canPayByCard = (o: {
  paymentMethod: string | null;
  status: string;
  misu: number;
  receiptPrice: number;
  cancelPrice: number;
  refundNeeded?: boolean | null;
  payIssue?: string | null;
}) => isCard(o.paymentMethod) && o.status === "pending_payment" && o.misu > 0 && o.receiptPrice === 0 && o.cancelPrice === 0 && !o.refundNeeded && !o.payIssue;

/**
 * [재결제] '카드 결제하기' 버튼이 가는 결제 화면 주소.
 * check=1: 들어가자마자 이미 결제됐는지 조용히 한 번 묻는다 (결제창에서 돌아온 retry=1 과 달리 '결제 안 됨' 문구를 띄우지 않는다).
 * 서버 화면(주문 목록)과 클라이언트 화면(주문 상세)이 같이 쓰므로 "use client" 파일에 두지 않는다
 * (서버 컴포넌트는 클라이언트 파일의 함수를 부를 수 없다).
 */
export const cardPayHref = (orderNo: string) => `/order/pay/${encodeURIComponent(orderNo)}?check=1`;

/** 무통장입금 안내 (입금 대기 중일 때만) */
export type BankTransfer = {
  account: string;
  depositorName: string;
  dueAt: string;
  /** 입금할 금액 (미수금. 옵션 변경 등으로 바뀔 수 있다) */
  amount: number;
};

export type OrderStatus = "pending_payment" | "paid" | "preparing" | "shipped" | "delivered" | "cancelled" | "expired" | "returned";
/** 주문상품 상태 */
export type ItemStatus = "pending_payment" | "paid" | "preparing" | "shipped" | "delivered" | "cancelled" | "returned" | "soldout" | "exchanged";

/** 취소 직전 상태 (orders.cancel_snapshot). items = 이번 취소로 바뀐 상품의 직전 상태, coupons = 취소 때 돌려준 쿠폰 */
export type CancelSnapshot = {
  status: OrderStatus;
  items: { id: number; status: ItemStatus }[];
  coupons: { id: number; discount: number; productId: number | null }[];
};

/** 관리자 화면 이름 */
export const adminStatusLabel: Record<ItemStatus | "expired", string> = {
  pending_payment: "주문",
  paid: "입금",
  preparing: "준비",
  shipped: "배송",
  delivered: "완료",
  cancelled: "취소",
  returned: "반품",
  soldout: "품절",
  exchanged: "교환",
  expired: "취소",
};

/** 개인통관고유부호 형식: P + 숫자 12자리 */
export const CUSTOMS_CODE_RE = /^P\d{12}$/;

export type OrderDetail = {
  orderNo: string;
  status: OrderStatus;
  createdAt: string;
  paidAt: string | null;
  paymentMethod: PaymentMethod;
  bankTransfer: BankTransfer | null;
  recipient: { name: string; phone: string; zipcode: string; address1: string; address2: string; memo: string };
  /** 개인통관고유부호 (안 적었으면 빈 문자열) */
  customsCode: string;
  /** 운송장별 출고 묶음 (먼저 나간 순서). 상품이 따로 나간 주문은 여러 개 */
  shipments: { carrier: string; trackingNo: string; trackUrl: string | null; shippedAt: string | null; delivered: boolean; items: string[] }[];
  /** 일부 상품만 나가고 남은 상품이 준비 중인 주문 */
  partialShipped: boolean;
  items: {
    id: number;
    productId: number;
    productName: string;
    optionName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    status: ItemStatus;
    /** 고객이 옵션을 바꿀 수 있는 상품 (배송 전·옵션이 여럿). 고를 수 있는 옵션은 /api/orders/[orderNo]/option 에서 받는다 */
    optionChangeable: boolean;
  }[];
  /** 상품 금액 (회원 등급 할인 뒤) */
  subtotal: number;
  /** 주문 당시 회원 등급 할인 합계. 할인 전 상품 금액 = subtotal + gradeDiscount */
  gradeDiscount: number;
  shippingFee: number;
  couponDiscount: number;
  pointsUsed: number;
  total: number;
  /** 받은 금액 */
  receiptPrice: number;
  /** 취소된 상품 금액 */
  cancelPrice: number;
  /** 환불한 금액 */
  refundPrice: number;
  /** 미수금: 양수면 더 받을 돈, 음수면 돌려줄 돈 */
  misu: number;
  /** 교환이 있었던 주문만. itemDiff 교환 상품 차액(할인 이전 반영), fee 교환 배송비 — 교환 접수 기록의 합계 */
  exchange: { itemDiff: number; fee: number } | null;
  /** 고객이 주문 상세에서 옵션을 직접 바꿀 수 있는 쇼핑몰인지 (설정 checkout.customerOptionChange) */
  customerOptionChange: boolean;
  /** 결제 전이면 카드 결제 화면으로 갈 수 있다 */
  payable: boolean;
  /** [재결제] 카드 결제창을 연 적이 있는 주문 (주문 상세를 열 때 결제됐는지 물어본다) */
  payStarted: boolean;
  /** 쇼핑몰이 보낸 추가 결제 요청 (열려 있을 때만). amount = 지금 결제할 금액, href = 결제 화면 주소 */
  extraPayment: { amount: number; message: string; href: string } | null;
};

/** 고객 화면 이름 */
export const statusLabelFor = (status: OrderStatus, method?: string | null) => {
  const card = isCard(method);
  switch (status) {
    case "pending_payment":
      return card ? "결제 대기" : "입금 대기";
    case "paid":
      return card ? "결제 완료" : "입금 완료";
    default:
      return orderStatusLabel[status];
  }
};

export const orderStatusLabel: Record<OrderStatus, string> = {
  pending_payment: "주문 접수",
  paid: "결제 완료",
  preparing: "배송 준비중",
  shipped: "배송중",
  delivered: "배송 완료",
  cancelled: "주문 취소",
  expired: "주문 취소",
  returned: "반품 완료",
};

export const itemStatusLabel: Record<ItemStatus, string> = {
  pending_payment: "주문 접수",
  paid: "결제 완료",
  preparing: "배송 준비중",
  shipped: "배송중",
  delivered: "배송 완료",
  cancelled: "취소",
  returned: "반품",
  soldout: "품절 취소",
  exchanged: "교환",
};
