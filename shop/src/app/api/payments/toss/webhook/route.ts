import { NextResponse, type NextRequest } from "next/server";
import { handleWebhook } from "@/lib/server/payments/service";
import { clientIp, hit } from "@/lib/server/rate-limit";

/** 웹훅 본문 한도. 결제 한 건의 내용은 수 KB 다 */
const MAX_BODY = 256 * 1024;

// 결제 조회와 주문 반영까지 한 요청에서 끝낸다 (결제사는 10초 안에 200 을 기다리고, 늦으면 다시 보낸다 — 다시 와도 한 번만 처리된다)
export const maxDuration = 30;

/**
 * 토스페이먼츠 웹훅 수신 (개발자센터 > 웹훅에 이 주소를 등록한다: https://도메인/api/payments/toss/webhook).
 * - 보안 키를 설정한 상점은 서명이 맞는 요청만 받는다.
 * - 본문에 적힌 금액·상태는 쓰지 않는다. 결제 키로 결제사에 다시 조회한 값만 반영한다.
 * - 같은 이벤트는 한 번만 처리한다 (payment_events). 처리에 실패하면 500 으로 답해 다시 받는다.
 */
export async function POST(req: NextRequest) {
  // 밖에서 누구나 부를 수 있는 주소다. 한 곳에서 몰아 보내는 요청은 받지 않는다
  if ((await hit(`pay-webhook:${clientIp(req.headers)}`, 60_000)) > 300) return NextResponse.json({ ok: false }, { status: 429 });
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_BODY) return NextResponse.json({ ok: false }, { status: 413 });
  const raw = await req.text();
  if (!raw || raw.length > MAX_BODY) return NextResponse.json({ ok: false }, { status: 400 });
  try {
    const out = await handleWebhook("toss", raw, req.headers);
    return NextResponse.json({ ok: out.status === 200, result: out.result }, { status: out.status });
  } catch (e) {
    console.error("[payments] 웹훅 오류", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
