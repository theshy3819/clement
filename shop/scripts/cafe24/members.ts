// Cafe24 관리자 화면에서 내려받은 회원 엑셀/CSV 를 읽어 .data/cafe24/raw/customers.json 으로 바꾼다.
// API 의 개인정보 권한(mall.read_privacy)이 없을 때 회원을 옮기는 길이다. 그다음은 cafe24:load 가 API 로 받은 것과 똑같이 넣는다.
//
// 사용법:
//   npx tsx --env-file-if-exists=.env.local scripts/cafe24/members.ts -- "C:\경로\회원목록.csv"     (.csv, .xlsx, Cafe24 가 주는 표 형식 .xls)
//   npx tsx --env-file-if-exists=.env.local scripts/cafe24/members.ts                                .data/cafe24/members.* 파일이 하나 있으면 그것을 읽는다
//
// - 열 이름으로 항목을 찾는다 (아이디·이름·이메일·휴대전화·회원가입일·최종접속일·가용적립금·SMS/이메일 수신여부).
//   '아이디' 열은 꼭 있어야 한다. 찾지 못한 항목과 쓰지 않은 열은 화면에 알려 준다 (회원 정보 자체는 출력하지 않는다).
// - 내려받은 파일에는 개인정보가 들어 있다. .data/cafe24 안에 두고(커밋되지 않음) 이전이 끝나면 지울 것.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { readXlsx } from "../../src/lib/server/xlsx";
import { readRaw, workDir, writeRaw } from "./lib/files";
import { htmlToText } from "./lib/html";
import type { RawCustomer } from "./lib/types";

type Field = "member_id" | "name" | "email" | "cellphone" | "phone" | "created_date" | "last_login_date" | "available_points" | "sms" | "news_mail" | "use_blacklist";

/** 항목별 열 이름 후보 (앞에 있을수록 우선). 비교할 때 띄어쓰기·기호·대소문자는 무시한다 */
const ALIASES: Record<Field, string[]> = {
  member_id: ["아이디", "회원아이디", "회원ID", "ID", "id"],
  name: ["이름", "회원명", "성명", "고객명", "이름(한글)"],
  email: ["이메일", "이메일주소", "email", "e-mail"],
  cellphone: ["휴대전화", "휴대폰", "휴대폰번호", "휴대전화번호", "핸드폰", "핸드폰번호"],
  phone: ["일반전화", "전화번호", "유선전화", "집전화"],
  created_date: ["회원가입일", "가입일", "가입일시", "가입일자", "회원가입일시"],
  last_login_date: ["최종접속일", "최근접속일", "마지막접속일", "최종로그인", "최근로그인일", "최종접속일시"],
  available_points: ["가용적립금", "사용가능적립금", "가용 적립금", "적립금"],
  sms: ["SMS수신여부", "SMS수신", "SMS수신동의", "문자수신여부", "문자수신"],
  news_mail: ["이메일수신여부", "메일수신여부", "이메일수신", "이메일수신동의", "뉴스메일", "뉴스레터수신여부"],
  use_blacklist: ["불량회원", "불량회원여부"],
};
const LABELS: Record<Field, string> = {
  member_id: "아이디",
  name: "이름",
  email: "이메일",
  cellphone: "휴대전화",
  phone: "일반전화",
  created_date: "가입일",
  last_login_date: "최종 접속일",
  available_points: "가용 적립금",
  sms: "SMS 수신",
  news_mail: "이메일 수신",
  use_blacklist: "불량회원",
};

const norm = (s: string) => s.replace(/[\s_\-()[\]/.·:]/g, "").toLowerCase();

/** UTF-8 이 아니면 CP949 (엑셀의 'CSV(쉼표로 분리)' 기본값) */
function decodeText(buf: Buffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^\uFEFF/, "");
  } catch {
    return new TextDecoder("euc-kr").decode(buf);
  }
}

