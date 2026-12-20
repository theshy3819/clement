// e2e 가 쓰는 주소·파일 위치 (설정 파일, 서버 준비 스크립트, 테스트가 같이 본다)
import path from "node:path";

/** 개발 서버(3100)와 겹치지 않는 포트 */
export const E2E_PORT = Number(process.env.E2E_PORT) || 3210;
/** 쿠키가 Secure 로 나가도 받도록 localhost 로 연다 (브라우저는 localhost 를 안전한 주소로 본다) */
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;

/** web 폴더 (npm 스크립트와 Playwright 는 언제나 여기서 돈다) */
export const WEB_DIR = process.cwd();
/** 실행마다 새로 만드는 임시 폴더. git 에 올리지 않는다 (.gitignore) */
export const TMP_DIR = path.join(WEB_DIR, "e2e", ".tmp");
/** 이번 실행의 테스트 관리자 계정 (serve.ts 가 쓰고 테스트가 읽는다) */
export const CREDS_FILE = path.join(TMP_DIR, "creds.json");

/** 주문서에 보이는 가짜 입금 계좌 (실제 은행·계좌가 아니다) */
export const E2E_BANK_ACCOUNT = "가상은행 000-000-000000 테스트상점";
