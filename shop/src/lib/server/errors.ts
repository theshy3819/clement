import { unstable_rethrow } from "next/navigation";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { withJosa } from "@/lib/josa";

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new AppError(404, "NOT_FOUND", `${withJosa(what, "을/를")} 찾을 수 없습니다.`);
export const badRequest = (message: string, details?: unknown) => new AppError(400, "BAD_REQUEST", message, details);
export const tooMany = (message: string) => new AppError(429, "TOO_MANY_REQUESTS", message);
export const conflict = (code: string, message: string, details?: unknown) => new AppError(409, code, message, details);

/** Route Handler 공통 에러 처리: AppError/ZodError 는 그대로 응답, 나머지는 500 으로 숨긴다. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    // Next 가 흐름 제어용으로 던지는 내부 오류(빌드 때 미리 그리기를 멈추는 신호, redirect·notFound)는 삼키지 않고 그대로 올린다.
    // 삼키면 빌드 로그에 라우트마다 오류가 찍히고 500 응답으로 바뀐다
    unstable_rethrow(e);
    if (e instanceof AppError) {
      return NextResponse.json({ error: { code: e.code, message: e.message, details: e.details } }, { status: e.status });
    }
    if (e instanceof ZodError) {
      // 스키마에 한국어 안내 문구를 적어 둔 칸이 있으면 그 문구로 어느 칸이 틀렸는지 알려 준다
      const message = e.issues.find((i) => /[가-힣]/.test(i.message))?.message ?? "입력값을 확인해 주세요.";
      return NextResponse.json(
        { error: { code: "VALIDATION_ERROR", message, details: e.issues } },
        { status: 400 },
      );
    }
    console.error(e);
    return NextResponse.json({ error: { code: "INTERNAL", message: "일시적인 오류가 발생했습니다." } }, { status: 500 });
  }
}
