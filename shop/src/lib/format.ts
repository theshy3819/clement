export const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

/** 빼는 금액(할인·쿠폰·적립금·환불). 0원이면 부호 없이 "0원" */
export const minusWon = (n: number, sign = "-") => (n > 0 ? `${sign}${won(n)}` : won(0));

export const discountRate = (price: number, salePrice?: number) =>
  salePrice && salePrice < price ? Math.round(((price - salePrice) / price) * 100) : 0;

/** 한국 시간 날짜 (2026.12.11) */
export const kstDate = (d: Date) =>
  d.toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }).replaceAll("-", ".");
