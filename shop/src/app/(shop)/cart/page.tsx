import type { Metadata } from "next";
import { CartClient } from "@/components/shop/CartClient";
import { Container, PageTitle } from "@/components/shop/ui";
import { getSettings } from "@/lib/server/settings";

export const metadata: Metadata = { title: "장바구니" };

export default async function CartPage() {
  const { shopName } = await getSettings();
  return (
    <Container size="medium">
      <PageTitle>장바구니</PageTitle>
      <CartClient shopName={shopName} />
    </Container>
  );
}
