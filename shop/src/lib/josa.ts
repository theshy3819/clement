// 한국어 조사 고르기: 앞 글자에 받침이 있으면 앞 것, 없으면 뒤 것 ("을/를", "이/가", "은/는", "과/와", "으로/로")
// 한글·숫자로 끝나지 않으면(영문 등) "을(를)" 처럼 둘 다 적는다.

const DIGIT_HAS_FINAL = [true, true, false, true, false, false, true, true, true, false]; // 영 일 이 삼 사 오 육 칠 팔 구

type Pair = "을/를" | "이/가" | "은/는" | "과/와" | "으로/로";

function finalOf(word: string): "none" | "rieul" | "other" | null {
  const ch = word.trim().replace(/['"’”)\]\s]+$/, "").slice(-1);
  if (!ch) return null;
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const f = (code - 0xac00) % 28;
    return f === 0 ? "none" : f === 8 ? "rieul" : "other";
  }
  if (/\d/.test(ch)) return DIGIT_HAS_FINAL[Number(ch)] ? (ch === "1" || ch === "7" || ch === "8" ? "rieul" : "other") : "none";
  return null;
}

/** 조사만 돌려준다. 예: josa("주문", "을/를") → "을" */
export function josa(word: string, pair: Pair): string {
  const [a, b] = pair.split("/");
  const f = finalOf(word);
  if (f === null) return `${a}(${b})`;
  if (pair === "으로/로") return f === "other" ? a : b; // ㄹ 받침은 "로"
  return f === "none" ? b : a;
}

/** 단어에 조사를 붙여 돌려준다. 예: withJosa("상품 옵션", "을/를") → "상품 옵션을" */
export const withJosa = (word: string, pair: Pair) => `${word}${josa(word, pair)}`;
