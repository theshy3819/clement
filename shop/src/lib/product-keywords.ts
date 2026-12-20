// 상품 검색어 (products.brand_keywords · products.keywords). 쉼표로 이은 글자로 저장한다.
// 쇼핑몰 화면에는 보이지 않고 검색에만 쓴다.

/** 칸 하나에 들어갈 수 있는 전체 글자 수 (쉼표 포함) */
export const KEYWORDS_MAX = 500;
/** 칸 하나에 넣을 수 있는 검색어 개수 */
export const KEYWORD_COUNT_MAX = 50;
/** 검색어 하나의 글자 수 */
export const KEYWORD_LENGTH_MAX = 50;

/**
 * 검색어 칸 정리: 쉼표·세로줄·줄바꿈으로 나누고, 앞뒤 공백과 '#' 을 떼고, 같은 말(대소문자 무시)은 하나만 남겨 쉼표로 잇는다.
 * 예: "#우리브랜드, OURBRAND|ourbrand" → "우리브랜드,OURBRAND"
 */
export function cleanKeywords(v: string): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of v.split(/[,，|\n\r\t]/)) {
    const word = part.replace(/\s+/g, " ").trim().replace(/^#+\s*/, "");
    const key = word.toLowerCase();
    if (!word || seen.has(key)) continue;
    seen.add(key);
    out.push(word);
  }
  return out.join(",");
}

/** 정리한 검색어 칸 → 낱말 목록 */
export const splitKeywords = (cleaned: string): string[] => (cleaned ? cleaned.split(",") : []);

/**
 * 정리한(cleanKeywords) 검색어 칸이 제한을 넘으면 알릴 문구, 괜찮으면 null.
 * label 은 문구 앞에 붙일 칸 이름 (예: '검색어', '브랜드 검색어')
 */
export function keywordsProblem(cleaned: string, label = "검색어"): string | null {
  const words = splitKeywords(cleaned);
  if (words.length > KEYWORD_COUNT_MAX) return `${label}는 ${KEYWORD_COUNT_MAX}개까지 넣을 수 있습니다. (지금 ${words.length}개)`;
  const long = words.find((w) => w.length > KEYWORD_LENGTH_MAX);
  if (long) return `${label} '${long.slice(0, 20)}${long.length > 20 ? "…" : ""}' 이(가) 너무 깁니다. 하나에 ${KEYWORD_LENGTH_MAX}자까지 쓸 수 있습니다.`;
  if (cleaned.length > KEYWORDS_MAX) return `${label}는 모두 합쳐 ${KEYWORDS_MAX}자까지 쓸 수 있습니다.`;
  return null;
}
