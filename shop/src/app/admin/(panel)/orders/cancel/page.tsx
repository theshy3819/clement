import type { Metadata } from "next";
import OrderStage, { stageTitle } from "@/components/admin/OrderStage";

export const metadata: Metadata = { title: stageTitle("cancel") };

export default function Page({ searchParams }: PageProps<"/admin/orders/cancel">) {
  return <OrderStage view="cancel" searchParams={searchParams} />;
}
