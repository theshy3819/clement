"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { fetchMe, onAuthChanged } from "@/lib/client/api";
import { links } from "@/lib/links";

/** '주문조회' 링크: 로그인한 회원은 마이페이지의 주문 내역으로, 비회원은 비회원 주문조회로 보낸다 */
export function OrderLookupLink({ className, onClick, children = "주문조회" }: { className?: string; onClick?: () => void; children?: ReactNode }) {
  const [member, setMember] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () => fetchMe().then((m) => alive && setMember(!!m));
    load();
    const off = onAuthChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, []);

  return (
    <Link href={member ? links.myOrders : links.orderLookup} onClick={onClick} className={className}>
      {children}
    </Link>
  );
}
