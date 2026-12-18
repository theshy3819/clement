import type { Metadata } from "next";
import OrderStage, { stageTitle } from "@/components/admin/OrderStage";

export const metadata: Metadata = { title: stageTitle("shipping") };

export default function Page({ searchParams }: PageProps<"/admin/orders/shipping">) {
  return <OrderStage view="shipping" searchParams={searchParams} />;
}
