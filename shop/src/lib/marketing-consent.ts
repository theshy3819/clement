// 마케팅 수신 동의 (이메일 · 문자 따로). 서버·화면 공용, 부수효과 없음.
// 예전에는 동의가 하나(marketing_agreed_at)였다. 그때 동의한 회원은 이메일·문자 둘 다 동의한 것으로 읽는다.
// 지금은 이메일(marketing_email_agreed_at)·문자(marketing_sms_agreed_at)를 따로 적고,
// 예전 칸에는 '둘 중 하나라도 동의한 가장 이른 시각'을 같이 적어 둔다 (없으면 null).

export type MarketingColumns = {
  marketingAgreedAt: Date | null;
  marketingEmailAgreedAt: Date | null;
  marketingSmsAgreedAt: Date | null;
};

/** 수신 동의 시각. null 이면 동의하지 않음 */
export type MarketingConsent = { email: Date | null; sms: Date | null };

/** 저장된 값 → 이메일·문자 동의 시각. 예전 칸만 채워진 회원(나누기 전에 동의)은 둘 다 그 시각으로 본다 */
export function marketingConsent(row: MarketingColumns): MarketingConsent {
  const legacy = row.marketingAgreedAt && !row.marketingEmailAgreedAt && !row.marketingSmsAgreedAt ? row.marketingAgreedAt : null;
  return { email: row.marketingEmailAgreedAt ?? legacy, sms: row.marketingSmsAgreedAt ?? legacy };
}

/**
 * 회원이 고른 값으로 저장할 칸을 만든다. 이미 동의해 둔 쪽은 처음 동의한 시각을 그대로 두고, 새로 동의한 쪽만 now 를 적는다.
 * cur 를 주지 않으면 새 회원 (가입).
 */
export function marketingColumns(want: { email: boolean; sms: boolean }, now: Date, cur?: MarketingColumns): MarketingColumns {
  const had = cur ? marketingConsent(cur) : { email: null, sms: null };
  const email = want.email ? (had.email ?? now) : null;
  const sms = want.sms ? (had.sms ?? now) : null;
  const any = email && sms ? (email < sms ? email : sms) : (email ?? sms);
  return { marketingAgreedAt: any, marketingEmailAgreedAt: email, marketingSmsAgreedAt: sms };
}
