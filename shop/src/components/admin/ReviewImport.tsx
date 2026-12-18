"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/client/api";
import { adminBtn, fmtDate } from "@/components/admin/ui";
import { ErrorNote, useAdminAction } from "@/components/admin/useAdminAction";

type Issue = { row: number; message: string };
type Preview = {
  total: number;
  valid: number;
  ready: number;
  already: number;
  photos: number;
  videos: number;
  issues: Issue[];
  issueCount: number;
  unmatched: { label: string; count: number }[];
  unmatchedCount: number;
  sample: {
    row: number;
    productName: string;
    authorName: string;
    userType: string;
    rating: number;
    content: string;
    photos: number;
    optionName: string;
    createdAt: string | null;
  }[];
};
type Batch = { next: number | null; total: number; created: number; already: number; photoFailed: number; batchId: string };
type Result = { created: number; photoFailed: number; stopped: boolean; hidden: boolean };
export type ImportBatchRow = { id: string; importedAt: string | null; count: number; visible: number; trashed: number; products: number };

const HEADER = "리뷰번호, 리뷰작성일시, 작성자명, 작성자ID, 작성자종류, 리뷰평점, 상품명, 상품코드, 리뷰내용, 포토URL1~5, 동영상URL1, 구매옵션";

async function postForm<T>(fd: FormData): Promise<T> {
  const res = await fetch("/api/admin/reviews/import", { method: "POST", body: fd, cache: "no-store" });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error?.message ?? "요청을 처리하지 못했습니다.");
  return json as T;
}

