import type { Metadata } from "next";
import { Suspense } from "react";
import { HomeSectionManager, type HomeSection } from "@/components/admin/HomeSectionManager";
import { SettingChoice } from "@/components/admin/SettingChoice";
import { PageHeader, TableSkeleton } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/server/admin/auth";
import { listCategoryOptions } from "@/lib/server/admin/products";
import { listAdminHomeSections } from "@/lib/server/admin/home-sections";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "메인 진열" };

export default function HomeSectionsPage() {
  return (
    <>
      <PageHeader
        title="메인 진열"
        desc="메인 화면에 순서대로 보이는 상품 묶음입니다. 상품을 직접 골라 순서를 정할 수 있고, 고른 상품이 없으면 진열 기준(상품유형·분류·할인·판매 순위)으로 자동으로 채웁니다. 자동으로 채울 때 품절 상품은 뒤로 밀립니다. 두 번째 진열부터는 위에 가로 띠 배너가 붙는데, 진열을 고르면 배너 사진(PC 1920×400, 모바일 720×280)을 올릴 수 있습니다."
      />
      <Suspense fallback={<TableSkeleton rows={5} />}>
        <Body />
      </Suspense>
    </>
  );
}

async function Body() {
  const admin = await requireAdmin("display");
  const [sections, categories, settings] = await Promise.all([listAdminHomeSections(), listCategoryOptions(), getSettings()]);
  return (
    <div className="space-y-8">
    <HomeSectionManager
      sections={sections.map((s) => ({ id: s.id, title: s.title, subtitle: s.subtitle, source: s.source as HomeSection["source"], sourceValue: s.sourceValue, layout: s.layout as HomeSection["layout"], maxItems: s.maxItems, visible: s.visible, bannerImageUrl: s.bannerImageUrl, bannerMobileImageUrl: s.bannerMobileImageUrl, picks: s.picks }))}
      categories={categories}
      badges={settings.badges.map((b) => ({ id: b.id, label: b.label }))}
    />
      <SettingChoice
        section="home"
        field="reviewLayout"
        value={settings.home.reviewLayout}
        canEdit={admin.role === "owner"}
        label="메인 후기 모양"
        desc="메인 화면의 후기 구역을 어떻게 보여 줄지 고릅니다. 보여 줄 후기가 없으면 구역 자체가 나오지 않습니다."
        options={[
          { value: "grid", label: "격자 (두 줄)", hint: "사진 위주로 두 줄에 여러 개를 보여 주고 한 화면씩 넘깁니다." },
          { value: "carousel", label: "가로 넘김 (한 줄)", hint: "후기 글이 잘 보이는 카드를 한 줄로 보여 주고 한 장씩 넘깁니다." },
        ]}
      />
    </div>
  );
}