/** CSV 한 파일 → 줄·칸. 따옴표 안의 쉼표·줄바꿈·"" 를 처리한다. 탭으로 나뉜 파일도 받는다 */
function parseCsv(text: string): string[][] {
  const sep = text.slice(0, text.indexOf("\n") + 1 || undefined).includes("\t") && !text.slice(0, 200).includes(",") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows;
}

function readRows(file: string): string[][] {
  const buf = readFileSync(file);
  if (buf[0] === 0x50 && buf[1] === 0x4b) {
    const sheet = readXlsx(buf).find((s) => s.rows.length);
    if (!sheet) throw new Error("엑셀 파일에 내용이 없습니다.");
    return sheet.rows;
  }
  if (buf[0] === 0xd0 && buf[1] === 0xcf) {
    throw new Error("예전 엑셀 형식(.xls)입니다. 엑셀에서 열어 'Excel 통합 문서(.xlsx)' 또는 'CSV' 로 다시 저장한 뒤 실행하세요.");
  }
  const text = decodeText(buf);
  // Cafe24 의 .xls 는 실제로는 HTML 표인 경우가 많다
  if (/^\s*<(?:!doctype|html|meta|table|\?xml)/i.test(text)) {
    return (text.match(/<tr\b[\s\S]*?<\/tr>/gi) ?? []).map((tr) =>
      [...tr.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((m) => htmlToText(m[1])),
    );
  }
  return parseCsv(text);
}

/** 날짜를 'YYYY-MM-DD HH:mm:ss' 로 (한국 시간). 엑셀 날짜 숫자, 2019.03.02, 2019/3/2 14:00 도 받는다 */
function cleanDate(v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    // 엑셀 날짜 일련번호 (1900 기준). 셀에 적힌 시각을 그대로 읽는다
    const d = new Date(Math.round((Number(s) - 25569) * 86_400_000));
    return d.toISOString().slice(0, 19).replace("T", " ");
  }
  const m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})\.?(?:[\sT]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (!m) return null;
  const p = (x: string | undefined) => (x ?? "0").padStart(2, "0");
  return `${m[1]}-${p(m[2])}-${p(m[3])} ${p(m[4])}:${p(m[5])}:${p(m[6])}`;
}

const YES = /^(t|y|yes|true|1|o|수신|수신함|수신동의|동의|동의함|예|허용)$/i;
const flag = (v: string) => (YES.test(v.trim()) ? "T" : "F");

function findFile(): string {
  const given = process.argv.slice(2).find((a) => !a.startsWith("--"));
  if (given) {
    if (!existsSync(given)) throw new Error(`파일이 없습니다: ${given}`);
    return given;
  }
  const dir = workDir();
  const found = existsSync(dir) ? readdirSync(dir).filter((f) => /^members\.(csv|xlsx|xls)$/i.test(f)) : [];
  if (found.length !== 1) throw new Error('회원 파일을 지정하세요. 예: npx tsx --env-file-if-exists=.env.local scripts/cafe24/members.ts -- "C:\\경로\\회원목록.csv"');
  return path.join(dir, found[0]);
}