export function ReviewImport({ batches }: { batches: ImportBatchRow[] }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  // 따로 고르지 않으면 숨김으로 가져와, 확인한 뒤 노출한다
  const [visible, setVisible] = useState(false);
  const [skipPhotos, setSkipPhotos] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stop = useRef(false);

  const running = !!progress;

  // 가져오는 중에 창을 닫으려 하면 한 번 묻는다 (닫아도 같은 파일을 다시 올리면 이어진다)
  useEffect(() => {
    if (!running) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [running]);

  async function check(f: File) {
    setFile(f);
    setPreview(null);
    setError(null);
    setResult(null);
    setConfirmed(false);
    setBusy("파일을 확인하고 있어요…");
    try {
      const fd = new FormData();
      fd.append("file", f);
      fd.append("mode", "preview");
      setPreview(await postForm<Preview>(fd));
    } catch (e) {
      setError(e instanceof Error ? e.message : "파일을 읽지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  async function commit() {
    if (!file || !preview || !confirmed) return;
    setError(null);
    setResult(null);
    stop.current = false;
    setBusy("후기를 가져오고 있어요…");
    setProgress({ done: 0, total: preview.valid });
    let created = 0;
    let photoFailed = 0;
    let batchId = "";
    try {
      // 서버가 한 번에 몇 건씩만 처리하므로 끝날 때까지 이어서 부른다
      let offset: number | null = 0;
      while (offset != null && !stop.current) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("mode", "commit");
        fd.append("confirm", "1");
        fd.append("offset", String(offset));
        fd.append("status", visible ? "visible" : "hidden");
        if (batchId) fd.append("batchId", batchId);
        if (skipPhotos) fd.append("skipPhotos", "1");
        const b: Batch = await postForm<Batch>(fd);
        batchId = b.batchId;
        created += b.created;
        photoFailed += b.photoFailed;
        offset = b.next;
        setProgress({ done: b.next ?? b.total, total: b.total });
      }
      setResult({ created, photoFailed, stopped: stop.current, hidden: !visible });
      setPreview(null);
      setFile(null);
      setConfirmed(false);
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      // 여기까지 가져온 후기는 남아 있다. 같은 파일을 다시 올리면 남은 것만 들어간다
      setError(`${e instanceof Error ? e.message : "가져오지 못했습니다."} (지금까지 ${created}건을 가져왔습니다. 같은 파일을 다시 올리면 남은 후기만 이어서 가져옵니다.)`);
    } finally {
      setBusy(null);
      setProgress(null);
      // 아래 '가져온 기록'을 새로 읽는다
      router.refresh();
    }
  }

  return (
    <div className="space-y-5">
      {result && (
        <div role="status" className="rounded-xl border border-[#bfe8cf] bg-[#e9f8ef] px-5 py-4 text-[14px] text-[#18794e]">
          후기 <b>{result.created.toLocaleString()}건</b>을 가져왔습니다.
          {result.hidden && result.created > 0 && " 지금은 숨김 상태입니다. 후기 목록에서 확인한 뒤 노출로 바꿔 주세요."}
          {result.stopped && " (중간에 멈췄습니다. 같은 파일을 다시 올리면 남은 후기만 이어서 가져옵니다.)"}
          {result.photoFailed > 0 && ` 사진 ${result.photoFailed.toLocaleString()}장은 받지 못해 빼고 넣었습니다.`}{" "}
          <Link href="/admin/reviews?source=imported" className="font-bold underline underline-offset-2">
            가져온 후기 보기
          </Link>
        </div>
      )}

      <Step n={1} title="후기 파일 준비">
        <p className="text-[13px] text-sub">이전 쇼핑몰에서 내려받은 후기 파일을, 첫 줄(머리줄)이 아래와 같은 엑셀(.xlsx) 또는 CSV 로 맞춰 올립니다. 열 순서는 달라도 됩니다.</p>
        <p className="mt-2 rounded-lg bg-[#fafafa] px-3 py-2 text-[12px] break-keep text-ink">{HEADER}</p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-[13px] text-sub">
          <li>
            후기는 <b className="text-ink">상품코드</b>가 같은 상품에 붙습니다. 코드가 없거나 다르면 상품명이 똑같은 상품을 찾습니다. 상품을 먼저 등록해 두세요.
          </li>
          <li>포토URL의 사진은 이 쇼핑몰 저장소로 옮겨 담습니다. 동영상은 가져오지 않습니다.</li>
          <li>리뷰번호를 기억해 두므로 같은 파일을 다시 올려도 두 번 들어가지 않습니다.</li>
          <li>
            가져온 후기는 고객 화면에 <b className="text-ink">&lsquo;이전 쇼핑몰 후기&rsquo;</b>로 표시되고, 상품의 평균 별점은 이 쇼핑몰의 구매 후기만으로 계산합니다. 적립금은 나가지 않습니다.
          </li>
          <li>별점이 없는 글은 가져오지 않습니다 (임의로 별점을 채우지 않습니다).</li>
        </ul>
        <a href="/api/admin/reviews/import" download className={`${adminBtn.outline} mt-3`}>
          빈 양식 내려받기
        </a>
      </Step>

      <Step n={2} title="파일 올리기">
        <label htmlFor="review-import-file" className="sr-only">
          후기 파일
        </label>
        <input
          id="review-import-file"
          ref={fileRef}
          type="file"
          disabled={running}
          accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
          onChange={(e) => e.target.files?.[0] && check(e.target.files[0])}
          className="block w-full max-w-full text-[13px] file:mr-3 file:h-10 file:rounded-lg file:border file:border-line file:bg-white file:px-4 file:font-semibold"
        />
        <p className="mt-2 text-[12px] text-sub">4MB, 20,000줄까지. 더 많으면 나눠서 올려 주세요.</p>
        {preview && (
          <p className="mt-3 text-[13px]">
            전체 {preview.total.toLocaleString()}줄 중 가져올 후기 <b>{preview.ready.toLocaleString()}건</b> · 사진 <b>{preview.photos.toLocaleString()}장</b>
            {preview.already > 0 && ` · 이미 가져온 후기 ${preview.already.toLocaleString()}건`}
            {preview.issueCount > 0 && <b className="ml-2 text-[#b25e00]">건너뛰는 줄 {preview.issueCount.toLocaleString()}개</b>}
          </p>
        )}
      </Step>

      {preview && preview.unmatched.length > 0 && (
        <div className="rounded-xl border border-[#ffe2b8] bg-[#fff9f0] px-5 py-4 text-[#b25e00]">
          <p className="mb-2 text-[13px] font-bold">쇼핑몰에 없는 상품 {preview.unmatchedCount.toLocaleString()}개 (이 상품의 후기는 건너뜁니다)</p>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-[13px]">
            {preview.unmatched.map((u) => (
              <li key={u.label} className="break-all">
                {u.label} <span className="tabular-nums">· 후기 {u.count.toLocaleString()}건</span>
              </li>
            ))}
            {preview.unmatchedCount > preview.unmatched.length && <li>… 외 {preview.unmatchedCount - preview.unmatched.length}개</li>}
          </ul>
        </div>
      )}
      {preview && preview.issues.length > 0 && (
        <div className="rounded-xl border border-[#ffe2b8] bg-[#fff9f0] px-5 py-4 text-[#b25e00]">
          <p className="mb-2 text-[13px] font-bold">건너뛰는 줄 (나머지는 가져옵니다)</p>
          <ul className="max-h-64 space-y-1 overflow-y-auto text-[13px]">
            {preview.issues.map((it, i) => (
              <li key={i} className="break-all">
                <span className="mr-2 inline-block min-w-14 font-semibold tabular-nums">{it.row}번째 줄</span>
                {it.message}
              </li>
            ))}
            {preview.issueCount > preview.issues.length && <li>… 외 {(preview.issueCount - preview.issues.length).toLocaleString()}개</li>}
          </ul>
        </div>
      )}

      {preview && preview.ready > 0 && (
        <Step n={3} title="가져오는 방법">
          <fieldset className="space-y-2 text-[13px]">
            <legend className="sr-only">가져온 후기의 노출</legend>
            <label className="flex cursor-pointer items-start gap-2">
              <input type="radio" name="review-status" className="mt-0.5" checked={!visible} disabled={running} onChange={() => setVisible(false)} />
              <span>
                <b>숨김으로 가져오기</b> <span className="text-sub">후기 관리에서 확인한 뒤 노출로 바꿉니다. (권장)</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2">
              <input type="radio" name="review-status" className="mt-0.5" checked={visible} disabled={running} onChange={() => setVisible(true)} />
              <span>
                <b>바로 노출</b> <span className="text-sub">가져오자마자 상품 상세·메인에 보입니다.</span>
              </span>
            </label>
            <label className="flex cursor-pointer items-start gap-2 pt-2">
              <input type="checkbox" className="mt-0.5" checked={skipPhotos} disabled={running} onChange={(e) => setSkipPhotos(e.target.checked)} />
              <span>
                <b>사진 없이 글만 가져오기</b>
                <span className="block text-sub">사진을 옮기지 않아 빨리 끝납니다. 나중에 사진만 따로 넣을 수는 없습니다.</span>
              </span>
            </label>
            {preview.videos > 0 && <p className="pt-1 text-sub">동영상이 있는 후기 {preview.videos.toLocaleString()}건은 동영상을 빼고 가져옵니다.</p>}
          </fieldset>
        </Step>
      )}

      {preview && preview.sample.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-line bg-white">
          {/* 좁은 화면: 카드, 넓은 화면: 표 */}
          <ul className="divide-y divide-line md:hidden">
            {preview.sample.map((r) => (
              <li key={r.row} className="px-4 py-3 text-[13px]">
                <p className="font-semibold text-ink">{r.productName}</p>
                <p className="mt-0.5 text-[12px] text-sub">
                  {r.row}번째 줄 · {r.authorName} · 평점 {r.rating}
                  {r.photos > 0 && ` · 사진 ${r.photos}`} · {r.createdAt ? fmtDate(r.createdAt) : "오늘"}
                </p>
                <p className="mt-1 break-all text-sub">{r.content}</p>
              </li>
            ))}
          </ul>
          <table className="hidden w-full text-[13px] md:table">
            <thead className="bg-[#fafafa] text-left text-sub">
              <tr>
                <th scope="col" className="px-3 py-2.5 font-semibold">줄</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">상품</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">작성자</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">평점</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">내용</th>
                <th scope="col" className="px-3 py-2.5 text-right font-semibold">사진</th>
                <th scope="col" className="px-3 py-2.5 font-semibold">작성일시</th>
              </tr>
            </thead>
            <tbody>
              {preview.sample.map((r) => (
                <tr key={r.row} className="border-t border-line align-top">
                  <td className="px-3 py-2.5 text-sub tabular-nums">{r.row}</td>
                  <td className="px-3 py-2.5 font-semibold text-ink">
                    {r.productName}
                    {r.optionName && <span className="block text-[12px] font-normal text-sub">{r.optionName}</span>}
                  </td>
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    {r.authorName}
                    {r.userType && <span className="ml-1 text-[12px] text-sub">{r.userType}</span>}
                  </td>
                  <td className="px-3 py-2.5 tabular-nums">{r.rating}</td>
                  <td className="px-3 py-2.5 break-all text-sub">{r.content}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{r.photos || ""}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-sub tabular-nums">{r.createdAt ? fmtDate(r.createdAt) : "오늘"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {preview.ready > preview.sample.length && <p className="border-t border-line px-3 py-2 text-[12px] text-sub">앞의 {preview.sample.length}건만 보여 줍니다.</p>}
        </div>
      )}

      {preview && preview.ready > 0 && (
        <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-white px-5 py-4 text-[13px] text-ink">
          <input type="checkbox" className="mt-0.5" checked={confirmed} disabled={running} onChange={(e) => setConfirmed(e.target.checked)} />
          <span>
            <b>이 파일의 후기는 이전 쇼핑몰에서 실제 구매 고객이 직접 쓴 후기이며, 내용·별점·작성자를 고치지 않았음을 확인합니다.</b>
            <span className="mt-1 block text-sub">
              직접 지어낸 글이나 고친 글을 고객 후기처럼 올리면 거짓·과장 광고로 제재를 받을 수 있습니다. 누가 어떤 파일을 가져왔는지는 운영 기록에 남습니다.
            </span>
          </span>
        </label>
      )}

      {error && (
        <p role="alert" className="rounded-lg bg-[#fff0f0] px-4 py-3 text-[13px] text-[#d93036]">
          {error}
        </p>
      )}

      {preview && (
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" disabled={!preview.ready || !!busy || !confirmed} onClick={commit} className={adminBtn.brand}>
            후기 {preview.ready.toLocaleString()}건 가져오기
          </button>
          {running && (
            <button type="button" onClick={() => (stop.current = true)} className={adminBtn.outline}>
              멈추기
            </button>
          )}
          <span className="text-[13px] text-sub" aria-live="polite">
            {busy}
            {busy && progress && progress.total > 0 && ` ${progress.done.toLocaleString()} / ${progress.total.toLocaleString()}`}
            {running && " · 이 화면을 닫지 마세요. 닫혔다면 같은 파일을 다시 올리면 이어집니다."}
            {!busy && preview.ready > 0 && !confirmed && "위 확인란에 체크하면 가져올 수 있습니다."}
            {!busy && !preview.ready && (preview.already ? "새로 가져올 후기가 없습니다. 모두 이미 가져왔습니다." : "가져올 수 있는 후기가 없습니다.")}
          </span>
        </div>
      )}
      {!preview && busy && (
        <p className="text-[13px] text-sub" aria-live="polite">
          {busy}
        </p>
      )}

      <ImportBatches batches={batches} disabled={running} />
    </div>
  );
}

/** 가져온 기록: 한 번 가져온 묶음마다 한 줄. 묶음 단위로 되돌린다 */
function ImportBatches({ batches, disabled }: { batches: ImportBatchRow[]; disabled: boolean }) {
  const { busy, error, run } = useAdminAction();

  async function undo(b: ImportBatchRow) {
    if (!window.confirm(`이 묶음으로 가져온 후기 ${b.count.toLocaleString()}건을 모두 지울까요?\n다른 묶음과 고객이 직접 쓴 후기는 그대로 둡니다. 지운 뒤에는 되돌릴 수 없지만, 같은 파일을 다시 올리면 다시 가져올 수 있습니다.`)) return;
    await run(() => api(`/api/admin/reviews/import?batch=${encodeURIComponent(b.id)}`, { method: "DELETE" }));
  }

  return (
    <section aria-labelledby="import-batches" className="rounded-xl border border-line bg-white p-5">
      <h2 id="import-batches" className="text-[15px] font-bold text-ink">
        가져온 기록
      </h2>
      <p className="mt-1 text-[13px] text-sub">잘못 가져왔으면 묶음 단위로 되돌릴 수 있습니다. 되돌리면 그 묶음으로 들어온 후기만 지워집니다.</p>
      <div className="mt-3">
        <ErrorNote error={error} />
      </div>
      {batches.length === 0 ? (
        <p className="py-8 text-center text-[13px] text-sub">아직 가져온 후기가 없습니다.</p>
      ) : (
        <ul className="mt-2 divide-y divide-line">
          {batches.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-[13px]">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-ink">
                  {b.importedAt ? fmtDate(b.importedAt) : b.id} <span className="font-normal text-sub">· 후기 {b.count.toLocaleString()}건 · 상품 {b.products.toLocaleString()}개</span>
                </p>
                <p className="mt-0.5 text-[12px] text-sub">
                  노출 {b.visible.toLocaleString()}건 · 숨김 {(b.count - b.visible - b.trashed).toLocaleString()}건
                  {b.trashed > 0 && ` · 휴지통 ${b.trashed.toLocaleString()}건`}
                </p>
              </div>
              <div className="flex gap-1.5">
                <Link href={`/admin/reviews?batch=${encodeURIComponent(b.id)}`} className={adminBtn.small}>
                  후기 보기
                </Link>
                <button type="button" disabled={busy || disabled} onClick={() => undo(b)} className={`${adminBtn.small} text-[#d93036]`}>
                  되돌리기
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-line bg-white p-5">
      <h2 className="mb-2 flex items-center gap-2 text-[15px] font-bold text-ink">
        <span aria-hidden className="grid h-6 w-6 place-items-center rounded-full bg-ink text-[12px] text-white">
          {n}
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}
