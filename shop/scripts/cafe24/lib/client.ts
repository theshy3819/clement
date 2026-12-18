// Cafe24 Admin API 클라이언트 (읽기 전용으로만 쓴다).
// - 인증: OAuth 2.0. access token 2시간, refresh token 2주. refresh 하면 refresh token 도 새로 바뀌므로 매번 저장한다.
// - 호출 한도: 버킷 40칸, 초당 2칸씩 비워짐 (응답 헤더 X-Api-Call-Limit: 사용/40). 넘치면 429.
//   그래서 요청은 한 번에 하나씩만 보내고, 버킷이 차오르면 쉬었다 간다.
// 규격 출처: https://apidocs.cafe24.com (2026-09-01 버전 문서 기준으로 작성. 실제 호출은 앱에 설정된 버전을 따른다)
import path from "node:path";
import { readJson, workDir, writeJson } from "./files";

export type Token = {
  access_token: string;
  refresh_token: string;
  /** 우리가 받은 시각 (ms). Cafe24 가 주는 expires_at 은 시간대 표시가 없어 쓰지 않는다 */
  obtained_at: number;
  scopes?: string[];
};

/**
 * 요청할 권한. 앱 설정에 없는 권한을 요청하면 승인이 거절된다(invalid_scope).
 * 개인정보(mall.read_privacy)는 개발자센터 화면에서 고를 수 없고 Cafe24 에 따로 신청해야 해서 기본에서 뺐다.
 * 승인받았으면 CAFE24_SCOPES 에 쉼표로 이어 적는다 (예: 기본 4개 + mall.read_privacy).
 */
const DEFAULT_SCOPES = ["mall.read_product", "mall.read_category", "mall.read_customer", "mall.read_community"];
export const SCOPES =
  process.env.CAFE24_SCOPES?.split(",")
    .map((s) => s.trim())
    .filter(Boolean) ?? DEFAULT_SCOPES;
export const PRIVACY_SCOPE = "mall.read_privacy";

const ACCESS_TTL_MS = 2 * 3600_000 - 5 * 60_000; // 2시간에서 5분 여유
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function config() {
  const need = (name: string) => {
    const v = process.env[name]?.trim();
    if (!v) throw new Error(`${name} 을(를) .env.local 에 설정하세요.`);
    return v;
  };
  const mallId = need("CAFE24_MALL_ID");
  return {
    mallId,
    clientId: need("CAFE24_CLIENT_ID"),
    clientSecret: need("CAFE24_CLIENT_SECRET"),
    redirectUri: need("CAFE24_REDIRECT_URI"),
    // 비워 두면 헤더를 보내지 않아 앱에 설정된 버전(개발자센터 > 버전관리)이 쓰인다. 앱 버전보다 예전 버전을 지정하면 400 이 난다
    apiVersion: process.env.CAFE24_API_VERSION?.trim() || "",
    base: `https://${mallId}.cafe24api.com/api/v2`,
  };
}

/** 쇼핑몰 주소 (상세설명 안의 상대 주소 사진을 찾을 때 기준). 독자 도메인이면 CAFE24_SHOP_URL 로 지정 */
export function shopUrl() {
  const url = process.env.CAFE24_SHOP_URL?.trim();
  const mallId = process.env.CAFE24_MALL_ID?.trim();
  if (!url && !mallId) throw new Error("CAFE24_MALL_ID 를 .env.local 에 설정하세요.");
  return url || `https://${mallId}.cafe24.com`;
}

const tokenFile = () => path.join(workDir(), "token.json");
export const loadToken = () => readJson<Token>(tokenFile());

export function authorizeUrl(state: string) {
  const c = config();
  const q = new URLSearchParams({ response_type: "code", client_id: c.clientId, state, redirect_uri: c.redirectUri, scope: SCOPES.join(",") });
  return `${c.base}/oauth/authorize?${q}`;
}

async function tokenRequest(body: Record<string, string>): Promise<Token> {
  const c = config();
  const res = await fetch(`${c.base}/oauth/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Cafe24 토큰 발급 실패 (HTTP ${res.status}): ${text.slice(0, 300)}`);
  const data = JSON.parse(text) as { access_token: string; refresh_token: string; scopes?: string[] };
  const token: Token = { access_token: data.access_token, refresh_token: data.refresh_token, obtained_at: Date.now(), scopes: data.scopes };
  writeJson(tokenFile(), token);
  return token;
}

/** 인증 코드(1분 유효, 한 번만 사용)를 토큰으로 바꿔 저장한다 */
export const exchangeCode = (code: string) => tokenRequest({ grant_type: "authorization_code", code, redirect_uri: config().redirectUri });

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
    url: string,
  ) {
    super(`Cafe24 API ${status} ${url}: ${body.slice(0, 300)}`);
  }
}

export class Cafe24 {
  private token: Token | null = loadToken();
  calls = 0;

  private async accessToken(force = false) {
    if (!this.token) throw new Error("Cafe24 토큰이 없습니다. 먼저 npx tsx --env-file-if-exists=.env.local scripts/cafe24/auth.ts 를 실행하세요.");
    if (force || Date.now() - this.token.obtained_at > ACCESS_TTL_MS) {
      try {
        this.token = await tokenRequest({ grant_type: "refresh_token", refresh_token: this.token.refresh_token });
      } catch (e) {
        throw new Error(`토큰을 갱신하지 못했습니다 (2주가 지났거나 앱 권한이 바뀜). npx tsx --env-file-if-exists=.env.local scripts/cafe24/auth.ts 를 다시 실행하세요.\n${e instanceof Error ? e.message : e}`);
      }
    }
    return this.token.access_token;
  }

  /** GET /api/v2/admin/<path>. 429 와 일시 오류는 기다렸다 다시 시도한다 */
  async get<T>(apiPath: string, params: Record<string, string | number | undefined> = {}): Promise<T> {
    const c = config();
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
    const url = `${c.base}/admin/${apiPath}${q.size ? `?${q}` : ""}`;
    let refreshed = false;
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
          headers: {
            Authorization: `Bearer ${await this.accessToken()}`,
            "Content-Type": "application/json",
            ...(c.apiVersion ? { "X-Cafe24-Api-Version": c.apiVersion } : {}),
          },
          signal: AbortSignal.timeout(60_000),
        });
      } catch (e) {
        // 네트워크 끊김·시간 초과
        if (attempt >= 5) throw e;
        await sleep(2000 * 2 ** attempt);
        continue;
      }
      this.calls++;
      const text = await res.text();

      if (res.status === 401 && !refreshed) {
        refreshed = true;
        await this.accessToken(true);
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        if (attempt >= 6) throw new ApiError(res.status, text, url);
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      if (!res.ok) throw new ApiError(res.status, text, url);

      // 버킷이 80% 넘게 찼으면 비워질 때까지 쉰다 (초당 2칸)
      const [used, cap] = (res.headers.get("x-api-call-limit") ?? "").split("/").map(Number);
      if (used && cap && used / cap >= 0.8) await sleep(3000);
      else if (used && cap && used / cap >= 0.5) await sleep(500);
      return JSON.parse(text) as T;
    }
  }
}