function main() {
  const file = findFile();
  const rows = readRows(file).filter((r) => r.some((c) => c.trim()));

  // 머리줄: 앞의 10줄 안에서 '아이디' 열이 있는 줄
  const idNames = ALIASES.member_id.map(norm);
  const headAt = rows.slice(0, 10).findIndex((r) => r.some((c) => idNames.includes(norm(c))));
  if (headAt < 0) throw new Error("'아이디' 열을 찾지 못했습니다. Cafe24 회원 엑셀 다운로드에서 아이디 항목을 포함해 다시 받으세요.");
  const head = rows[headAt].map((c) => c.trim());
  const headNorm = head.map(norm);

  const col = {} as Partial<Record<Field, number>>;
  for (const field of Object.keys(ALIASES) as Field[]) {
    for (const alias of ALIASES[field]) {
      const i = headNorm.indexOf(norm(alias));
      if (i >= 0 && !Object.values(col).includes(i)) {
        col[field] = i;
        break;
      }
    }
  }

  const byId = new Map<string, RawCustomer>();
  // 탈퇴한 회원이 섞여 있으면 옮기지 않는다
  const withdrawnAt = headNorm.indexOf("탈퇴일");
  let withdrawn = 0;
  let blank = 0;
  let duplicate = 0;
  for (const r of rows.slice(headAt + 1)) {
    const get = (f: Field) => (col[f] != null ? (r[col[f]!] ?? "").trim() : undefined);
    const memberId = get("member_id");
    if (!memberId) {
      blank++;
      continue;
    }
    if (withdrawnAt >= 0 && (r[withdrawnAt] ?? "").trim()) {
      withdrawn++;
      continue;
    }
    if (byId.has(memberId)) {
      duplicate++;
      continue;
    }
    const points = get("available_points")?.replace(/[^\d.-]/g, "");
    byId.set(memberId, {
      member_id: memberId,
      name: get("name") ?? null,
      email: get("email") ?? null,
      cellphone: get("cellphone") ?? null,
      phone: get("phone") ?? null,
      created_date: cleanDate(get("created_date") ?? ""),
      last_login_date: cleanDate(get("last_login_date") ?? ""),
      available_points: points || null,
      ...(col.sms != null ? { sms: flag(get("sms")!) } : {}),
      ...(col.news_mail != null ? { news_mail: flag(get("news_mail")!) } : {}),
      ...(col.use_blacklist != null ? { use_blacklist: flag(get("use_blacklist")!) } : {}),
    });
  }
  const list = [...byId.values()];
  if (!list.length) throw new Error("회원 줄이 없습니다.");

  const had = readRaw<RawCustomer[]>("customers");
  writeRaw("customers", list);

  console.log(`✓ 회원 ${list.length.toLocaleString()}명 → .data/cafe24/raw/customers.json${had ? ` (전에 있던 ${had.length.toLocaleString()}명 파일을 바꿈)` : ""}`);
  console.log("\n읽은 항목:");
  for (const f of Object.keys(ALIASES) as Field[]) {
    if (f === "use_blacklist" && col[f] == null) continue;
    const filled = list.filter((c) => {
      const v = c[f as keyof RawCustomer];
      return v != null && v !== "";
    }).length;
    console.log(`  ${LABELS[f]}: ${col[f] != null ? `'${head[col[f]!]}' 열 (값 있는 회원 ${filled.toLocaleString()}명)` : "열 없음"}`);
  }
  const unused = head.filter((h, i) => h && !Object.values(col).includes(i));
  if (unused.length) console.log(`\n쓰지 않은 열: ${unused.join(", ")}`);

  const warn: string[] = [];
  if (col.email == null) warn.push("이메일 열이 없습니다. 새 쇼핑몰 는 이메일로 로그인하므로 이메일 없이는 회원이 로그인할 수 없습니다.");
  if (col.created_date == null) warn.push("가입일 열이 없습니다. 가입일이 오늘로 들어갑니다.");
  else if (list.some((c) => !c.created_date)) warn.push(`가입일을 읽지 못한 회원 ${list.filter((c) => !c.created_date).length}명 (오늘 날짜로 들어감).`);
  if (col.sms == null || col.news_mail == null) warn.push("SMS·이메일 수신여부 열이 둘 다 있어야 광고 수신 동의를 옮길 수 있습니다. 없는 쪽은 미동의로 봅니다.");
  if (col.available_points == null) warn.push("가용 적립금 열이 없어 적립금은 옮기지 않습니다.");
  if (duplicate) warn.push(`아이디가 같은 줄 ${duplicate}개는 건너뛰었습니다 (처음 나온 줄만 씀).`);
  if (withdrawn) warn.push(`탈퇴일이 있는 회원 ${withdrawn}명은 건너뛰었습니다.`);
  if (blank) warn.push(`아이디가 빈 줄 ${blank}개는 건너뛰었습니다.`);
  for (const w of warn) console.log(`! ${w}`);
  console.log("\n다음: npx tsx --env-file-if-exists=.env.local scripts/cafe24/load.ts -- --only=customers   (미리보기)");
}

try {
  main();
  process.exit(0);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
