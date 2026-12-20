import type { Metadata } from "next";
import OrderStage, { stageTitle } from "@/components/admin/OrderStage";

export const metadata: Metadata = { title: stageTitle("ready") };

export default function Page({ searchParams }: PageProps<"/admin/orders/ready">) {
  return <OrderStage view="ready" searchParams={searchParams} />;
}
