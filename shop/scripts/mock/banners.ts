// 사용법: npm run mock:banners            — 메인 배너 사진을 만들고(없는 것만) 개발 DB 의 메인 배너에 넣는다
//         npm run mock:banners -- --seed   — 사진은 만들지 않고 이미 있는 사진만 넣는다
// Codex CLI(ChatGPT 로그인, image_generation)로 MOCK_IMAGE_DIR(기본 .data/mock-images)에 banner-*.png 를 만든다.
// 마음에 안 드는 사진은 지우고 다시 실행하면 그 사진만 다시 만든다.
// 넣을 때는 실제 업로드처럼 WebP 여러 크기로 만들어 업로드 폴더(UPLOAD_DIR, 기본 .data/uploads)에 저장하고, 제목이 아래 표와 같은 hero 배너의 image_url 만 바꾼다.
// 로컬 DB(localhost) 에서만 실행된다.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { saveMockImage } from "../lib/local-image";

const dir = path.resolve(process.env.MOCK_IMAGE_DIR ?? ".data/mock-images");
const uploadDir = path.resolve(process.env.UPLOAD_DIR ?? ".data/uploads");

const NO_BRAND =
  "No brand names, logos, monograms, signature patterns or any readable text anywhere in the image. Do not imitate any real product. No real celebrities.";
// 배너 위(모바일) 또는 옆(PC)에 제목 글자가 올라가므로 아래쪽은 비워 둔다
const LAYOUT =
  "Square 1:1 hero banner photo for a Korean online general store. Keep the main subject in the upper and center part of the frame and leave the lower third calm and uncluttered (plain floor, wall or soft blur) because headline text will be placed over it. Photorealistic, clean and simple.";

// 제목은 데모 큰 배너(src/lib/commerce/home.ts)와 같아야 한다
const banners = [
  {
    file: "banner-sale.png",
    title: "매일 쓰는 것들\n최대 25% 할인",
    prompt: `${LAYOUT} Everyday essentials on sale: a plain insulated tumbler, a pouch of mixed nuts and a pale-blue toner bottle arranged on a low plinth, deep teal lighting, soft reflections, calm and minimal, overall dark tones so white headline text stays readable. ${NO_BRAND}`,
  },
  {
    file: "banner-new.png",
    title: "새로 들어온 상품",
    prompt: `${LAYOUT} New arrivals: a matte ceramic mug, two small lit candles in glass jars and a folded navy umbrella on a wooden shelf, warm terracotta and brown palette, soft evening light, overall dark tones so white headline text stays readable. ${NO_BRAND}`,
  },
];

function instructions(todo: typeof banners) {
  return [
    `You are producing mock banner photos for a development database of a small Korean online general store.`,
    `Use your built-in image generation tool to create the images below, one image per item, in order.`,
    `After each image is generated, copy the generated PNG file into this folder with exactly the given file name: ${dir}`,
    `Do not create, edit or delete any other files. When done, reply with the list of saved files.`,
    ``,
    ...todo.map((b, i) => `${i + 1}. ${b.file}\n   ${b.prompt}`),
  ].join("\n");
}

function runCodex(prompt: string): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn("codex", ["exec", "--skip-git-repo-check", "--sandbox", "workspace-write", "-C", dir, "-"], {
      shell: process.platform === "win32",
      stdio: ["pipe", "ignore", "pipe"],
    });
    let err = "";
    child.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
    child.stdin.end(prompt);
    child.on("close", (code) => {
      if (code) console.error(`codex exit ${code}\n${err}`);
      resolve(code ?? 1);
    });
  });
}

function assertLocalDb() {
  if (process.env.NODE_ENV === "production") throw new Error("목업 데이터는 production 에서 넣을 수 없습니다.");
  const url = process.env.DATABASE_URL;
  if (!url) return;
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "::1"].includes(host)) throw new Error(`로컬 DB 에만 넣을 수 있습니다 (DATABASE_URL 호스트: ${host}).`);
}

async function seed() {
  assertLocalDb();
  const { db, schema } = await import("../../src/lib/db");
  const { and, eq } = await import("drizzle-orm");
  const sharp = (await import("sharp")).default;
  mkdirSync(uploadDir, { recursive: true });
  for (const b of banners) {
    const src = path.join(dir, b.file);
    if (!existsSync(src)) {
      console.log(`✗ ${b.file} 없음 — 건너뜀`);
      continue;
    }
    const body = await sharp(await readFile(src)).resize({ width: 1400, withoutEnlargement: true }).png().toBuffer();
    const { url } = await saveMockImage(body, path.basename(b.file, ".png"), uploadDir);
    const updated = await db
      .update(schema.banners)
      .set({ imageUrl: url, updatedAt: new Date() })
      .where(and(eq(schema.banners.position, "hero"), eq(schema.banners.title, b.title)))
      .returning({ id: schema.banners.id });
    console.log(`${updated.length ? "✓" : "✗ 제목이 같은 배너 없음"} ${b.file} → ${url}`);
  }
  // 메인 화면 캐시 무효화는 개발 서버가 다음 요청 때 DB 를 다시 읽도록 관리자 화면에서 저장하거나 서버를 다시 띄우면 된다
  process.exit(0);
}

async function main() {
  mkdirSync(dir, { recursive: true });
  if (!process.argv.includes("--seed")) {
    const todo = banners.filter((b) => !existsSync(path.join(dir, b.file)));
    if (todo.length) {
      console.log(`→ 배너 사진 ${todo.length}장 생성 (${dir})`);
      const t0 = Date.now();
      await runCodex(instructions(todo));
      const missing = todo.filter((b) => !existsSync(path.join(dir, b.file))).map((b) => b.file);
      console.log(`${missing.length ? "✗ 누락: " + missing.join(", ") : "✓ 생성 완료"} (${Math.round((Date.now() - t0) / 1000)}s)`);
    }
  }
  await seed();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
