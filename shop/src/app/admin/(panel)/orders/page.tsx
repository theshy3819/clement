import type { Metadata } from "next";
import OrderStage, { stageTitle } from "@/components/admin/OrderStage";

export const metadata: Metadata = { title: stageTitle("all") };

export default function Page({ searchParams }: PageProps<"/admin/orders">) {
  return <OrderStage view="all" searchParams={searchParams} />;
}
