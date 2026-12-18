import type { Metadata } from "next";
import OrderStage, { stageTitle } from "@/components/admin/OrderStage";

export const metadata: Metadata = { title: stageTitle("done") };

export default function Page({ searchParams }: PageProps<"/admin/orders/done">) {
  return <OrderStage view="done" searchParams={searchParams} />;
}
