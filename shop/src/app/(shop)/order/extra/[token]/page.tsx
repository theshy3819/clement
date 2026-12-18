import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ExtraPayClient } from "@/components/shop/ExtraPayClient";
import { Container, PageTitle, Skeleton, btn } from "@/components/shop/ui";
import { won } from "@/lib/format";
import { hasOpenRequestAttempt, paymentRequestByToken } from "@/lib/server/payment-requests";
import { cardProviderId, methodAvailable } from "@/lib/server/payments/config";
import { EXTRA_PAY_NOTES, isPayNote } from "@/lib/server/payments/return-url";
import { getSettings } from "@/lib/server/settings";

// 주소의 토큰이 곧 결제 권한이다: 검색에 걸리지 않게 하고, 다른 사이트로 나갈 때 주소를 넘기지 않는다
export const metadata: Metadata = { title: "추가 결제", referrer: "no-referrer", robots: { index: false, follow: false } };

/**
 * 추가 결제 화면. 쇼핑몰이 보낸 추가 결제 요청의 링크로 들어온다 (로그인하지 않아도 된다).
 * 주문번호·금액·안내만 보인다. 받는 분 이름·주소·연락처는 보이지 않는다.
 */
export default function ExtraPayPage(props: PageProps<"/order/extra/[token]">) {
  return (
    <Container size="narrow">
      <PageTitle>추가 결제</PageTitle>
      <Suspense fallback={<Skeleton className="h-64" />}>
        <ExtraPay {...props} />
      </Suspense>
    </Container>
  );
}

async function ExtraPay({ params, searchParams }: PageProps<"/order/extra/[token]">) {
  const { token } = await params;
  const view = await paymentRequestByToken(token);
  if (!view) notFound();
  const query = await searchParams;

  const summary = (label: string, amount: number | null) => (
    <div className="rounded-xl bg-[#f8f8fa] px-5 py-4">
      <p className="text-[12px] text-sub">주문번호</p>
      <p className="font-mono text-[15px] font-bold tracking-wide text-ink">{view.orderNo}</p>
      {amount != null && (
        <p className="mt-2 text-[14px] text-ink">
          {label} · <b>{won(amount)}</b>
        </p>
      )}
    </div>
  );

  if (view.state !== "open") {
    return (
      <div className="space-y-5 pb-16">
        {summary("결제한 금액", view.state === "paid" ? view.amount : null)}
        <p role="status" className={`rounded-xl px-5 py-4 text-[14px] font-semibold leading-6 ${view.state === "paid" ? "bg-brand-soft text-brand" : "bg-[#f8f8fa] text-ink"}`}>
          {view.state === "paid" ? "추가 결제가 완료되었습니다. 감사합니다." : "이 추가 결제 요청은 더 이상 필요하지 않습니다. 결제하실 금액이 없습니다."}
        </p>
        <Link href="/" className={`${btn.outline} w-full`}>
          쇼핑몰 첫 화면으로
        </Link>
      </div>
    );
  }

  const [{ pay }, tried] = await Promise.all([getSettings(), hasOpenRequestAttempt(view.requestId)]);
  const card = await methodAvailable("card", pay);
  // 무통장 주문은 주문 때 안내한 계좌로, 그 밖에는 쇼핑몰의 입금 계좌로 안내한다
  const bankAccounts = view.orderBankAccount ? [view.orderBankAccount] : pay.bank ? pay.bankAccounts : [];
  const retry = query.retry === "1";
  const returnNote = retry && isPayNote(query.pg) ? EXTRA_PAY_NOTES[query.pg] : undefined;
  return (
    <div className="space-y-5 pb-16">
      {summary("추가로 결제하실 금액", view.amount)}
      {view.message && (
        <div className="rounded-xl border border-line px-5 py-4">
          <p className="text-[12px] font-bold text-sub">쇼핑몰 안내</p>
          <p className="mt-1 whitespace-pre-line break-words text-[14px] leading-6 text-ink">{view.message}</p>
        </div>
      )}
      <ExtraPayClient key={view.amount} token={token} amount={view.amount} card={card} demo={card && cardProviderId(pay) === "mock"} bankAccounts={bankAccounts} retry={retry} tried={tried} returnNote={returnNote} />
    </div>
  );
}
