// 테스트가 같이 쓰는 화면 조작. 상품 이름·번호·가격은 데모 데이터가 바뀌면 달라지므로 어디에도 적지 않는다.
import { randomBytes, randomInt } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { CREDS_FILE, E2E_BASE_URL } from "./env";

/** 주소 검색이 돌려줄 가짜 주소 */
export const TEST_ADDRESS = { zipcode: "04524", address: "서울 중구 세종대로 110" };

/** 이번 실행의 테스트 관리자 계정 (serve.ts 가 만든다) */
export function adminCreds(): { email: string; password: string } {
  return (JSON.parse(readFileSync(CREDS_FILE, "utf8")) as { admin: { email: string; password: string } }).admin;
}

/** 영문·숫자가 모두 든 임의 비밀번호 */
export const randomPassword = () => `${randomBytes(12).toString("base64url")}a1`;
/** 임의 휴대폰 번호 (010-0000-0000 꼴) */
export const randomPhone = () => `010-${randomInt(1000, 10000)}-${randomInt(1000, 10000)}`;
export const randomEmail = (who: string) => `e2e-${who}-${randomBytes(4).toString("hex")}@shop-e2e.test`;

/**
 * 바깥 서비스 없이 돌게 한다.
 * - 우리 서버가 아닌 주소로 나가는 요청은 모두 끊는다 (우편번호 스크립트, 분석 도구 등).
 * - 주소 검색(lib/client/postcode.ts)은 window.daum.Postcode 가 있으면 스크립트를 받지 않고 그것을 쓴다.
 *   그 자리에 '열자마자 TEST_ADDRESS 를 고른' 가짜를 둔다. 앱 코드는 고치지 않았다.
 */
export async function isolate(context: BrowserContext) {
  await context.route(
    (url) => url.origin !== E2E_BASE_URL,
    (route) => route.abort(),
  );
  await context.addInitScript((picked) => {
    class Postcode {
      constructor(private opts: { oncomplete: (d: Record<string, string>) => void }) {}
      embed() {
        this.opts.oncomplete({ zonecode: picked.zipcode, roadAddress: picked.address, jibunAddress: "", buildingName: "" });
      }
    }
    (window as unknown as { daum: unknown }).daum = { Postcode };
  }, TEST_ADDRESS);
}

/**
 * 지금 보이는 첫 번째. getByLabel·getByText 는 숨은 요소도 집으므로 이것으로 감싼다 (getByRole 은 숨은 요소를 보지 않는다).
 * 숨은 짝이 생기는 까닭: 좁은 화면용으로 숨겨 둔 같은 글이 있고, 운영 빌드에서는 늦게 도착한 서버 렌더 조각이
 * 화면에 이미 그려진 폼과 따로 숨은 채 남기도 한다 (그때그때 다르다).
 */
export const shown = (target: Locator) => target.filter({ visible: true }).first();

/** 화면이 React 에 붙을 때까지 기다린다 (붙기 전에 누른 버튼·고른 옵션은 아무 일도 하지 않는다) */
export async function hydrated(target: Locator) {
  await expect(target).toBeVisible();
  await expect
    .poll(() => target.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactProps"))), { message: "화면이 아직 동작할 준비가 되지 않았습니다" })
    .toBe(true);
}

/**
 * 첫 화면에서 지금 살 수 있는 첫 상품의 상세 화면을 연다.
 * 품절·가격 문의 상품은 건너뛴다. 옵션이 있으면 단계마다 살 수 있는 첫 항목을 고른다 (최소 수량은 화면이 알아서 채운다).
 */
export async function openOrderableProduct(page: Page) {
  await page.goto("/");
  const links = page.getByRole("main").locator('a[href^="/product/"]').filter({ visible: true });
  await expect(links.first()).toBeVisible();
  const hrefs = [...new Set(await links.evaluateAll((els) => els.map((a) => a.getAttribute("href") ?? "")))].filter(Boolean);

  for (const [i, href] of hrefs.slice(0, 12).entries()) {
    // 첫 상품은 사람처럼 목록에서 눌러 들어간다
    if (i === 0) await links.first().click();
    else await page.goto(href);
    await page.waitForURL((url) => url.pathname.startsWith("/product/"));
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();

    const buy = page.getByRole("button", { name: "바로 구매" });
    if (!(await buy.isVisible())) continue;
    await hydrated(buy);

    const picked = page.getByRole("list", { name: "선택한 상품" });
    if (!(await picked.isVisible())) {
      // 옵션 상품: 구매 상자 안의 옵션 칸을 앞에서부터 고른다. 마지막 단계를 고르면 '선택한 상품' 줄이 생긴다
      const selects = buy.locator("xpath=ancestor::div[.//select][1]").getByRole("combobox");
      const count = await selects.count();
      for (let level = 0; level < count && !(await picked.isVisible()); level++) {
        const select = selects.nth(level);
        if (await select.isDisabled()) break;
        const value = await select.locator("option:not([disabled])").evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value).find((v) => v !== "") ?? "");
        if (!value) break;
        await select.selectOption(value);
      }
      if (!(await picked.isVisible())) continue;
    }
    return;
  }
  throw new Error("첫 화면에서 지금 살 수 있는 상품을 찾지 못했습니다.");
}

/**
 * 상품 상세에서 '바로 구매' 를 눌러 주문서까지 간다.
 * 비회원은 로그인 화면을 한 번 거친다 (비회원 주문 기본 설정 login_first). 거기서 '비회원으로 주문하기' 를 누른다.
 */
export async function buyNow(page: Page) {
  await page.getByRole("button", { name: "바로 구매" }).click();
  const form = page.getByRole("heading", { name: "주문자 정보" });
  const asGuest = page.getByRole("link", { name: "비회원으로 주문하기" });
  await expect(form.or(asGuest)).toBeVisible();
  if (await asGuest.isVisible()) await asGuest.click();
  await expect(form).toBeVisible();
}

/** 주문서의 주문자·배송지를 채운다 (받는 분은 '주문자와 같음' 그대로) */
export async function fillCheckout(page: Page, who: { name: string; phone: string }) {
  await expect(page.getByRole("heading", { name: "주문자 정보" })).toBeVisible();
  const name = shown(page.getByLabel(/^이름/));
  await hydrated(name);
  await name.fill(who.name);
  await shown(page.getByLabel(/^휴대폰/)).fill(who.phone);

  await page.getByRole("button", { name: "주소 검색" }).click();
  await expect(shown(page.getByLabel("우편번호"))).toHaveValue(TEST_ADDRESS.zipcode);
  await expect(shown(page.getByLabel("기본 주소"))).toHaveValue(TEST_ADDRESS.address);
  await shown(page.getByLabel("상세 주소")).fill("101동 1001호");
}

/** 결제 수단을 고른다 */
export async function choosePayment(page: Page, label: "무통장입금" | "카드결제") {
  const group = page.getByRole("radiogroup", { name: "결제 수단" });
  await shown(group.getByText(label, { exact: true })).click();
  await expect(group.getByRole("radio", { name: label, exact: true })).toBeChecked();
}

/** 주소의 orderNo (주문 완료 화면은 ?orderNo=, 결제 화면은 /order/pay/주문번호) */
export function orderNoOf(page: Page): string {
  const url = new URL(page.url());
  const no = url.searchParams.get("orderNo") ?? decodeURIComponent(url.pathname.split("/").pop() ?? "");
  expect(no, "주소에서 주문번호를 읽지 못했습니다").toMatch(/\S{6,}/);
  return no;
}
