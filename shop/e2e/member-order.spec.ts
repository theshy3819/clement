// 돈이 오가는 기본 길: 가입 → 상품 → 주문서 → 무통장 주문 → 관리자 입금 확인 → 출고 → 고객 주문 상세에 운송장
import { expect, test } from "@playwright/test";
import { E2E_BANK_ACCOUNT } from "./support/env";
import { adminCreds, buyNow, choosePayment, fillCheckout, hydrated, isolate, openOrderableProduct, orderNoOf, randomEmail, randomPassword, randomPhone, shown } from "./support/shop";

const TRACKING_NO = "E2E-1234567890";

test("회원 가입부터 무통장 주문, 입금 확인, 출고까지", async ({ browser }) => {
  const customer = await browser.newContext();
  await isolate(customer);
  const page = await customer.newPage();
  const buyer = { email: randomEmail("buyer"), password: randomPassword(), name: "김테스트", phone: randomPhone() };
  let orderNo = "";

  await test.step("회원 가입", async () => {
    await page.goto("/join");
    const submit = page.getByRole("button", { name: "가입하기" });
    await hydrated(submit);
    await shown(page.getByLabel(/^이메일/)).fill(buyer.email);
    await shown(page.getByLabel(/^비밀번호(?! 확인)/)).fill(buyer.password);
    await shown(page.getByLabel(/^비밀번호 확인/)).fill(buyer.password);
    await shown(page.getByLabel(/^이름/)).fill(buyer.name);
    await shown(page.getByLabel(/^휴대폰/)).fill(buyer.phone);
    // 필수 동의 셋만 누른다 (광고 수신은 선택이라 두지 않아도 가입된다)
    await page.getByRole("checkbox", { name: /이용약관 동의/ }).check();
    await page.getByRole("checkbox", { name: /개인정보 수집·이용 동의/ }).check();
    await page.getByRole("checkbox", { name: /만 14세 이상입니다/ }).check();
    await submit.click();
    await page.waitForURL((url) => url.pathname !== "/join");
    // 가입하면 바로 로그인된 상태다
    await page.goto("/mypage");
    await expect(page).toHaveURL(/\/mypage$/);
    await expect(shown(page.getByText(buyer.name))).toBeVisible();
  });

  await test.step("상품을 골라 주문서로", async () => {
    await openOrderableProduct(page);
    await buyNow(page);
    await expect(page).toHaveURL(/\/checkout/);
  });

  await test.step("주문서 작성 후 무통장입금으로 주문", async () => {
    await fillCheckout(page, buyer);
    await choosePayment(page, "무통장입금");
    await expect(shown(page.getByText(E2E_BANK_ACCOUNT))).toBeVisible();
    await page.getByRole("checkbox", { name: /구매에 동의합니다/ }).check();
    await page.getByRole("button", { name: /주문하기$/ }).click();

    await page.waitForURL((url) => url.pathname === "/order/complete");
    orderNo = orderNoOf(page);
    await expect(page.getByRole("heading", { name: "주문이 접수되었습니다" })).toBeVisible();
    await expect(shown(page.getByText("입금 대기"))).toBeVisible();
    // 입금 안내: 계좌와 입금 기한
    await expect(page.getByRole("heading", { name: "입금 안내" })).toBeVisible();
    await expect(shown(page.getByText(E2E_BANK_ACCOUNT))).toBeVisible();
    await expect(shown(page.getByText("입금 기한"))).toBeVisible();
  });

  await test.step("관리자: 입금 확인 후 운송장을 넣어 출고", async () => {
    const staff = await browser.newContext();
    await isolate(staff);
    const admin = await staff.newPage();
    const creds = adminCreds();

    await admin.goto("/admin/login");
    const login = admin.getByRole("button", { name: "로그인" });
    await hydrated(login);
    await shown(admin.getByLabel("이메일")).fill(creds.email);
    await shown(admin.getByLabel("비밀번호")).fill(creds.password);
    await login.click();
    await admin.waitForURL((url) => url.pathname === "/admin");

    await admin.goto(`/admin/orders/${encodeURIComponent(orderNo)}`);
    const all = admin.getByRole("checkbox", { name: "모두 선택" });
    await hydrated(all);

    // 입금 확인: 상품을 골라 [입금]. 결제상세의 '받은 금액' 이 0원에서 주문 금액으로 바뀐다
    const received = admin.locator('dt:text-is("받은 금액") + dd').filter({ visible: true });
    await expect(received).toHaveText("0원");
    await all.check();
    await admin.getByRole("button", { name: "입금", exact: true }).click();
    await expect(admin.getByRole("status").filter({ hasText: "입금 처리했습니다." })).toBeVisible();
    await expect(received).toHaveText(/^[1-9][\d,]*원$/);

    // 출고: 상품을 골라 [배송] → 운송장번호
    await all.check();
    await admin.getByRole("button", { name: "배송", exact: true }).click();
    const dialog = admin.getByRole("dialog");
    await shown(dialog.getByLabel(/^운송장번호/)).fill(TRACKING_NO);
    await dialog.getByRole("button", { name: /^(출고|배송) 처리$/ }).click();
    await expect(dialog).toBeHidden();
    await expect(shown(admin.getByText(TRACKING_NO))).toBeVisible();

    await staff.close();
  });

  await test.step("고객: 주문 상세에 배송중과 운송장번호", async () => {
    await page.goto(`/mypage/orders/${encodeURIComponent(orderNo)}`);
    await expect(shown(page.getByText(orderNo))).toBeVisible();
    await expect(shown(page.getByText("배송중"))).toBeVisible();
    await expect(page.getByRole("heading", { name: "배송 조회" })).toBeVisible();
    await expect(shown(page.getByText(TRACKING_NO))).toBeVisible();
  });

  await customer.close();

  // 로그인하지 않은 회원이 '바로 구매' → 로그인 → 주문서로 이어지는지 (로그인 뒤 다시 로그인 화면으로 튕기던 문제를 막는다)
  await test.step("다른 브라우저: 바로 구매 → 로그인 → 주문서", async () => {
    const context = await browser.newContext();
    await isolate(context);
    const again = await context.newPage();
    await openOrderableProduct(again);
    await again.getByRole("button", { name: "바로 구매" }).click();
    const login = again.getByRole("button", { name: "로그인" });
    await hydrated(login);
    await shown(again.getByLabel("이메일")).fill(buyer.email);
    await shown(again.getByLabel("비밀번호")).fill(buyer.password);
    await login.click();
    await expect(again.getByRole("heading", { name: "주문자 정보" })).toBeVisible();
    await expect(again).toHaveURL(/\/checkout$/);
    await context.close();
  });
});
