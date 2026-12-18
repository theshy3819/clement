// 메인 큰 배너의 문구 위치 (가로 3 × 세로 3). 쇼핑몰 화면(HeroSlider)과 관리자 미리보기(BannerManager)가 같이 쓴다.

export const HERO_ALIGNS = ["left", "center", "right"] as const;
export const HERO_VALIGNS = ["auto", "top", "middle", "bottom"] as const;
export type HeroAlign = (typeof HERO_ALIGNS)[number];
export type HeroValign = (typeof HERO_VALIGNS)[number];

const ALIGN: Record<HeroAlign, string> = {
  left: "items-start text-left",
  center: "items-center text-center",
  right: "items-end text-right",
};

/** auto 는 처음 모양 그대로 아래 */
const VALIGN: Record<HeroValign, string> = {
  auto: "justify-end",
  top: "justify-start",
  middle: "justify-center",
  bottom: "justify-end",
};

/** 밝은 사진 위에서도 흰 글자가 읽히게 문구 쪽을 어둡게 한다 */
const SCRIM: Record<HeroValign, string> = {
  auto: "bg-gradient-to-t from-black/70 via-black/10 to-transparent",
  top: "bg-gradient-to-b from-black/70 via-black/10 to-transparent",
  middle: "bg-black/35",
  bottom: "bg-gradient-to-t from-black/70 via-black/10 to-transparent",
};

const pick = <T extends string>(list: readonly T[], v: unknown, fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** 저장된 값이 목록에 없으면(옛 데이터 등) 처음 값으로 */
export function heroTextLayout(align?: string | null, valign?: string | null) {
  const a = pick(HERO_ALIGNS, align, "left");
  const v = pick(HERO_VALIGNS, valign, "auto");
  return { align: a, valign: v, box: `flex flex-col ${VALIGN[v]} ${ALIGN[a]}`, scrim: SCRIM[v] };
}
