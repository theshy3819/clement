// 회원 닉네임. 가입할 때 비워 두면 아무 말 + 영문·숫자 4자리로 만들어 준다 (예: 졸린감자k7x2).
import { randomInt } from "node:crypto";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { conflict } from "../errors";

const { customers } = schema;

// 아무 말 (꾸미는 말 + 이름씨) + 영문·숫자 4자리. 예: 졸린감자k7x2
const WORDS_A = [
  "졸린", "배고픈", "신난", "수줍은", "용감한", "느긋한", "반짝이는", "말랑한", "엉뚱한", "다정한",
  "씩씩한", "포근한", "새침한", "부지런한", "명랑한", "조용한", "똑똑한", "귀여운", "상냥한", "날쌘",
];
const WORDS_B = [
  "감자", "고양이", "토끼", "구름", "판다", "펭귄", "다람쥐", "호랑이", "곰돌이", "오리",
  "여우", "수달", "고래", "참새", "강아지", "햄스터", "복숭아", "만두", "젤리", "도토리",
];
const ALNUM = "abcdefghijkmnpqrstuvwxyz23456789"; // 헷갈리는 l·o·0·1 은 뺀다

const pick = <T,>(a: readonly T[]) => a[randomInt(a.length)];
const tail = (n: number) => Array.from({ length: n }, () => ALNUM[randomInt(ALNUM.length)]).join("");

/** 한글·영문·숫자 2~12자 */
export const nicknameField = z
  .string()
  .trim()
  .max(12, "닉네임은 12자까지 쓸 수 있습니다.")
  .refine((v) => v === "" || /^[가-힣a-zA-Z0-9]{2,12}$/.test(v), "닉네임은 한글·영문·숫자 2~12자로 정해 주세요.")
  .default("");

/** 최대 12자 (꾸미는 말 4자 + 이름씨 3자 + 4자) */
export const randomNickname = () => `${pick(WORDS_A)}${pick(WORDS_B)}${tail(4)}`;

async function taken(nickname: string, exceptId?: number) {
  const [row] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(exceptId ? and(eq(customers.nickname, nickname), ne(customers.id, exceptId)) : eq(customers.nickname, nickname));
  return !!row;
}

/** 쓸 닉네임을 정한다. 직접 적었으면 겹치는지 보고, 비웠으면 겹치지 않는 닉네임을 만든다 */
export async function pickNickname(wanted: string, exceptId?: number): Promise<string> {
  const v = wanted.trim();
  if (v) {
    if (await taken(v, exceptId)) throw conflict("NICKNAME_TAKEN", "이미 쓰고 있는 닉네임입니다. 다른 닉네임을 적어 주세요.");
    return v;
  }
  for (let i = 0; i < 20; i++) {
    const n = randomNickname();
    if (!(await taken(n))) return n;
  }
  // 400 가지 말 × 약 100만 가지 꼬리라 여기까지 올 일은 거의 없다
  return `${pick(WORDS_B)}${tail(6)}`;
}
