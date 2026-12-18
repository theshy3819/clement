import type { Metadata } from "next";
import OrderStage, { stageTitle } from "@/components/admin/OrderStage";

export const metadata: Metadata = { title: stageTitle("wait") };

export default function Page({ searchParams }: PageProps<"/admin/orders/wait">) {
  return <OrderStage view="wait" searchParams={searchParams} />;
}
