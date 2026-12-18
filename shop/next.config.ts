import type { NextConfig } from "next";

// 운영 이미지는 Supabase Storage 공개 버킷에서 바로 내려준다. next/image 로 쓸 때를 위해 그 경로만 허용
const storageBase = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL) : null;
const bucket = process.env.STORAGE_BUCKET || "products";

const nextConfig: NextConfig = {
  /* config options here */
  // 빌드 폴더. 브라우저 테스트(e2e/support/serve.ts)만 따로 지정해 개발 서버·평소 빌드의 .next 와 겹치지 않게 한다
  distDir: process.env.NEXT_DIST_DIR || ".next",
  cacheComponents: true,
  // PGlite(WASM)는 번들링하지 않고 Node 에서 직접 로드
  serverExternalPackages: ["@electric-sql/pglite"],
  partialPrefetching: true,
  // 내장 PGlite 는 한 번에 한 프로세스만 폴더를 열 수 있다. DB 주소 없이 빌드할 때는 빌드 작업자를 하나로 줄인다
  // (작업자 여러 개가 같은 폴더를 동시에 열면 "PGlite failed to initialize" 로 빌드가 실패한다)
  experimental: process.env.DATABASE_URL ? {} : { cpus: 1 },
  // 응답에 "X-Powered-By: Next.js" 를 붙이지 않는다
  poweredByHeader: false,
  // 모든 응답에 붙이는 보안 헤더 (HSTS 는 Vercel 이 붙인다)
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // 다른 사이트가 우리 화면(관리자·주문서)을 iframe 에 넣어 클릭을 유도하지 못하게. 메인 모션 배너(/slide-html)는 우리 화면이 넣는 것이라 그대로 된다
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          // 같은 내용의 표준 헤더 (X-Frame-Options 를 무시하는 브라우저용)
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          // 브라우저가 응답 형식을 추측해 스크립트로 실행하지 못하게
          { key: "X-Content-Type-Options", value: "nosniff" },
          // 다른 사이트로 나갈 때 주소의 경로·쿼리(주문번호 등)는 빼고 도메인만 알린다
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // 쓰지 않는 브라우저 기능은 꺼 둔다
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      // 관리자가 올린 모션 배너 HTML 은 밖으로 나가는 요청에 우리 주소를 아예 알리지 않는다.
      // (같은 헤더는 뒤에 적은 것이 이기고, 여기 적은 값이 라우트가 직접 붙인 값도 덮어쓰므로 여기서 정한다)
      { source: "/slide-html/:path*", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      // 결제 진행 화면은 브라우저·중간 서버가 저장해 두지 않게 한다 (뒤로 가기로 지난 결제 화면이 다시 뜨지 않게)
      { source: "/order/pay/:path*", headers: [{ key: "Cache-Control", value: "no-store" }] },
      // 관리자 로그인·설치·비밀번호 재설정 화면은 주소(토큰)를 밖으로 알리지 않는다
      { source: "/admin/:path*", headers: [{ key: "Referrer-Policy", value: "same-origin" }] },
    ];
  },
  // 끝에 / 가 붙은 주소를 / 없는 주소로 보내는 기본 동작(308)을 끄고 아래 redirects 로 직접 한다.
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [
      {
        source: "/:path+/",
        destination: "/:path+",
        permanent: true,
      },
    ];
  },
  images: {
    remotePatterns: storageBase
      ? [{ protocol: "https", hostname: storageBase.hostname, port: "", pathname: `/storage/v1/object/public/${bucket}/**`, search: "" }]
      : [],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
