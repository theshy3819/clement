// 관리자 작업 기록(admin_logs.action)을 사람이 읽는 말로 바꾼다. 서버·화면 공용.
// action 은 "대상.동작" 꼴이다 (product.create, order.export, auth.login …). 모르는 값은 그대로 보여 준다.

const ENTITY: Record<string, string> = {
  auth: "로그인",
  account: "내 계정",
  setup: "설치",
  staff: "직원",
  settings: "쇼핑몰 설정",
  shipping_zone: "도서산간 배송비",
  order: "주문",
  claim: "취소·반품 신청",
  product: "상품",
  product_phrase: "상품 문구",
  category: "분류",
  brand: "브랜드",
  stock: "재고",
  benefit: "고객 혜택",
  coupon: "쿠폰",
  member: "회원",
  grade: "회원 등급",
  points: "적립금",
  review: "후기",
  review_link: "후기 연결",
  "review-link": "후기 연결",
  question: "상품 문의",
  inquiry: "1:1 문의",
  banner: "배너",
  popup: "팝업",
  notice: "공지사항",
  faq: "자주 묻는 질문",
  page: "약관·안내문",
  home_section: "메인 진열",
  detail_block: "상세 안내 이미지",
  detail_template: "상세 틀",
  detail_sticker: "상세 스티커",
  keyword: "검색어",
  upload: "파일 올리기",
  mail: "메일",
  meta: "광고 연결",
  stats: "통계",
  trash: "휴지통",
};

const VERB: Record<string, string> = {
  create: "등록",
  add: "추가",
  update: "수정",
  save: "저장",
  delete: "삭제",
  remove: "삭제",
  restore: "복구",
  purge: "완전 삭제",
  export: "파일 내려받기",
  import: "파일로 올리기",
  login: "로그인",
  login_failed: "로그인 실패",
  password_reset_requested: "비밀번호 재설정 요청",
  password_reset: "비밀번호 재설정",
  owner_created: "대표 계정 생성",
  answer: "답변",
  give: "지급",
  revoke: "회수",
  bulk: "일괄 처리",
  test: "테스트 발송",
  check: "연결 확인",
  image: "이미지",
  badges: "배지 변경",
  hidden: "숨김 변경",
  pins: "고정 상품 변경",
  tracking_import: "송장 일괄 등록",
  ship: "배송 처리",
  cancel: "취소",
  refund: "환불",
  status: "상태 변경",
  memo: "메모",
  points: "적립금 변경",
  // 회원 등급 (grade.reorder · grade.recompute · member.grade)
  reorder: "순서 변경",
  recompute: "다시 산정",
  grade: "등급 변경",
  move: "상품 옮기기",
  date: "작성일 변경",
  // 주문 상세
  items: "상품 상태·수량 변경",
  receipt: "입금·송장 정보 수정",
  address: "주문자·배송지 수정",
  refund_done: "환불 완료 처리",
  pay_issue: "결제 확인 처리",
  cancel_withdraw: "취소 철회",
  exchange: "교환",
  option_change: "옵션 변경",
  payment_request: "추가 결제 요청",
  payment_request_cancel: "추가 결제 요청 취소",
  // 취소·반품·교환 신청
  approve: "승인",
  reject: "거절",
  complete: "완료 처리",
  stock_override: "재고 부족 무시",
  // 주문 일괄 처리의 바꿀 상태
  cancelled: "취소",
  paid: "입금",
  preparing: "준비",
  shipped: "배송",
  delivered: "완료",
  // 후기
  reply: "답글",
  show: "노출",
  hide: "숨김",
  visible: "노출",
  pending: "승인 대기로",
  best: "베스트 지정",
  unbest: "베스트 해제",
  pin: "고정 변경",
  start: "시작",
  undo: "되돌리기",
  // 상품·혜택·통계
  copy: "복사",
  trash: "휴지통으로",
  bulk_trash: "여러 개 휴지통으로",
  bulk_update: "여러 개 수정",
  keywords: "검색어",
  from_discounts: "할인에서 만들기",
  rank: "순위",
};

/** 화면의 종류 필터 */
export const LOG_GROUPS = [
  { key: "auth", label: "로그인·계정", prefixes: ["auth.", "account.", "setup.", "staff."] },
  { key: "export", label: "파일 내려받기 (개인정보)", prefixes: [] as string[] },
  { key: "order", label: "주문", prefixes: ["order.", "claim."] },
  { key: "product", label: "상품·분류", prefixes: ["product.", "product_phrase.", "category.", "brand.", "stock.", "benefit.", "trash."] },
  { key: "member", label: "회원·적립금·쿠폰", prefixes: ["member.", "points.", "coupon.", "grade."] },
  { key: "content", label: "꾸미기·게시판", prefixes: ["banner.", "popup.", "notice.", "faq.", "page.", "home_section.", "detail_", "keyword.", "review", "question.", "inquiry."] },
  { key: "settings", label: "설정", prefixes: ["settings.", "shipping_zone.", "mail.", "meta."] },
] as const;
export type LogGroup = (typeof LOG_GROUPS)[number]["key"];

/** 개인정보가 담긴 파일을 내려받은 기록인지 (접속 기록 점검 때 먼저 본다) */
export const isExportAction = (action: string) => /(^|\.)export$/.test(action);

export function logActionLabel(action: string): string {
  const parts = action.split(".");
  const entity = ENTITY[parts[0]];
  if (!entity) return action;
  const rest = parts.slice(1);
  if (!rest.length) return entity;
  // member.coupon.give → 회원 쿠폰 지급
  const words = rest.map((p, i) => (i === rest.length - 1 ? (VERB[p] ?? p) : (ENTITY[p] ?? VERB[p] ?? p)));
  if (parts[0] === "auth") return words.join(" ");
  // order.bulk.shipped → 주문 일괄 처리 (배송)
  if (rest[0] === "bulk" && rest.length > 1) return `${entity} 일괄 처리 (${words.slice(1).join(" ")})`;
  return `${entity} ${words.join(" ")}`;
}

/** "order:20261208-AB12" 같은 대상 값에서 그 화면 주소를 만든다. 화면이 없으면 null */
export function logTargetHref(target: string): string | null {
  const m = /^([a-z_]+):([\w-]{1,60})$/.exec(target);
  if (!m) return null;
  const [, kind, id] = m;
  if (kind === "order") return `/admin/orders/${id}`;
  if (kind === "claim" && /^\d+$/.test(id)) return `/admin/claims?id=${id}`;
  if (kind === "product" && /^\d+$/.test(id)) return `/admin/products/${id}`;
  if (kind === "member" && /^\d+$/.test(id)) return `/admin/members/${id}`;
  if (kind === "coupon" && /^\d+$/.test(id)) return `/admin/coupons/${id}`;
  return null;
}
