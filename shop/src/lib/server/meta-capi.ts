// 메타 전환 API (Conversions API). 브라우저 픽셀과 같은 이벤트를 서버에서도 보낸다.
// 규격: https://developers.facebook.com/docs/marketing-api/conversions-api (Graph API v27.0, 2026-12 확인)
//
//   픽셀 ID                       관리자 > 외부 서비스 연결 (없으면 NEXT_PUBLIC_META_PIXEL_ID). 브라우저 픽셀과 같은 값
//   META_CAPI_TOKEN               전환 API 액세스 토큰. 없으면 아무것도 보내지 않는다
//   META_CAPI_TEST_EVENT_CODE     (선택) 이벤트 관리자 '테스트 이벤트' 코드. 확인이 끝나면 지운다
//
// - 중복 제거: 브라우저 픽셀의 eventID 와 같은 event_id + 같은 이벤트 이름으로 보낸다.
// - 개인정보: 이메일·전화번호·회원번호는 정규화한 뒤 SHA-256 으로 바꿔 보낸다. 원문은 보내지도, 로그에 남기지도 않는다.
// - 전송 실패가 주문·결제를 막지 않도록 응답 뒤에 보내고(after), 예외는 밖으로 던지지 않는다.
import { createHash } from "node:crypto";
import { after } from "next/server";
import { metaPixelIdOf } from "@/lib/server/integrations";
import { getSettings } from "@/lib/server/settings";

const GRAPH_VERSION = "v27.0";
const TIMEOUT_MS = 8_000;

/** 요청에서 읽어 둔 방문자 정보 (해시하지 않는 값들). 주문에도 저장해 결제 확정 때 쓴다 */
/** skip: 관리자 브라우저에서 만든 주문이라 구매 전환을 보내지 않는다 */
export type MetaTracking = { fbp?: string; fbc?: string; ip?: string; ua?: string; url?: string; skip?: boolean };

/** 해시해서 보낼 고객 정보 (원문) */
export type MetaPerson = { email?: string | null; phone?: string | null; externalId?: string | number | null };

export type MetaServerEvent = {
  event_name: string;
  event_time: number;
  event_id: string;
  action_source: "website";
  event_source_url?: string;
  user_data: Record<string, string | string[]>;
  custom_data?: Record<string, unknown>;
};

type Config = { pixelId: string; token: string; testCode: string };

/** 픽셀 ID 는 관리자 > 외부 서비스 연결의 값이 먼저, 없으면 환경변수. 토큰은 비밀값이라 환경변수에만 둔다 */
async function config(): Promise<Config | null> {
  const token = process.env.META_CAPI_TOKEN?.trim() ?? "";
  if (!token) return null;
  const pixelId = metaPixelIdOf((await getSettings()).integrations);
  if (!pixelId) return null;
  return { pixelId, token, testCode: process.env.META_CAPI_TEST_EVENT_CODE?.trim() ?? "" };
}

/** 전환 API 를 쓸 수 있는 서버인지 (토큰 유무만 빠르게 본다. 픽셀 ID 까지는 보낼 때 config() 가 확인한다) */
export const capiConfigured = () => !!process.env.META_CAPI_TOKEN?.trim();

const sha256 = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");

/** 이메일: 앞뒤 공백 제거 + 소문자 */
export function normalizeEmail(email: string) {
  const e = email.trim().toLowerCase();
  // 탈퇴·가짜 주소(@invalid)는 보내지 않는다
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) && !e.endsWith("@invalid") ? e : "";
}

/** 전화번호: 숫자만, 앞의 0 을 떼고 국가번호를 붙인다 (한국 82). 010-1234-5678 → 821012345678 */
export function normalizePhone(phone: string) {
  let d = phone.replace(/\D/g, "").replace(/^0+/, "");
  if (!d) return "";
  // 이미 국가번호가 붙은 번호(+82 10…, 82010…)는 그대로 두되 국가번호 뒤의 0 은 뗀다
  if (d.startsWith("82") && d.length >= 11) d = "82" + d.slice(2).replace(/^0+/, "");
  else d = "82" + d;
  return d.length >= 10 && d.length <= 15 ? d : "";
}

const FB_COOKIE = /^fb\.\d+\.\d+\.[\w-]+$/;

/** 요청의 쿠키·헤더에서 방문자 정보를 읽는다. url 은 이벤트가 일어난 화면 주소 (fbclid 가 있으면 fbc 를 만든다) */
export function trackingFrom(headers: Headers, cookie: (name: string) => string | undefined, url?: string | null): MetaTracking {
  const t: MetaTracking = {};
  const fbp = cookie("_fbp");
  if (fbp && FB_COOKIE.test(fbp)) t.fbp = fbp;
  const fbc = cookie("_fbc");
  if (fbc && FB_COOKIE.test(fbc)) t.fbc = fbc;
  // Vercel 은 x-forwarded-for 첫 값이 실제 접속 IP
  const ip = headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip")?.trim();
  if (ip && /^[0-9a-fA-F.:]+$/.test(ip)) t.ip = ip;
  const ua = headers.get("user-agent");
  if (ua) t.ua = ua.slice(0, 512);
  if (url) {
    try {
      const u = new URL(url);
      if (u.protocol === "https:" || u.protocol === "http:") {
        // 광고 클릭 ID 는 그대로(대소문자 유지) 쓴다. _fbc 쿠키가 아직 없을 때만 만든다
        const fbclid = u.searchParams.get("fbclid");
        if (!t.fbc && fbclid && /^[\w-]{1,500}$/.test(fbclid)) t.fbc = `fb.1.${Date.now()}.${fbclid}`;
        t.url = (u.origin + u.pathname + u.search).slice(0, 2000);
      }
    } catch {
      // 주소가 이상하면 뺀다
    }
  }
  return t;
}

