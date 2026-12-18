// 새 쇼핑몰이 처음부터 갖고 있어야 하는 기본값. `npm run db:seed:defaults` 와 설치 마법사(첫 대표 계정 생성)가 같이 쓴다.
// - 여러 번 실행해도 결과가 같다. 이미 있는 값은 건드리지 않는다 (상점이 고친 내용을 덮어쓰지 않는다).
// - 도서산간 배송비·메인 진열은 표가 비어 있을 때만 넣는다 (상점이 지운 항목을 되살리지 않는다).
// - 약관·안내 글은 틀이다. [대괄호] 로 표시한 곳을 상점이 채우고, 법률 검토를 거쳐 써야 한다.
import { eq, sql } from "drizzle-orm";
import { db, schema } from "@/lib/db";

/** 도서산간 추가 배송비 (우편번호 구간) */
const SHIPPING_ZONES = [
  { name: "제주", zipFrom: "63000", zipTo: "63644", fee: 3000 },
  { name: "울릉도", zipFrom: "40200", zipTo: "40240", fee: 5000 },
];

/** 메인 화면 기본 진열 */
const HOME_SECTIONS = [
  { title: "BEST", subtitle: "가장 많이 찾는 상품", source: "best", sourceValue: "", layout: "slider", maxItems: 12, sort: 0 },
  { title: "NEW", subtitle: "새로 들어온 상품", source: "badge", sourceValue: "NEW", layout: "grid", maxItems: 12, sort: 1 },
  { title: "SALE", subtitle: "할인 중인 상품", source: "sale", sourceValue: "", layout: "grid", maxItems: 12, sort: 2 },
];

