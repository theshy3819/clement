// 자주 묻는 질문(FAQ) 분류. 서버·화면 공용
export const FAQ_CATEGORIES = ["주문·결제", "배송", "교환·반품", "회원·적립금", "기타"] as const;
export type FaqCategory = (typeof FAQ_CATEGORIES)[number];