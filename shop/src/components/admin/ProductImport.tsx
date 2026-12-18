"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { adminBtn } from "@/components/admin/ui";
import { won } from "@/lib/format";
import { uploadImage } from "@/lib/client/upload";
import { LARGE_UPLOAD_MAX_BYTES } from "@/lib/image";

type Issue = { row: number; message: string };
type Preview = {
  products: {
    row: number;
    action: "create" | "update";
    code: string | null;
    name: string;
    categoryLabel: string;
    price: number;
    salePrice: number | null;
    status: "active" | "hidden" | "soldout";
    optionSubjects: string[];
    options: { name: string; stock: number; priceDelta: number }[];
    imageCount: number;
  }[];
  errors: Issue[];
  errorCount: number;
  warnings: Issue[];
  files: string[];
};


const statusLabel = { active: "판매중", hidden: "숨김", soldout: "품절" } as const;
/** 서버와 같은 규칙: 경로를 떼고 소문자 */
const fileKey = (s: string) => (s.split(/[\\/]/).pop() ?? s).trim().normalize("NFC").toLowerCase();

async function postForm<T>(fd: FormData): Promise<T> {
  const res = await fetch("/api/admin/products/import", { method: "POST", body: fd });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(json?.error?.message ?? "요청을 처리하지 못했습니다.") as Error & { details?: { errors?: Issue[] } };
    err.details = json?.error?.details;
    throw err;
  }
  return json as T;
}

