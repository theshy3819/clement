// 최근 본 상품: 이 브라우저(localStorage)에만 상품 번호를 최신순으로 적어 둔다. 서버에는 저장하지 않는다.
import { STORAGE } from "@/lib/app-keys";

const KEY = STORAGE.recentProducts;
export const RECENT_MAX = 20;

export function readRecent(): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string" && /^\d{1,10}$/.test(v)).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

const write = (ids: string[]) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // 저장 공간이 막힌 브라우저(사생활 보호 모드 등)에서는 기록하지 않는다
  }
};

/** 방금 본 상품을 맨 앞에 */
export const recordRecent = (id: string) => write([id, ...readRecent().filter((v) => v !== id)].slice(0, RECENT_MAX));
export const clearRecent = () => write([]);
