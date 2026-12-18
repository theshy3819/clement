/** 후기 작성일: 관리자가 고른 날짜(YYYY-MM-DD, 한국 날짜)를 시각으로 바꾼다 */

const KST = 9 * 3_600_000;

/** 한국 날짜 'YYYY-MM-DD' */
export const kstYmd = (d: Date) => new Date(d.getTime() + KST).toISOString().slice(0, 10);

/** 달력에 있는 날짜인지 (2026-02-30 같은 값은 아니다) */
export function isRealYmd(ymd: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  const d = new Date(`${ymd}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === ymd;
}

/** 고른 날짜 + timeFrom 의 한국 시각. 같은 날 안의 순서는 원래 시각을 따른다 */
export function reviewDateAt(ymd: string, timeFrom: Date) {
  const t = new Date(timeFrom.getTime() + KST).toISOString().slice(11, 23);
  return new Date(`${ymd}T${t}+09:00`);
}
