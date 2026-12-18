// datetime-local 입력값 ↔ ISO. 관리자가 어디서 열든 한국 시간으로 보이고 저장되도록 +09:00 로 고정한다.
export const toKstInput = (iso: string | Date | null | undefined) =>
  iso ? new Date(new Date(iso).getTime() + 9 * 3600_000).toISOString().slice(0, 16) : "";
export const fromKstInput = (v: string) => (v ? new Date(`${v}:00+09:00`).toISOString() : null);
