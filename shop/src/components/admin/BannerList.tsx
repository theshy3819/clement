import { BannerManager, type BannerRow } from "@/components/admin/BannerManager";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listAdminBanners } from "@/lib/server/content";

/** 배너 목록 (서버). only 로 자리를 골라 메인 슬라이드 / 배너 관리 두 화면이 나눠 쓴다 */
export async function BannerList({ only }: { only: BannerRow["position"][] }) {
  await requireAdmin("content");
  const rows = await listAdminBanners();
  const now = new Date();
  return (
    <BannerManager
      only={only}
      now={now.getTime()}
      rows={rows
        .filter((r) => only.includes(r.position))
        // 모션 배너 HTML 내용은 화면으로 보내지 않는다 (있는지와 미리보기 주소의 캐시 구분값만)
        .map(({ html, mobileHtml, updatedAt, ...r }) => ({
          ...r,
          createdAt: undefined,
          textAlign: r.textAlign as BannerRow["textAlign"],
          textValign: r.textValign as BannerRow["textValign"],
          hasHtml: !!html,
          hasMobileHtml: !!mobileHtml,
          htmlVersion: updatedAt.getTime(),
          startsAt: r.startsAt?.toISOString() ?? null,
          endsAt: r.endsAt?.toISOString() ?? null,
        }))}
    />
  );
}
