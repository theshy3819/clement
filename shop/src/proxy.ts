// 렌더링 전에 응답 코드를 정해야 하는 경우만 여기서 처리한다. (페이지는 Cache Components 로 스트리밍되므로
// 본문에서 notFound()·redirect() 하면 응답 코드는 이미 200 으로 나간 뒤다)
//
// 1) 관리자 화면: 로그인 쿠키가 없으면 바로 로그인 화면으로 보낸다(307). 쿠키가 있으면 진짜 검사는 각 페이지의 requireAdmin() 이 한다.
//    로그인·비밀번호 찾기(/admin/login/*)와 첫 실행 설치(/admin/setup)는 로그인 전에 여는 화면이라 그대로 둔다.
// 2) 없는 상품·분류 주소에 HTTP 404 를 돌려준다.
// (예전 쇼핑몰 주소 연결은 여기서 하지 않는다. app/legacy/product/route.ts 가 ?no= 를 external_id 로 찾아 301)
// 페이지는 Cache Components 로 스트리밍되어 본문에서 notFound() 해도 응답 코드가 이미 200 으로 나간 뒤라,
// 검색엔진이 soft 404 로 본다. 그래서 렌더링 전에 있는지만 가볍게 확인하고, 없으면 같은 주소를 404 로 렌더한다
// (화면은 그대로 쇼핑몰 레이아웃 안의 '찾을 수 없음').
import { NextResponse, type NextRequest } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { ADMIN_MARK_COOKIE } from "@/lib/meta-events";
import { ADMIN_COOKIE } from "@/lib/server/admin/auth";

const { products, categories } = schema;

async function productExists(id: string) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0 || n > 2_147_483_647) return false;
  const [row] = await db
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.id, n), inArray(products.status, ["active", "soldout"])));
  return !!row;
}

/** lib/commerce findCategory 와 같은 기준: 보이는 최상위 분류이거나, 보이는 최상위 분류 아래의 보이는 분류 */
async function categoryExists(id: string) {
  const [row] = await db
    .select({ visible: categories.visible, parentId: categories.parentId })
    .from(categories)
    .where(eq(categories.id, id));
  if (!row?.visible) return false;
  if (!row.parentId) return true;
  const [parent] = await db
    .select({ visible: categories.visible, parentId: categories.parentId })
    .from(categories)
    .where(eq(categories.id, row.parentId));
  return !!parent?.visible && !parent.parentId;
}

export async function proxy(req: NextRequest) {
  if (req.nextUrl.pathname === "/admin" || req.nextUrl.pathname.startsWith("/admin/")) {
    if (req.cookies.has(ADMIN_COOKIE)) {
      const res = NextResponse.next();
      // 표시 쿠키가 생기기 전에 로그인한 관리자에게도 붙여 준다 (메타 픽셀 제외용. 세션과 같은 12시간)
      if (!req.cookies.has(ADMIN_MARK_COOKIE)) {
        res.cookies.set(ADMIN_MARK_COOKIE, "1", { secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 12 * 3600 });
      }
      return res;
    }
    // 설치 화면은 관리자 계정이 없을 때 여는 화면이다 (계정이 있으면 화면이 스스로 로그인으로 보낸다)
    if (req.nextUrl.pathname === "/admin/setup") return NextResponse.next();
    return NextResponse.redirect(new URL("/admin/login", req.url));
  }
  if (process.env.COMMERCE_PROVIDER === "mock") return NextResponse.next();
  const [, kind, raw] = req.nextUrl.pathname.split("/");
  const id = decodeURIComponent(raw ?? "");
  try {
    const exists = kind === "product" ? await productExists(id) : await categoryExists(id);
    if (exists) return NextResponse.next();
  } catch {
    return NextResponse.next(); // DB 오류면 원래대로 페이지가 처리한다
  }
  return NextResponse.rewrite(req.nextUrl, { status: 404 });
}

export const config = {
  matcher: [
    "/product/:id",
    "/category/:id",
    "/admin",
    "/admin/((?!login).*)",
  ],
};