export function ProductImport() {
  const [excel, setExcel] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [photos, setPhotos] = useState<Map<string, File>>(new Map());
  const [uploaded, setUploaded] = useState<Map<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<Issue[]>([]);
  const [done, setDone] = useState<{ created: number; updated: number } | null>(null);
  // 사진 없이 등록: 사진 칸을 무시하고 나중에 상품 수정 화면에서 넣는다
  const [skipPhotos, setSkipPhotos] = useState(false);
  const excelRef = useRef<HTMLInputElement>(null);

  async function check(file: File) {
    setExcel(file);
    setPreview(null);
    setError(null);
    setServerErrors([]);
    setDone(null);
    setBusy("엑셀을 확인하고 있어요…");
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", "preview");
      setPreview(await postForm<Preview>(fd));
    } catch (e) {
      setError(e instanceof Error ? e.message : "엑셀을 읽지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  function addPhotos(list: FileList | null) {
    // 입력칸을 비우면 FileList 도 비므로 먼저 배열로 복사한다
    const picked = Array.from(list ?? []).filter((f) => /\.(jpe?g|png|webp|gif)$/i.test(f.name));
    if (!picked.length) return;
    setPhotos((cur) => {
      const next = new Map(cur);
      for (const f of picked) next.set(fileKey(f.name), f);
      return next;
    });
  }

  const needed = skipPhotos ? [] : (preview?.files ?? []);
  const missing = needed.filter((n) => !photos.has(n));
  // 정지 사진은 올릴 때 브라우저가 줄이므로, 미리 막는 건 줄일 수 없는 GIF 뿐
  const tooBig = needed.filter((n) => { const f = photos.get(n); return !!f && f.type === "image/gif" && f.size > LARGE_UPLOAD_MAX_BYTES; });
  const ready = !!preview && !preview.errorCount && preview.products.length > 0 && !missing.length && !tooBig.length && !busy;

  async function commit() {
    if (!excel || !preview) return;
    setError(null);
    setServerErrors([]);
    try {
      // 사진을 하나씩 올린다 (요청 크기 제한 때문에). 이미 올린 건 다시 올리지 않는다
      const map = new Map(uploaded);
      const todo = needed.filter((n) => !map.has(n));
      setBusy("사진을 올리고 있어요…");
      setProgress({ done: 0, total: todo.length });
      let i = 0;
      const worker = async () => {
        while (i < todo.length) {
          const name = todo[i++];
          const url = await uploadImage(photos.get(name)!, "/api/admin/uploads").catch((e) => {
            throw new Error(`사진 '${name}': ${e instanceof Error ? e.message : "올리지 못했습니다."}`);
          });
          map.set(name, url);
          setUploaded(new Map(map));
          setProgress((p) => (p ? { ...p, done: p.done + 1 } : p));
        }
      };
      await Promise.all([worker(), worker(), worker()]);

      setBusy("상품을 등록하고 있어요…");
      setProgress(null);
      const fd = new FormData();
      fd.append("file", excel);
      fd.append("mode", "commit");
      fd.append("images", JSON.stringify(Object.fromEntries(needed.map((n) => [n, map.get(n)!]))));
      if (skipPhotos) fd.append("skipImages", "1");
      setDone(await postForm<{ created: number; updated: number }>(fd));
      setPreview(null);
      setExcel(null);
      setPhotos(new Map());
      setUploaded(new Map());
      setSkipPhotos(false);
      if (excelRef.current) excelRef.current.value = "";
    } catch (e) {
      setError(e instanceof Error ? e.message : "등록하지 못했습니다.");
      const details = (e as { details?: { errors?: Issue[] } }).details;
      if (details?.errors) setServerErrors(details.errors);
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  const updates = preview?.products.filter((p) => p.action === "update").length ?? 0;
  const issues = [...(preview?.errors ?? []), ...serverErrors];

  return (
    <div className="space-y-5">
      {done != null && (
        <div className="rounded-xl border border-[#bfe8cf] bg-[#e9f8ef] px-5 py-4 text-[14px] text-[#18794e]">
          상품 <b>{done.created}개</b>를 새로 등록{done.updated > 0 && <>하고 <b>{done.updated}개</b>를 수정</>}했습니다.{" "}
          <Link href="/admin/products" className="font-bold underline underline-offset-2">
            상품 목록 보기
          </Link>
        </div>
      )}

      <Step n={1} title="양식 내려받기">
        <p className="text-[13px] text-sub">현재 분류 목록과 작성 방법이 들어 있는 엑셀 양식입니다. 분류를 새로 만들었다면 다시 내려받으세요.</p>
        <a href="/api/admin/products/import" download className={`${adminBtn.outline} mt-3`}>
          엑셀 양식 내려받기
        </a>
      </Step>

      <Step n={2} title="작성한 엑셀 올리기">
        <p className="mb-3 text-[13px] text-sub">내려받은 양식(.xlsx) 그대로, 또는 CSV로 저장한 파일을 올립니다.</p>
        <input
          ref={excelRef}
          type="file"
          aria-label="올릴 엑셀 파일"
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          onChange={(e) => e.target.files?.[0] && check(e.target.files[0])}
          className="block text-[13px] file:mr-3 file:h-10 file:rounded-lg file:border file:border-line file:bg-white file:px-4 file:font-semibold"
        />
        {preview && (
          <p className="mt-3 text-[13px]">
            상품 <b>{preview.products.length}개</b>
            {updates > 0 && ` (새로 ${preview.products.length - updates} · 수정 ${updates})`} · 옵션 <b>{preview.products.reduce((n, p) => n + p.options.length, 0)}개</b> · 사진{" "}
            <b>{preview.files.length}장</b>
            {preview.errorCount > 0 && <b className="ml-2 text-[#d93036]">고칠 곳 {preview.errorCount}개</b>}
          </p>
        )}
      </Step>

      {issues.length > 0 && (
        <IssueList tone="error" title="엑셀에서 고칠 곳 (고친 뒤 다시 올려 주세요)" items={issues} more={(preview?.errorCount ?? 0) - (preview?.errors.length ?? 0)} />
      )}
      {preview && preview.warnings.length > 0 && <IssueList tone="warn" title="확인해 주세요 (등록은 됩니다)" items={preview.warnings} />}

      {preview && preview.files.length > 0 && (
        <Step n={3} title="사진 파일 선택">
          <label className="mb-3 flex cursor-pointer items-start gap-2 text-[13px]">
            <input type="checkbox" className="mt-0.5" checked={skipPhotos} onChange={(e) => setSkipPhotos(e.target.checked)} />
            <span>
              <b>사진 없이 등록</b>
              <span className="block text-sub">엑셀의 사진 칸을 무시합니다. 새 상품은 사진 없이 등록되고, 이미 있는 상품은 지금 사진을 그대로 둡니다. 사진은 나중에 상품 수정 화면에서 넣으세요.</span>
            </span>
          </label>
          {!skipPhotos && (
          <>
          <p className="text-[13px] text-sub">엑셀에 적은 사진 파일들을 한꺼번에 고르세요. 폴더째 골라도 됩니다. 이름이 같은 파일만 쓰입니다.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <label className={`${adminBtn.outline} cursor-pointer`}>
              사진 파일 고르기
              <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={(e) => (addPhotos(e.target.files), (e.target.value = ""))} />
            </label>
            <label className={`${adminBtn.outline} cursor-pointer`}>
              폴더 고르기
              <input
                type="file"
                multiple
                className="sr-only"
                // 폴더 선택 (크롬·엣지·사파리 지원)
                webkitdirectory=""
                onChange={(e) => (addPhotos(e.target.files), (e.target.value = ""))}
              />
            </label>
          </div>
          <p className="mt-3 text-[13px]">
            필요한 사진 {needed.length}장 중 <b>{needed.length - missing.length}장</b> 준비됨
            {missing.length > 0 && <span className="text-[#d93036]"> · 없는 사진 {missing.length}장</span>}
          </p>
          {missing.length > 0 && <p className="mt-1 break-all text-[12px] text-[#d93036]">{missing.slice(0, 30).join(", ")}{missing.length > 30 ? " …" : ""}</p>}
          {tooBig.length > 0 && <p className="mt-1 break-all text-[12px] text-[#d93036]">20MB가 넘는 GIF: {tooBig.join(", ")}</p>}
          </>
          )}
        </Step>
      )}

      {preview && preview.products.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[720px] text-[13px]">
            <thead className="bg-[#fafafa] text-left text-sub">
              <tr>
                <th className="px-3 py-2.5 font-semibold">줄</th>
                <th className="px-3 py-2.5 font-semibold">상품명</th>
                <th className="px-3 py-2.5 font-semibold">분류</th>
                <th className="px-3 py-2.5 text-right font-semibold">가격</th>
                <th className="px-3 py-2.5 font-semibold">상태</th>
                <th className="px-3 py-2.5 font-semibold">옵션 (재고)</th>
                <th className="px-3 py-2.5 text-right font-semibold">사진</th>
              </tr>
            </thead>
            <tbody>
              {preview.products.map((p) => (
                <tr key={p.row} className="border-t border-line align-top">
                  <td className="px-3 py-2.5 text-sub tabular-nums">{p.row}</td>
                  <td className="px-3 py-2.5 font-semibold text-ink">
                    {p.action === "update" && <span className="mr-1.5 rounded bg-[#eef3ff] px-1.5 py-0.5 text-[11px] font-bold text-[#2f5bd3]">수정</span>}
                    {p.name}
                    {p.code && <span className="ml-1.5 text-[12px] font-normal text-sub">{p.code}</span>}
                  </td>
                  <td className="px-3 py-2.5">{p.categoryLabel}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                    {p.salePrice != null ? (
                      <>
                        <span className="mr-1 text-[12px] text-sub line-through">{won(p.price)}</span>
                        {won(p.salePrice)}
                      </>
                    ) : (
                      won(p.price)
                    )}
                  </td>
                  <td className="px-3 py-2.5">{statusLabel[p.status]}</td>
                  <td className="px-3 py-2.5 text-sub">
                    {p.optionSubjects.length > 0 && <b className="mr-1 font-semibold text-ink">[{p.optionSubjects.join(" / ")}]</b>}
                    {p.options.length > 20 && `${p.options.length}개 · `}
                    {p.options.slice(0, 20).map((o) => `${o.name}${o.priceDelta ? ` (${o.priceDelta > 0 ? "+" : ""}${o.priceDelta.toLocaleString()})` : ""} ${o.stock}`).join(" · ")}
                    {p.options.length > 20 && " …"}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{p.imageCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-[#fff0f0] px-4 py-3 text-[13px] text-[#d93036]">
          {error}
        </p>
      )}

      {preview && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={!ready} onClick={commit} className={adminBtn.brand}>
            {updates ? `${preview.products.length}개 상품 등록·수정하기` : `${preview.products.length}개 상품 등록하기`}
          </button>
          {busy && (
            <span className="text-[13px] text-sub">
              {busy}
              {progress && progress.total > 0 && ` ${progress.done} / ${progress.total}`}
            </span>
          )}
          {!busy && !ready && <span className="text-[13px] text-sub">{preview.errorCount ? "엑셀의 고칠 곳을 먼저 고쳐 주세요." : missing.length ? "필요한 사진을 모두 골라 주세요." : ""}</span>}
        </div>
      )}
      {!preview && busy && <p className="text-[13px] text-sub">{busy}</p>}
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-white p-5">
      <h2 className="mb-2 flex items-center gap-2 text-[15px] font-bold text-ink">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-ink text-[12px] text-white">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function IssueList({ tone, title, items, more = 0 }: { tone: "error" | "warn"; title: string; items: Issue[]; more?: number }) {
  const cls = tone === "error" ? "border-[#ffd4d4] bg-[#fff6f6] text-[#d93036]" : "border-[#ffe2b8] bg-[#fff9f0] text-[#b25e00]";
  return (
    <div className={`rounded-xl border px-5 py-4 ${cls}`}>
      <p className="mb-2 text-[13px] font-bold">{title}</p>
      <ul className="max-h-64 space-y-1 overflow-y-auto text-[13px]">
        {items.map((it, i) => (
          <li key={i}>
            <span className="mr-2 inline-block min-w-14 font-semibold tabular-nums">{it.row}번째 줄</span>
            {it.message}
          </li>
        ))}
        {more > 0 && <li>… 외 {more}개</li>}
      </ul>
    </div>
  );
}
