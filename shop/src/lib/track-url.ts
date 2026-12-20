// 택배사 목록과 배송조회 주소 만들기. 관리자 목록(브라우저)과 서버가 같이 쓴다 (서버 전용 모듈을 끌어오지 않는다).
// 운송장번호는 하이픈을 넣어 저장할 수 있지만(1234-5678-9012), 택배사 조회 화면은 숫자·영문만 받는다.
// 그래서 화면에는 저장한 그대로 보여 주고, 조회 주소에만 하이픈·공백 같은 기호를 빼고 붙인다.

/** 조회 주소(base) 뒤에 운송장번호를 붙인다. 조회 주소가 없거나 번호에 글자·숫자가 하나도 없으면 null */
export const trackUrlOf = (base: string | null | undefined, trackingNo: string | null | undefined): string | null => {
  const no = (trackingNo ?? "").replace(/[^0-9A-Za-z]/g, "");
  return base && no ? base + encodeURIComponent(no) : null;
};

/** 택배사 목록. 이름 → 배송조회 주소 */
export const CARRIERS: { name: string; trackUrl: string }[] = [
  { name: "CJ대한통운", trackUrl: "https://trace.cjlogistics.com/next/tracking.html?wblNo=" },
  { name: "우체국", trackUrl: "https://service.epost.go.kr/trace.RetrieveDomRigiTraceList.comm?sid1=" },
  { name: "한진", trackUrl: "https://www.hanjin.com/kor/CMS/DeliveryMgr/WaybillResult.do?mCode=MN038&schLang=KR&wblnumText2=" },
  { name: "롯데", trackUrl: "https://www.lotteglogis.com/home/reservation/tracking/linkView?InvNo=" },
  { name: "로젠", trackUrl: "https://www.ilogen.com/web/personal/trace/" },
  { name: "경동", trackUrl: "https://kdexp.com/service/delivery/etc/delivery.do?barcode=" },
  { name: "대신", trackUrl: "https://www.ds3211.co.kr/freight/internalFreightSearch.ht?billno=" },
  { name: "합동", trackUrl: "" },
  { name: "천일", trackUrl: "" },
  { name: "건영", trackUrl: "" },
  { name: "일양로지스", trackUrl: "https://www.ilyanglogis.com/functionality/tracking_result.asp?hawb_no=" },
  { name: "GS25편의점", trackUrl: "https://www.cvsnet.co.kr/invoice/tracking.do?invoice_no=" },
  { name: "CU편의점", trackUrl: "https://www.cupost.co.kr/postbox/delivery/localResult.cupost?invoice_no=" },
  { name: "EMS", trackUrl: "https://service.epost.go.kr/trace.RetrieveEmsRigiTraceList.comm?POST_CODE=" },
  { name: "DHL", trackUrl: "https://www.dhl.com/kr-ko/home/tracking/tracking-express.html?submit=1&tracking-id=" },
  { name: "FedEx", trackUrl: "https://www.fedex.com/fedextrack/?trknbr=" },
  { name: "UPS", trackUrl: "https://www.ups.com/track?loc=ko_KR&tracknum=" },
  { name: "자체배송", trackUrl: "" },
];

/** 택배사 이름 비교용: 공백·대소문자·끝의 '택배'를 무시한다 */
const carrierKey = (s: string) =>
  s
    .replace(/\s/g, "")
    .toLowerCase()
    .replace(/(택배|익스프레스)$/, "");
/** 흔한 다른 표기 → CARRIERS 의 이름 (키는 carrierKey 를 거친 값) */
const CARRIER_ALIASES: Record<string, string> = {
  cj: "CJ대한통운",
  대한통운: "CJ대한통운",
  cj대한통운: "CJ대한통운",
  cjgls: "CJ대한통운",
  우체국소포: "우체국",
  우편: "우체국",
  롯데글로벌로지스: "롯데",
  현대: "롯데",
  gs: "GS25편의점",
  gs25: "GS25편의점",
  gs편의점: "GS25편의점",
  gspostbox: "GS25편의점",
  cu: "CU편의점",
  cupost: "CU편의점",
  일양: "일양로지스",
  페덱스: "FedEx",
};

/** 적힌 택배사 이름에 맞는 CARRIERS 항목 (표기가 조금 달라도 찾는다). 없으면 undefined */
export function carrierOf(name: string | null | undefined) {
  if (!name) return undefined;
  const key = carrierKey(name);
  if (!key) return undefined;
  const alias = CARRIER_ALIASES[key];
  return CARRIERS.find((c) => c.name === alias) ?? CARRIERS.find((c) => carrierKey(c.name) === key);
}

/**
 * 배송조회 주소. 조회 주소를 모르는 택배사·빈 송장번호면 null.
 * 송장번호는 입력할 때 하이픈을 허용하지만 조회 주소에는 글자·숫자만 넣는다 (하이픈이 있으면 조회가 안 되는 택배사가 있다).
 */
export const trackUrlFor = (carrier: string | null, invoice: string | null) => trackUrlOf(carrierOf(carrier)?.trackUrl, invoice);
