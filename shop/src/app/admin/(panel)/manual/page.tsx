import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/admin/ui";

export const metadata: Metadata = { title: "매뉴얼 보기" };

type Step = { text: string; href?: string; menu?: string };
const GUIDE: { title: string; steps: Step[] }[] = [
  {
    title: "주문 확인",
    steps: [
      { text: "모든 주문은 여기서 봅니다. 주문번호를 누르면 주문 상세가 열립니다.", href: "/admin/orders", menu: "주문내역 > 전체 주문 조회" },
      { text: "무통장 주문은 입금을 확인한 뒤 입금 처리합니다.", href: "/admin/orders/wait", menu: "주문내역 > 입금전 관리" },
    ],
  },
  {
    title: "송장번호 입력",
    steps: [
      { text: "보낼 주문에 택배사·송장번호를 넣고 배송 처리합니다. 송장을 넣은 줄은 체크하지 않아도 처리됩니다.", href: "/admin/orders/ready", menu: "주문내역 > 배송 준비중 관리" },
      { text: "배송 중인 주문은 여기서 확인합니다. 설정한 날수가 지나면 배송완료로 바뀝니다.", href: "/admin/orders/shipping", menu: "주문내역 > 배송중 관리" },
    ],
  },
  {
    title: "교환·반품·취소 처리하기",
    steps: [
      { text: "주문 상세에서 상품별로 취소·반품·품절·교환을 처리합니다. 처리한 주문은 여기에 모입니다.", href: "/admin/orders/cancel", menu: "주문내역 > 취소/교환/반품/환불" },
    ],
  },
  {
    title: "상품 등록·수정하기",
    steps: [
      { text: "상품을 새로 올리거나 고칩니다. 목록에서 체크한 줄은 이름·가격·판매 상태를 바로 고칠 수 있습니다.", href: "/admin/products", menu: "쇼핑몰관리 > 상품관리" },
      { text: "분류를 만들고 순서를 바꿉니다.", href: "/admin/categories", menu: "쇼핑몰관리 > 분류관리" },
      { text: "옵션별 재고와 통보수량을 고칩니다.", href: "/admin/products/stock", menu: "쇼핑몰관리 > 상품옵션재고관리" },
    ],
  },
  {
    title: "브랜드 모아보기 화면 정리하기",
    steps: [{ text: "브랜드 모아보기에서 감출 브랜드를 고릅니다. 상품 판매에는 영향이 없습니다.", href: "/admin/brands", menu: "쇼핑몰관리 > 브랜드 관리" }],
  },
  {
    title: "배송·상품 안내 이미지 넣기",
    steps: [{ text: "모든 상품 상세에 함께 나오는 안내 이미지를 올립니다.", href: "/admin/detail-blocks", menu: "쇼핑몰관리 > 상세 안내 이미지(배송·상품)" }],
  },
  {
    title: "SNS 버튼 주소 바꾸기 (인스타·카카오톡)",
    steps: [{ text: "화면에 떠 있는 카카오톡·인스타그램 버튼의 주소를 바꿉니다. 비워 두면 버튼이 사라집니다.", href: "/admin/settings/sns", menu: "쇼핑몰관리 > SNS 링크 관리" }],
  },
  {
    title: "적립금 수동 지급하기",
    steps: [
      { text: "회원 한 명에게 적립금을 주거나 뺍니다.", href: "/admin/points", menu: "회원관리 > 적립금 관리" },
      { text: "모든 회원에게 같은 금액을 한 번에 줍니다.", href: "/admin/points/bulk", menu: "회원관리 > 적립금 일괄 지급" },
    ],
  },
  {
    title: "회원·통계·게시판 확인하기",
    steps: [
      { text: "회원을 찾고 주문·적립금·쿠폰을 봅니다.", href: "/admin/members", menu: "회원관리 > 회원관리" },
      { text: "기간별 매출을 봅니다.", href: "/admin/stats", menu: "쇼핑몰현황/기타 > 매출현황" },
      { text: "공지사항·1:1 문의·후기를 관리합니다.", href: "/admin/boards", menu: "게시판관리 > 게시판관리" },
    ],
  },
  {
    title: "메인 상단 슬라이드 이미지 바꾸기",
    steps: [{ text: "메인 맨 위 슬라이드를 올리고 순서·노출 기간을 정합니다. PC·모바일 이미지를 따로 올릴 수 있습니다.", href: "/admin/banners", menu: "환경설정 > 메인슬라이드관리" }],
  },
  {
    title: "고정 배너 이미지 바꾸기",
    steps: [{ text: "메인 화면의 띠 배너를 바꿉니다.", href: "/admin/banners/fixed", menu: "환경설정 > 배너관리" }],
  },
  {
    title: "쿠폰 발급하기",
    steps: [
      { text: "쿠폰을 만듭니다.", href: "/admin/coupons/new", menu: "쇼핑몰관리 > 쿠폰 만들기" },
      { text: "만든 쿠폰과 발급·사용 수를 봅니다.", href: "/admin/coupons", menu: "쇼핑몰관리 > 쿠폰 발급/조회" },
      { text: "만들어 둔 쿠폰을 회원에게 직접 줍니다.", href: "/admin/coupons/give", menu: "쇼핑몰관리 > 쿠폰 지급" },
    ],
  },
  {
    title: "추천 검색어 정하기",
    steps: [{ text: "검색 화면에 보일 추천 검색어를 직접 정합니다. 정한 것이 없으면 검색 기록으로 인기검색어를 자동으로 채웁니다.", href: "/admin/keywords", menu: "마케팅 > 추천 검색어" }],
  },
  {
    title: "운영 시 꼭 알아두세요",
    steps: [
      { text: "쇼핑몰 설정 저장, 적립금·쿠폰 지급, 환불 금액 확정, 회원·주문 파일 내려받기는 대표 관리자만 할 수 있습니다." },
      { text: "직원 계정과 메뉴별 권한은 여기서 정합니다.", href: "/admin/staff", menu: "환경설정 > 관리권한설정" },
      { text: "지운 상품·글은 휴지통에서 되살릴 수 있습니다. 휴지통과 내 계정은 왼쪽 아래 계정 상자에 있습니다.", href: "/admin/trash", menu: "휴지통" },
    ],
  },
];

export default function ManualPage() {
  return (
    <>
      <PageHeader title="매뉴얼 보기" desc="자주 하는 일을 어느 메뉴에서 하는지 정리했습니다. 메뉴 이름을 누르면 그 화면으로 갑니다." />
      <div className="space-y-4">
        {GUIDE.map((g, i) => (
          <section key={g.title} className="rounded-xl border border-line bg-white">
            <h2 className="border-b border-line px-5 py-3.5 text-[14px] font-bold text-ink">
              {i + 1}. {g.title}
            </h2>
            <ul className="space-y-2.5 p-5 text-[13px] leading-6 text-ink">
              {g.steps.map((s) => (
                <li key={s.text}>
                  {s.href && s.menu && (
                    <Link href={s.href} className="mr-2 font-semibold text-brand hover:underline">
                      [{s.menu}]
                    </Link>
                  )}
                  {s.text}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}