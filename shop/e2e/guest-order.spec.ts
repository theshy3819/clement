// 비회원 주문: 데모 카드결제(결제하기 → 결제 승인)로 사고, 다른 브라우저에서 주문번호 + 휴대폰으로 조회한다
import { expect, test } from "@playwright/test";
import { buyNow, choosePayment, fillCheckout, hydrated, isolate, openOrderableProduct, orderNoOf, randomPhone, shown } from "./support/shop";

test("비회원 데모 카드결제 주문과 주문 조회", async ({ browser }) => {
  const guest = { name: "이비회원", phone: randomPhone() };
  let orderNo = "";

  await test.step("비회원으로 주문서까지", async () => {
    const context = await browser.newContext();
    await isolate(context);
    const page = await context.newPage();

    await openOrderableProduct(page);
    await buyNow(page);

    await fillCheckout(page, guest);
    await choosePayment(page, "카드결제");
    await page.getByRole("checkbox", { name: /개인정보 수집·이용에 동의합니다/ }).check();
    await page.getByRole("checkbox", { name: /구매에 동의합니다/ }).check();
    await page.getByRole("button", { name: /결제하기$/ }).click();

    // 결제 화면: 데모 결제는 [결제하기] 로 연습용 결제창을 열고 [결제 승인] 으로 끝낸다
    await page.waitForURL((url) => url.pathname.startsWith("/order/pay/"));
    orderNo = orderNoOf(page);
    await expect(shown(page.getByText("데모 결제"))).toBeVisible();
    const pay = page.getByRole("button", { name: /결제하기$/ });
    await hydrated(pay);
    await pay.click();
    await page.getByRole("region", { name: "데모 결제창" }).getByRole("button", { name: "결제 승인" }).click();

    await page.waitForURL((url) => url.pathname === "/order/complete");
    await expect(page.getByRole("heading", { name: "주문이 완료되었습니다" })).toBeVisible();
    await expect(shown(page.getByText(orderNo))).toBeVisible();
    await context.close();
  });

  await test.step("다른 브라우저에서 주문번호와 휴대폰으로 조회", async () => {
    const context = await browser.newContext();
    await isolate(context);
    const page = await context.newPage();

    await page.goto("/orders/lookup");
    const submit = page.getByRole("button", { name: "조회하기" });
    await hydrated(submit);
    await shown(page.getByLabel(/^주문번호/)).fill(orderNo);
    await shown(page.getByLabel(/^주문자 휴대폰/)).fill(guest.phone);
    await submit.click();

    const found = shown(page.getByLabel("조회한 주문"));
    await expect(shown(found.getByText(orderNo))).toBeVisible();
    await expect(shown(found.getByText("결제 완료"))).toBeVisible();
    await context.close();
  });
});
