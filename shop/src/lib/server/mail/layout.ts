// 메일 공통 틀. 메일 프로그램마다 CSS 지원이 달라 표·인라인 스타일만 쓴다.
// 강조색은 상점 설정의 theme.brand 를 쓴다: 본문 조각(button 등)은 BRAND · ON_BRAND 자리표시를 적고, layout() 이 보낼 때 실제 색으로 바꾼다.
import { onColor, readableOnWhite, safeTheme } from "@/lib/theme";
import { getSettings } from "../settings";

/** 강조색 자리표시. layout() 을 거치면 설정의 브랜드 색으로 바뀐다 */
const BRAND = "var(--mail-brand)";
/** 강조색 바탕 위의 글자색 자리표시 (대표 색이 밝으면 어두운 글자) */
const ON_BRAND = "var(--mail-on-brand)";
/** 흰 바탕 위의 강조 글자색 자리표시 (대표 색이 너무 밝으면 읽히는 만큼 어둡게 한 색) */
const BRAND_TEXT = "var(--mail-brand-text)";

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
export const kst = (d: Date) =>
  d.toLocaleString("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" });

export const button = (href: string, label: string) =>
  `<a href="${esc(href)}" style="display:inline-block;background:${BRAND};color:${ON_BRAND};text-decoration:none;font-weight:700;font-size:14px;padding:12px 22px;border-radius:8px">${esc(label)}</a>`;

/** [라벨, 값] 표 */
export const rows = (items: [string, string][]) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;line-height:22px">${items
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 0;color:#888;width:96px;vertical-align:top">${esc(k)}</td><td style="padding:4px 0;color:#111">${esc(v)}</td></tr>`,
    )
    .join("")}</table>`;

export async function layout(title: string, body: string) {
  const { shopName, company, theme } = await getSettings();
  // 색은 넣기 전에 다시 검사한다 (설정 값이 그대로 style 속성에 들어간다)
  const { brand, ink } = safeTheme(theme);
  // 하단 사업자 정보 (적어 둔 항목만)
  const info = [
    company.name,
    company.ceo && `대표 ${company.ceo}`,
    company.bizNo && `사업자등록번호 ${company.bizNo}`,
    company.mailOrderNo && `통신판매업 ${company.mailOrderNo}`,
    company.address,
    company.tel && `고객센터 ${company.tel}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f4f4f6;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#111">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f6;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px">
<tr><td style="padding:24px 28px 8px;font-size:20px;font-weight:800;letter-spacing:1px;color:${BRAND_TEXT}">${esc(shopName)}</td></tr>
<tr><td style="padding:8px 28px 4px;font-size:19px;font-weight:700">${esc(title)}</td></tr>
<tr><td style="padding:12px 28px 28px;font-size:14px;line-height:22px">${body}</td></tr>
</table>
<p style="max-width:560px;margin:16px auto 0;font-size:11px;line-height:18px;color:#999">${info ? `${esc(info)}<br>` : ""}이 메일은 발신 전용입니다. 문의는 쇼핑몰 고객센터를 이용해 주세요.</p>
</td></tr></table></body></html>`;
  return html.replaceAll(BRAND_TEXT, readableOnWhite(brand)).replaceAll(ON_BRAND, onColor(brand, ink)).replaceAll(BRAND, brand);
}

/** HTML 을 못 보는 메일 프로그램용 글자 본문 */
export const plain = (lines: (string | false | null | undefined)[]) => lines.filter((l) => l !== false && l != null).join("\n");
