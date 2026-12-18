# mallkit web

쇼핑몰 앱이다. 설명은 저장소 루트의 문서에 있다.

- [../README.md](../README.md) — 개요와 바로 실행
- [../docs/INSTALL.md](../docs/INSTALL.md) — 설치·환경변수·배포
- [../docs/OPERATIONS.md](../docs/OPERATIONS.md) — 운영
- [../ARCHITECTURE.md](../ARCHITECTURE.md) — 구조
- [../docs/STATUS.md](../docs/STATUS.md) — 진행 상황

```
npm install
npm run db:migrate
npm run db:seed:defaults
npm run dev
```

개발 서버는 `http://localhost:3000`. 환경변수는 `.env.example` 을 `.env.local` 로 복사해 쓴다.

코드를 고치기 전에 [AGENTS.md](AGENTS.md)를 읽는다. 이 프로젝트의 Next.js 는 이전 버전과 규칙이 다르다.
