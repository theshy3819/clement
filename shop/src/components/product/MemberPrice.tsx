"use client";

import { won } from "@/lib/format";
import { gradeUnitPrice } from "@/lib/grade-calc";
import { useMyGrade } from "@/lib/client/my-grade";

/**
 * 회원 등급가 한 줄 (상품 화면의 가격 아래 · 목록 카드).
 * 등급 할인이 있는 회원에게만, 등급 할인이 걸리는 상품에만 나온다. 비회원·고객 혜택가 상품은 아무것도 그리지 않는다.
 * price = 지금 판매가 (옵션 추가금 전). named 면 등급 이름을 앞에 붙인다.
 */
export function MemberPrice({ price, benefitPriced = false, named = false, className = "" }: { price: number; benefitPriced?: boolean; named?: boolean; className?: string }) {
  const grade = useMyGrade();
  const member = grade ? gradeUnitPrice(price, grade.discountPercent, benefitPriced) : null;
  if (!grade || member === null) return null;
  return (
    <p className={`font-semibold text-brand ${className}`}>
      {named ? `${grade.name} 회원가` : "회원가"} {won(member)}
    </p>
  );
}
