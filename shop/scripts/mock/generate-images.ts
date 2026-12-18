// 사용법: npm run mock:images [-- p01 p05 …]
// Codex CLI(ChatGPT 로그인, image_generation 기능)로 목업 사진을 만들어 MOCK_IMAGE_DIR(기본 .data/mock-images)에 저장한다.
// 이미 있는 파일은 건너뛰므로, 마음에 안 드는 사진은 지우고 다시 실행하면 그 사진만 다시 만든다.
// 동시에 MOCK_IMAGE_CONCURRENCY(기본 3)개 상품씩 만든다.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { mockProducts, reviewPrompt, shotPrompt, shotsOf, type MockProduct } from "./catalog";

const dir = path.resolve(process.env.MOCK_IMAGE_DIR ?? ".data/mock-images");
const concurrency = Number(process.env.MOCK_IMAGE_CONCURRENCY ?? 3);

interface Job {
  file: string;
  prompt: string;
  /** main 컷을 참고 이미지로 써서 같은 상품으로 보이게 할지 */
  ref: boolean;
}

function jobsOf(p: MockProduct): Job[] {
  const jobs: Job[] = shotsOf(p).map((kind) => ({ file: `${p.key}-${kind}.png`, prompt: shotPrompt(p, kind), ref: kind !== "main" }));
  if (p.photoReview) jobs.push({ file: `${p.key}-review.png`, prompt: reviewPrompt(p), ref: true });
  return jobs.filter((j) => !existsSync(path.join(dir, j.file)));
}

function instructions(p: MockProduct, jobs: Job[]) {
  const main = path.join(dir, `${p.key}-main.png`);
  return [
    `You are producing mock product photos for a development database of a small Korean online general store.`,
    `Use your built-in image generation tool to create the images below, one image per item, in order.`,
    `After each image is generated, copy the generated PNG file into this folder with exactly the given file name: ${dir}`,
    `For every item marked [same product], use ${main} as the visual reference (open/view it once it exists) so that the product's color, shape, material and hardware stay identical to the main shot.`,
    `Hard rules for every image: no brand names, logos, monograms, signature patterns or any readable text; do not imitate any real designer product; no real celebrities.`,
    `Do not create, edit or delete any other files. When done, reply with the list of saved files.`,
    ``,
    ...jobs.map((j, i) => `${i + 1}. ${j.file}${j.ref ? " [same product]" : ""}\n   ${j.prompt}`),
  ].join("\n");
}

function runCodex(prompt: string, tag: string): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn("codex", ["exec", "--skip-git-repo-check", "--sandbox", "workspace-write", "-C", dir, "-"], {
      shell: process.platform === "win32",
      stdio: ["pipe", "ignore", "pipe"],
    });
    let err = "";
    child.stderr.on("data", (d) => (err = (err + d).slice(-2000)));
    child.stdin.end(prompt);
    child.on("close", (code) => {
      if (code) console.error(`[${tag}] codex exit ${code}\n${err}`);
      resolve(code ?? 1);
    });
  });
}

async function main() {
  mkdirSync(dir, { recursive: true });
  const only = process.argv.slice(2);
  const queue = mockProducts.filter((p) => !only.length || only.includes(p.key));
  const todo = queue.map((p) => ({ p, jobs: jobsOf(p) })).filter((t) => t.jobs.length);
  console.log(`→ ${todo.length}개 상품, ${todo.reduce((n, t) => n + t.jobs.length, 0)}장 생성 (${dir})`);

  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const { p, jobs } = todo[next++];
      const t0 = Date.now();
      await runCodex(instructions(p, jobs), p.key);
      const missing = jobs.filter((j) => !existsSync(path.join(dir, j.file))).map((j) => j.file);
      console.log(
        `${missing.length ? "✗" : "✓"} ${p.key} ${p.name} (${Math.round((Date.now() - t0) / 1000)}s)${missing.length ? " 누락: " + missing.join(", ") : ""}`,
      );
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
