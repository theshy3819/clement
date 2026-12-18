import type { NextRequest } from "next/server";
import { AppError } from "./errors";

/**
 * 변경 요청(POST/PATCH/PUT/DELETE)이 우리 사이트에서 보낸 것인지 Origin 으로 확인한다 (CSRF 방지).
 * 쿠키로 로그인 상태를 판단하는 API 는 모두 이걸 먼저 호출한다.
 */
export function assertSameOrigin(req: NextRequest) {
  if (req.method === "GET" || req.method === "HEAD") return;
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  let ok = false;
  try {
    ok = !!origin && !!host && new URL(origin).host === host;
  } catch {
    ok = false;
  }
  if (!ok) throw new AppError(403, "FORBIDDEN_ORIGIN", "허용되지 않은 요청입니다.");
}

/**
 * 요청 본문(JSON)을 읽는다. req.json() 은 깨진 UTF-8 을 '�' 로 바꿔 그대로 넘기므로
 * (예: Windows curl 이 CP949 한글을 보낸 경우) 엄격하게 디코딩해 깨진 글자는 400 으로 거절한다.
 */
export async function readJson(req: Request): Promise<unknown> {
  const buf = await req.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    throw new AppError(400, "BAD_ENCODING", "글자가 깨져 있습니다. UTF-8 로 보내 주세요.");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new AppError(400, "BAD_JSON", "요청 형식이 올바르지 않습니다.");
  }
}
