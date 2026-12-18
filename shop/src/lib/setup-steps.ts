/** 설치 마법사 단계 키. 서버 페이지와 클라이언트 화면이 함께 쓴다 */
export const SETUP_STEP_KEYS = ["account", "shop", "company", "shipping", "pay", "catalog"] as const;
export type SetupStep = (typeof SETUP_STEP_KEYS)[number];
export const isSetupStep = (v: string): v is SetupStep => (SETUP_STEP_KEYS as readonly string[]).includes(v);