/** 표준 글 틀. 서식: # 제목, ## 소제목, - 목록, 빈 줄 = 문단 */
const pages = (shop: string): Record<string, { title: string; content: string }> => ({
  terms: {
    title: "이용약관",
    content: `## 제1조 (목적)
이 약관은 ${shop}(이하 "쇼핑몰")이 제공하는 인터넷 쇼핑 서비스를 이용할 때 쇼핑몰과 이용자의 권리·의무와 책임을 정합니다.

## 제2조 (용어)
- "이용자"는 쇼핑몰에 접속해 이 약관에 따라 서비스를 이용하는 회원과 비회원을 말합니다.
- "회원"은 쇼핑몰에 가입해 계속 서비스를 이용할 수 있는 사람을 말합니다.

## 제3조 (약관의 게시와 변경)
쇼핑몰은 이 약관과 상호, 대표자, 사업장 주소, 연락처, 사업자등록번호, 통신판매업 신고번호를 화면 아래에 게시합니다. 약관을 바꿀 때에는 적용일과 바꾸는 이유를 적용일 7일 전부터(이용자에게 불리한 변경은 30일 전부터) 알립니다.

## 제4조 (회원가입과 탈퇴)
- 이용자는 쇼핑몰이 정한 양식에 정보를 적고 약관에 동의해 가입을 신청합니다.
- 회원은 언제든지 탈퇴를 요청할 수 있고, 쇼핑몰은 바로 처리합니다.

## 제5조 (구매 신청과 계약의 성립)
이용자가 상품을 고르고 주문 정보를 입력해 구매를 신청하면, 쇼핑몰이 주문 확인을 알린 때에 계약이 성립합니다. 재고가 없거나 가격이 잘못 표시된 경우 쇼핑몰은 그 사유를 알리고 주문을 취소할 수 있으며, 이미 받은 대금은 지체 없이 돌려드립니다.

## 제6조 (대금 지급)
대금은 쇼핑몰이 안내하는 결제수단으로 낼 수 있습니다. 무통장입금은 안내한 기한까지 입금하지 않으면 주문이 자동으로 취소됩니다.

## 제7조 (배송)
쇼핑몰은 결제가 확인된 날부터 [3]영업일 안에 상품을 보내는 데 필요한 조치를 합니다. 자세한 내용은 배송 안내를 따릅니다.

## 제8조 (청약철회)
이용자는 상품을 받은 날부터 7일 안에 청약을 철회할 수 있습니다. 다만 「전자상거래 등에서의 소비자보호에 관한 법률」이 정한 경우에는 철회가 제한됩니다. 자세한 내용은 교환·반품 안내를 따릅니다.

## 제9조 (환급)
쇼핑몰은 반품한 상품을 받은 날부터 3영업일 안에 이미 받은 대금을 돌려드립니다.

## 제10조 (적립금·쿠폰)
적립금과 쿠폰의 지급·사용 조건은 쇼핑몰 화면에 안내한 바에 따르며, 회원 탈퇴 시 사라집니다.

## 제11조 (개인정보 보호)
쇼핑몰은 이용자의 개인정보를 개인정보처리방침에 따라 처리합니다.

## 제12조 (분쟁 해결)
쇼핑몰과 이용자 사이의 분쟁에는 대한민국 법을 적용하고, 소송은 민사소송법에 따른 관할 법원에 냅니다.

## 부칙
이 약관은 [시행일]부터 적용합니다.`,
  },
  privacy: {
    title: "개인정보처리방침",
    content: `${shop}(이하 "쇼핑몰")은 「개인정보 보호법」에 따라 이용자의 개인정보를 보호하고, 이와 관련한 고충을 빠르게 처리하기 위해 다음과 같이 방침을 둡니다.

## 1. 수집하는 항목과 목적
- 회원가입·관리: 이메일, 비밀번호, 이름, 휴대폰 번호 (소셜 로그인 시 그 서비스가 주는 식별값)
- 주문·배송: 주문자 이름·연락처·이메일, 받는 분 이름·연락처·주소, 배송 메모, [개인통관고유부호(해외 배송 상품에 한함)]
- 결제·환불: 결제수단, 입금자명, 환불 계좌 (카드번호는 쇼핑몰이 저장하지 않습니다)
- 상담: 문의 내용, 첨부 사진
- 자동 수집: 접속 기록, 쿠키, [광고 성과 측정을 켠 경우 IP 주소·브라우저 정보·광고 식별값]

## 2. 보유 기간
회원 정보는 탈퇴할 때까지 보관하고, 탈퇴하면 지체 없이 파기합니다. 다만 법령에 따라 다음 기간 동안 보관합니다.
- 계약·청약철회 기록: 5년
- 대금 결제와 재화 공급 기록: 5년
- 소비자 불만·분쟁 처리 기록: 3년
- 접속 기록: 3개월

## 3. 제3자 제공
쇼핑몰은 이용자의 동의가 있거나 법령에 근거가 있는 경우 말고는 개인정보를 제3자에게 제공하지 않습니다.

## 4. 처리 위탁
- [택배사 이름]: 상품 배송
- [결제대행사 이름]: 결제 처리
- [메일·문자 발송 서비스 이름]: 주문·배송 안내 발송
- [서버·저장소 서비스 이름]: 데이터 보관

## 5. 이용자의 권리
이용자는 언제든지 자신의 개인정보를 조회·수정하거나 삭제·처리정지를 요청할 수 있고, 마이페이지에서 탈퇴할 수 있습니다. 광고성 정보 수신 동의는 언제든지 철회할 수 있습니다.

## 6. 쿠키
쇼핑몰은 로그인 유지와 장바구니를 위해 쿠키를 씁니다. 브라우저 설정에서 쿠키 저장을 거부할 수 있지만, 그러면 일부 기능을 쓸 수 없습니다.

## 7. 안전성 확보 조치
비밀번호는 암호화해 저장하고, 개인정보에 접근할 수 있는 관리자를 최소한으로 두며 접속 기록을 남깁니다.

## 8. 개인정보 보호책임자
- 이름: [보호책임자 이름]
- 연락처: [전화번호, 이메일]

## 9. 방침의 변경
이 방침을 바꿀 때에는 적용일 7일 전부터 공지사항으로 알립니다.

이 방침은 [시행일]부터 적용합니다.`,
  },
  shipping_guide: {
    title: "배송 안내",
    content: `## 배송 방법과 기간
- 배송 방법: 택배
- 배송 지역: 전국
- 배송 기간: 결제 확인 뒤 [2~3]영업일 (주말·공휴일 제외)
- 주문이 몰리거나 상품 준비가 늦어지면 기간이 더 걸릴 수 있고, 그때에는 따로 연락드립니다.

## 배송비
- 배송비와 무료배송 기준은 주문서에 표시됩니다.
- 제주·도서산간 지역은 추가 배송비가 붙습니다.

## 배송 조회
상품을 보내면 운송장 번호를 알려 드리고, 주문 내역에서 배송 상태를 확인할 수 있습니다.`,
  },
  return_guide: {
    title: "교환·반품 안내",
    content: `## 교환·반품할 수 있는 경우
- 상품을 받은 날부터 7일 안에 신청할 수 있습니다.
- 상품이 표시·광고와 다르거나 계약과 다르게 왔다면, 받은 날부터 3개월 안, 그 사실을 안 날부터 30일 안에 신청할 수 있습니다.

## 교환·반품할 수 없는 경우
- 이용자의 책임으로 상품이 없어지거나 망가진 경우 (내용을 확인하려고 포장을 뜯은 경우는 제외)
- 사용하거나 일부를 써서 상품의 가치가 크게 떨어진 경우
- 시간이 지나 다시 팔기 어려울 만큼 가치가 크게 떨어진 경우
- 주문에 따라 따로 만드는 상품으로, 미리 알리고 동의를 받은 경우

## 비용
- 단순 변심: 왕복 배송비는 이용자가 냅니다.
- 상품 불량·오배송: 배송비는 쇼핑몰이 냅니다.

## 신청 방법
주문 내역 또는 1:1 문의로 신청해 주세요. 반품 주소: [반품 받을 주소]

## 환불
반품한 상품을 받은 날부터 3영업일 안에 결제한 수단으로 환불합니다.`,
  },
});

