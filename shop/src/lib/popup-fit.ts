// 메인 팝업 상자의 폭 계산 (components/home/HomePopups.tsx).

/** 아래 버튼 줄 높이 (px, 위쪽 선 포함) */
export const POPUP_ROW = 45;
/** 상자가 줄어드는 최소 폭 (px): 버튼 두 개의 글자가 들어가는 폭 */
export const POPUP_MIN_WIDTH = 220;

/**
 * 이미지만 있는 팝업의 상자 폭 (CSS 값). ratio = 이미지 가로 ÷ 세로.
 * 세로로 긴 이미지가 화면 높이에 안 들어가면 자르지 않고 폭을 줄여 비율 그대로 보여 준다:
 * 폭 = (바깥 칸 높이 100cqh − 버튼 줄) × 비율. 바깥 칸 폭(100%)을 넘지 않고 최소 폭 아래로 줄지 않는다.
 * 비율이 숫자가 아니거나 0 이하이면 폭을 건드리지 않는다 (100%).
 */
export function popupFitWidth(ratio: number): string {
  if (!Number.isFinite(ratio) || ratio <= 0) return "100%";
  return `min(100%, max(${POPUP_MIN_WIDTH}px, calc((100cqh - ${POPUP_ROW}px) * ${ratio.toFixed(4)})))`;
}
