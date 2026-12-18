// 사업자 정보 표시 (푸터·관리자 점검 공용). 서버·클라이언트 어디서나 쓸 수 있게 다른 모듈을 가져오지 않는다.
// 통신판매업자는 상호·대표자·주소·전화번호·전자우편·사업자등록번호·통신판매업 신고번호를 화면에 표시해야 한다.

export type CompanyInfo = {
  name: string;
  ceo: string;
  bizNo: string;
  mailOrderNo: string;
  address: string;
  tel: string;
  email: string;
  hours: string;
  privacyOfficer: string;
  /** 구매안전서비스 안내 문구·확인 주소 (선택. 푸터가 따로 그린다) */
  escrowText?: string;
  escrowUrl?: string;
};

/** 푸터에 꼭 있어야 하는 항목 (비어 있으면 관리자 대시보드가 알린다) */
export const REQUIRED_COMPANY_FIELDS = [
  { key: "name", label: "상호" },
  { key: "ceo", label: "대표자" },
  { key: "bizNo", label: "사업자등록번호" },
  { key: "mailOrderNo", label: "통신판매업 신고번호" },
  { key: "address", label: "사업장 주소" },
  { key: "tel", label: "전화번호" },
  { key: "email", label: "이메일" },
] as const satisfies readonly { key: keyof CompanyInfo; label: string }[];

/** 비어 있는 필수 항목의 이름 */
export function missingCompanyFields(c: CompanyInfo): string[] {
  return REQUIRED_COMPANY_FIELDS.filter((f) => !c[f.key].trim()).map((f) => f.label);
}

export type CompanyLine = { label: string; value: string; /** 값 옆에 붙는 바깥 링크 (사업자정보 확인) */ link?: { href: string; text: string } }[];

/**
 * 공정거래위원회 사업자정보 조회 주소. 사업자등록번호에서 숫자만 뽑아 붙인다.
 * 숫자가 10자리가 아니면(잘못 적은 번호) 링크를 만들지 않는다
 */
export function bizLookupUrl(bizNo: string): string | null {
  const digits = bizNo.replace(/\D/g, "");
  return digits.length === 10 ? `https://www.ftc.go.kr/bizCommPop.do?wrkr_no=${digits}` : null;
}

/**
 * 푸터의 사업자 정보 줄. 줄마다 채운 항목만 담고, 다 빈 줄은 뺀다.
 * 1줄: 상호·대표 / 2줄: 사업자등록번호·통신판매업 / 3줄: 주소 / 4줄: 전화·이메일·개인정보보호책임자
 */
export function companyLines(c: CompanyInfo): CompanyLine[] {
  const row = (...items: [string, string][]): CompanyLine => items.filter(([, v]) => v.trim()).map(([label, value]) => ({ label, value: value.trim() }));
  const lookup = bizLookupUrl(c.bizNo);
  return [
    row(["상호", c.name], ["대표", c.ceo]),
    row(["사업자등록번호", c.bizNo], ["통신판매업 신고번호", c.mailOrderNo]).map((item) =>
      item.label === "사업자등록번호" && lookup ? { ...item, link: { href: lookup, text: "사업자정보 확인" } } : item,
    ),
    row(["주소", c.address]),
    row(["전화", c.tel], ["이메일", c.email], ["개인정보보호책임자", c.privacyOfficer]),
  ].filter((line) => line.length > 0);
}
