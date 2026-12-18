// 상품 문구(상품 상세의 옵션 위에 보이는 글) 공용 도우미. 서버·클라이언트 공용.

/** 줄 끝 공백·앞뒤 빈 줄을 정리한다. 목록의 글과 상품에 적힌 글이 같은지 볼 때 이 모양으로 견준다 */
export const normalizePhrase = (s: string) =>
  s
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n")
    .trim();

/** 목록 카드(썸네일 아래)에 보일 한 줄: 줄바꿈·연속 공백을 한 칸으로 줄이고, 너무 길면 자른다 (카드에서는 한 줄로 말줄임) */
export function phraseLine(description: string, max = 80) {
  const line = description.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
}

/** 고르는 칸에 보일 이름: 첫 줄만, 길면 줄인다 */
export function phraseLabel(phrase: string, max = 40) {
  const [first, ...rest] = phrase.split("\n");
  const head = first.length > max ? `${first.slice(0, max)}…` : first;
  return rest.length > 0 && head === first ? `${head} …` : head;
}