/** 저장해 둔 값(jsonb)을 다시 읽을 때: 글자인 칸만 남긴다 */
export function trackingOf(raw: unknown): MetaTracking {
  const t: MetaTracking = {};
  if (!raw || typeof raw !== "object") return t;
  for (const k of ["fbp", "fbc", "ip", "ua", "url"] as const) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "string" && v) t[k] = v;
  }
  if ((raw as Record<string, unknown>).skip === true) t.skip = true;
  return t;
}

/** 이벤트 한 건의 본문을 만든다 (보내지는 않는다) */
export function buildEvent(input: {
  name: string;
  eventId: string;
  time?: Date;
  tracking: MetaTracking;
  person?: MetaPerson;
  custom?: Record<string, unknown>;
}): MetaServerEvent {
  const { tracking: t, person: p } = input;
  const user: Record<string, string | string[]> = {};
  const em = p?.email ? normalizeEmail(p.email) : "";
  const ph = p?.phone ? normalizePhone(p.phone) : "";
  if (em) user.em = [sha256(em)];
  if (ph) user.ph = [sha256(ph)];
  if (p?.externalId != null && p.externalId !== "") user.external_id = [sha256(String(p.externalId))];
  // 국내 쇼핑몰이라 고객 정보가 있으면 나라는 한국으로 본다
  if (em || ph) user.country = [sha256("kr")];
  // 아래 값은 해시하지 않는다
  if (t.ip) user.client_ip_address = t.ip;
  if (t.ua) user.client_user_agent = t.ua;
  if (t.fbp) user.fbp = t.fbp;
  if (t.fbc) user.fbc = t.fbc;
  return {
    event_name: input.name,
    event_time: Math.floor((input.time ?? new Date()).getTime() / 1000),
    event_id: input.eventId,
    action_source: "website",
    ...(t.url ? { event_source_url: t.url } : {}),
    user_data: user,
    ...(input.custom ? { custom_data: input.custom } : {}),
  };
}

/** 요청 본문 (테스트 이벤트 코드는 data 와 같은 층에 둔다) */
export const requestBody = (events: MetaServerEvent[], testCode = "") => ({ data: events, ...(testCode ? { test_event_code: testCode } : {}) });

/**
 * 전환 API 로 보낸다. 설정이 없으면 아무 일도 하지 않고, 실패해도 던지지 않는다.
 * 로그에는 이벤트 이름·ID 와 메타의 오류 내용만 남긴다 (토큰·고객 정보는 남기지 않는다).
 */
export async function sendEvents(events: MetaServerEvent[]): Promise<"sent" | "skipped" | "failed"> {
  if (!events.length) return "skipped";
  const c = await config();
  if (!c) return "skipped";
  const label = events.map((e) => `${e.event_name}(${e.event_id})`).join(", ");
  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${c.pixelId}/events?access_token=${encodeURIComponent(c.token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody(events, c.testCode)),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok) {
      // 성공도 한 줄 남긴다 (이벤트 이름·ID 만). 로그로 전송 여부를 확인할 수 있게
      console.log(`[meta-capi] ${label} 전송 완료${c.testCode ? " (테스트 코드 " + c.testCode + ")" : ""}`);
      return "sent";
    }
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string; code?: number; error_subcode?: number; fbtrace_id?: string } };
    const e = body.error ?? {};
    console.error(`[meta-capi] ${label} 전송 실패: HTTP ${res.status} code=${e.code ?? "-"} subcode=${e.error_subcode ?? "-"} trace=${e.fbtrace_id ?? "-"} ${(e.message ?? "").slice(0, 300)}`);
  } catch (e) {
    // fetch 오류 문구에는 주소(토큰)가 들어가지 않지만, 혹시 몰라 이름만 남긴다
    console.error(`[meta-capi] ${label} 전송 실패: ${e instanceof Error ? e.name : "오류"}`);
  }
  return "failed";
}

/** 응답을 보낸 뒤에 실행한다 (전환 API 때문에 주문·결제 응답이 늦어지지 않게). 요청 밖(스크립트 등)이면 바로 실행 */
export function queueCapi(job: () => Promise<unknown>) {
  if (!capiConfigured()) return;
  const run = () => job().catch((e) => console.error(`[meta-capi] 작업 실패: ${e instanceof Error ? e.name : "오류"}`));
  try {
    after(run);
  } catch {
    void run();
  }
}

/**
 * 연결 확인용: 이벤트 한 건을 바로 보내고 메타의 응답을 그대로 돌려준다 (관리자 > /api/admin/meta/check).
 * 토큰은 돌려주지 않는다. 설정 상태(픽셀 ID·토큰 유무·테스트 코드)도 같이 알려 준다.
 */
export async function checkCapi(event: MetaServerEvent) {
  const pixelId = metaPixelIdOf((await getSettings()).integrations);
  const token = process.env.META_CAPI_TOKEN?.trim() ?? "";
  const testCode = process.env.META_CAPI_TEST_EVENT_CODE?.trim() ?? "";
  const settings = { pixelId, pixelIdValid: /^\d+$/.test(pixelId), tokenSet: !!token, tokenLength: token.length, testEventCode: testCode || null, graphVersion: GRAPH_VERSION };
  if (!settings.pixelIdValid || !token) return { settings, sent: false as const, reason: "픽셀 ID 또는 토큰이 서버에 없습니다." };
  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${pixelId}/events?access_token=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(requestBody([event], testCode)),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const meta = (await res.json().catch(() => null)) as unknown;
    return { settings, sent: true as const, httpStatus: res.status, meta };
  } catch (e) {
    return { settings, sent: false as const, reason: `메타에 연결하지 못했습니다 (${e instanceof Error ? e.name : "오류"})` };
  }
}