/** 기본값을 넣고, 한 일을 줄 단위로 돌려준다 (스크립트가 그대로 출력한다) */
export async function seedDefaults(): Promise<string[]> {
  const { shippingZones, homeSections, contentPages, detailBlocks, shopSettings } = schema;
  const done: string[] = [];
  await db.transaction(async (tx) => {
    // 동시에 두 번 돌아도 한 번만 넣도록 줄을 세운다
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('seed-defaults'))`);
    const count = async (table: typeof shippingZones | typeof homeSections) => {
      const [row] = await tx.select({ n: sql<number>`count(*)::int` }).from(table);
      return row.n;
    };

    if ((await count(shippingZones)) === 0) {
      await tx.insert(shippingZones).values(SHIPPING_ZONES);
      done.push(`+ 도서산간 배송비 ${SHIPPING_ZONES.length}건`);
    } else done.push("· 도서산간 배송비: 이미 있음");

    if ((await count(homeSections)) === 0) {
      await tx.insert(homeSections).values(HOME_SECTIONS);
      done.push(`+ 메인 진열 ${HOME_SECTIONS.length}개`);
    } else done.push("· 메인 진열: 이미 있음");

    // 쇼핑몰 이름을 이미 정했으면 그 이름으로, 아니면 채울 자리로 둔다
    const [saved] = await tx.select({ data: shopSettings.data }).from(shopSettings).where(eq(shopSettings.id, 1));
    const savedName = (saved?.data as { shopName?: unknown } | undefined)?.shopName;
    const shop = typeof savedName === "string" && savedName.trim() ? savedName.trim() : "[쇼핑몰 이름]";
    const added = await tx
      .insert(contentPages)
      .values(Object.entries(pages(shop)).map(([key, p]) => ({ key, title: p.title, content: p.content })))
      .onConflictDoNothing()
      .returning({ key: contentPages.key });
    done.push(added.length ? `+ 약관·안내 글 틀 ${added.length}종 (${added.map((a) => a.key).join(", ")})` : "· 약관·안내 글: 이미 있음");

    const blocks = await tx
      .insert(detailBlocks)
      .values([
        { position: "top", categoryId: "" },
        { position: "bottom", categoryId: "" },
      ])
      .onConflictDoNothing()
      .returning({ position: detailBlocks.position });
    done.push(blocks.length ? `+ 상세 공통 이미지 자리 ${blocks.length}개` : "· 상세 공통 이미지 자리: 이미 있음");
  });
  return done;
}
