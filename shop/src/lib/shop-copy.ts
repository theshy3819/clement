// 고객 화면의 짧은 문구 가운데 상점이 바꿀 수 있는 것 (관리자 > 디자인 > 로고·소개). 서버·클라이언트 공용.
// 설정 값을 비워 두면 여기의 기본 문구를 쓴다.

export const DEFAULT_SHOP_NOW_LABEL = "SHOP NOW";
export const DEFAULT_VIEW_ALL_LABEL = "VIEW ALL";

type Copy = { shopNowLabel?: string; viewAllLabel?: string } | null | undefined;

/** 메인 큰 배너의 이동 문구 */
export const shopNowLabelOf = (branding: Copy) => branding?.shopNowLabel?.trim() || DEFAULT_SHOP_NOW_LABEL;

/** 메인 구역 제목 아래 '전체 보기' 문구 */
export const viewAllLabelOf = (branding: Copy) => branding?.viewAllLabel?.trim() || DEFAULT_VIEW_ALL_LABEL;

export type TrustPoint = { title: string; desc: string };

/** 구매 안내 입력칸의 글(한 줄에 하나, '제목 | 설명') → 목록. 제목이 없는 줄은 버린다 */
export function parseTrustPoints(text: string, max = 4): TrustPoint[] {
  return text
    .split(/\r?\n/)
    .map((line) => {
      const [title, ...rest] = line.split("|");
      return { title: title.trim(), desc: rest.join("|").trim() };
    })
    .filter((p) => p.title)
    .slice(0, max);
}

/** 목록 → 입력칸의 글 */
export const trustPointsText = (points: readonly TrustPoint[]) => points.map((p) => (p.desc ? `${p.title} | ${p.desc}` : p.title)).join("\n");
