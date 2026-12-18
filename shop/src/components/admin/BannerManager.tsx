"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/client/api";
import { uploadImage } from "@/lib/client/upload";
import { BANNER_ZIP_MAX, BannerZipError, buildBanner, readZip } from "@/lib/banner-zip";
import { Field, ImageField, liveState, PeriodFields, periodText, RowActions, toKstLocal } from "./ContentFields";
import { adminBtn, adminInput } from "./ui";
import { ErrorNote, useAdminAction } from "./useAdminAction";
import { heroTextLayout, type HeroAlign, type HeroValign } from "@/lib/hero-text";
import { imageVariant, thumbSrc } from "@/lib/image";

export type BannerRow = {
  id: number;
  position: "hero" | "strip" | "footer" | "lookbook";
  eyebrow: string;
  title: string;
  subtitle: string;
  href: string;
  imageUrl: string | null;
  mobileImageUrl: string | null;
  hideText: boolean;
  /** 메인 슬라이드의 문구 위치 */
  textAlign: HeroAlign;
  textValign: HeroValign;
  bgFrom: string;
  bgTo: string;
  dark: boolean;
  sortOrder: number;
  active: boolean;
  startsAt: string | null;
  endsAt: string | null;
  /** 모션(HTML) 파일이 올라가 있는지. 내용은 화면으로 받지 않는다 */
  hasHtml?: boolean;
  hasMobileHtml?: boolean;
  /** 미리보기 주소의 캐시 구분값 */
  htmlVersion?: number;
};


const POSITIONS = {
  hero: { label: "메인 슬라이드", desc: "메인 맨 위. 여러 개면 5초마다 넘어갑니다. 배너 크기는 PC 1920×600, 모바일 720×767. 슬라이드마다 사진을 올리거나, 움직이는 배너(zip 파일)를 올릴 수 있습니다." },
  strip: { label: "띠 배너", desc: "메인 화면 가운데 한 줄 배너. 노출 중인 것 중 순서가 가장 앞선 하나만 보입니다." },
  footer: {
    label: "푸터 위 배너",
    desc: "모든 화면 맨 아래(푸터 바로 위) 이미지 배너. 올린 이미지 비율 그대로 화면 폭에 맞춰 줄어듭니다. 모바일용 이미지를 따로 올릴 수 있습니다. 노출 중인 것 중 순서가 가장 앞선 하나만 보입니다.",
  },
  lookbook: {
    label: "갤러리 카드",
    desc: "메인 화면 갤러리(룩북) 구역의 카드. 노출 중인 카드가 순서대로 모두 보입니다(PC 한 줄에 3장, 최대 12장). 사진은 세로로 긴 3:4 비율(예: 900×1200)을 권장합니다. 카드가 하나도 없으면 갤러리 구역은 숨겨집니다.",
  },
} as const;

const empty = (position: BannerRow["position"]) => ({
  position,
  eyebrow: "",
  title: "",
  subtitle: "",
  href: "/",
  imageUrl: null as string | null,
  mobileImageUrl: null as string | null,
  hideText: false,
  textAlign: "left" as HeroAlign,
  textValign: "auto" as HeroValign,
  bgFrom: position === "strip" ? "#f3f4f6" : "#e5e7eb",
  bgTo: position === "strip" ? "#f3f4f6" : "#c9ccd1",
  dark: false,
  sortOrder: 0,
  active: true,
  startsAt: "",
  endsAt: "",
  // 모션 배너 내용 (zip 을 풀어 만든 HTML). undefined = 올라가 있는 것을 그대로 둠, null = 지움, 글자 = 새로 올림
  html: undefined as string | null | undefined,
  mobileHtml: undefined as string | null | undefined,
});
type Form = ReturnType<typeof empty>;
type Existing = { hasHtml: boolean; hasMobileHtml: boolean; version: number };

/** only 를 주면 그 위치의 배너만 관리한다 (메인 슬라이드 / 배너 관리) */
export function BannerManager({ rows, now, only }: { rows: BannerRow[]; now: number; only?: BannerRow["position"][] }) {
  const [editing, setEditing] = useState<{ id: number | null; form: Form; existing?: Existing } | null>(null);
  return (
    <div className="space-y-8">
      {editing && <BannerForm key={editing.id ?? "new"} id={editing.id} initial={editing.form} existing={editing.existing} onDone={() => setEditing(null)} />}
      {(Object.keys(POSITIONS) as BannerRow["position"][]).filter((pos) => !only || only.includes(pos)).map((pos) => (
        <section key={pos} className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-ink">{POSITIONS[pos].label}</h2>
              <p className="text-[12px] text-sub">{POSITIONS[pos].desc}</p>
            </div>
            <button type="button" className={adminBtn.primary} onClick={() => setEditing({ id: null, form: empty(pos) })}>
              + {POSITIONS[pos].label} 추가
            </button>
          </div>
          <ul className="space-y-2">
            {rows
              .filter((r) => r.position === pos)
              .map((r) => (
                <BannerItem
                  key={r.id}
                  row={r}
                  now={now}
                  onEdit={() =>
                    setEditing({
                      id: r.id,
                      form: { ...r, startsAt: toKstLocal(r.startsAt), endsAt: toKstLocal(r.endsAt), html: undefined, mobileHtml: undefined },
                      existing: { hasHtml: !!r.hasHtml, hasMobileHtml: !!r.hasMobileHtml, version: r.htmlVersion ?? 0 },
                    })
                  }
                />
              ))}
          </ul>
          {!rows.some((r) => r.position === pos) && <p className="rounded-xl border border-line bg-white py-8 text-center text-[13px] text-sub">등록된 배너가 없습니다.</p>}
        </section>
      ))}
    </div>
  );
}

function BannerItem({ row, now, onEdit }: { row: BannerRow; now: number; onEdit: () => void }) {
  const { busy, error, run } = useAdminAction();
  const state = liveState(row.active, row.startsAt, row.endsAt, now);
  return (
    <li className="flex flex-wrap items-center gap-4 rounded-xl border border-line bg-white p-3">
      <div className="relative h-16 w-28 shrink-0 overflow-hidden rounded-lg" style={{ background: `linear-gradient(135deg, ${row.bgFrom}, ${row.bgTo})` }}>
        {row.hasHtml || row.hasMobileHtml ? (
          // 모션 배너: PC 크기(1920×600)로 그린 뒤 상자 높이(64px)에 맞춰 줄이고 가운데를 보여 준다
          <iframe
            title=""
            aria-hidden
            tabIndex={-1}
            sandbox="allow-scripts"
            loading="lazy"
            src={`/slide-html/${row.id}?v=${row.htmlVersion ?? 0}`}
            className="pointer-events-none absolute left-1/2 top-0 origin-top-left border-0"
            style={{ width: 1920, height: 600, transform: `scale(${64 / 600}) translateX(-50%)` }}
          />
        ) : (
          (row.imageUrl ?? row.mobileImageUrl) && (
            // eslint-disable-next-line @next/next/no-img-element -- 미리보기
            <img src={thumbSrc((row.imageUrl ?? row.mobileImageUrl)!)} alt="" className="h-full w-full object-cover" />
          )
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-[14px] font-semibold text-ink">
          <span className={`rounded px-1.5 py-0.5 text-[11px] font-bold ${state.cls}`}>{state.label}</span>
          {(row.hasHtml || row.hasMobileHtml) && <span className="rounded bg-brand/10 px-1.5 py-0.5 text-[11px] font-bold text-brand">모션</span>}
          <span className="truncate">{row.title.replace("\n", " ")}</span>
        </p>
        <p className="mt-0.5 truncate text-[12px] text-sub">
          {row.href} · {periodText(row.startsAt, row.endsAt)}
        </p>
        <ErrorNote error={error} />
      </div>
      <RowActions endpoint={`/api/admin/banners/${row.id}`} active={row.active} sortOrder={row.sortOrder} onEdit={onEdit} run={run} busy={busy} label="배너" />
    </li>
  );
}

function BannerForm({ id, initial, existing, onDone }: { id: number | null; initial: Form; existing?: Existing; onDone: () => void }) {
  const { busy, error, run } = useAdminAction();
  const [f, setF] = useState<Form>(initial);
  const set = (patch: Partial<Form>) => setF((cur) => ({ ...cur, ...patch }));
  const hero = f.position === "hero";
  const strip = f.position === "strip";
  const footer = f.position === "footer";
  const look = f.position === "lookbook";
  const background = `linear-gradient(135deg, ${f.bgFrom}, ${f.bgTo})`;
  const text = heroTextLayout(f.textAlign, f.textValign);
  // 미리보기에 띄울 모션: 방금 올린 zip 이 먼저, 없으면 올라가 있는 것
  const kept = f.html === undefined && !!id && (!!existing?.hasHtml || !!existing?.hasMobileHtml);
  const frame = (mobile: boolean): { srcDoc: string } | { src: string } | null =>
    !hero
      ? null
      : typeof f.html === "string"
        ? { srcDoc: mobile && typeof f.mobileHtml === "string" ? f.mobileHtml : f.html }
        : kept
          ? { src: `/slide-html/${id}?${mobile ? "m=1&" : ""}v=${existing?.version ?? 0}` }
          : null;
  const motion = frame(true);
  const motionPc = frame(false);

  return (
    <form
      className="space-y-4 rounded-xl border border-ink bg-white p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await run(() => (id ? api(`/api/admin/banners/${id}`, { method: "PUT", body: f }) : api("/api/admin/banners", { body: f })));
        if (ok) onDone();
      }}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-bold text-ink">
          {POSITIONS[f.position].label} {id ? "수정" : "추가"}
        </h2>
        <button type="button" className={adminBtn.small} onClick={onDone}>
          닫기
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            {!footer && (
              <Field label={strip || look ? "버튼 문구" : "머리말 (기간·태그)"} hint={look ? "비우면 '구매하러 가기'" : strip ? "비우면 '바로가기'" : "예: 12.01 – 12.31"}>
                <input className={adminInput} maxLength={40} value={f.eyebrow} onChange={(e) => set({ eyebrow: e.target.value })} />
              </Field>
            )}
            <Field label="누르면 갈 주소" hint="/category/sale 처럼 사이트 안 주소, 또는 https:// 주소 (바깥 주소는 새 창으로 열립니다)">
              <input className={adminInput} required maxLength={300} value={f.href} onChange={(e) => set({ href: e.target.value })} />
            </Field>
          </div>
          <Field
            label={footer ? "이미지 설명" : "제목"}
            hint={footer ? "화면에는 보이지 않고, 이미지를 볼 수 없는 고객과 검색엔진에 읽힙니다. 예: 카드 무이자 할부 안내" : hero ? "엔터로 줄바꿈 (두 줄 권장)" : undefined}
          >
            {hero ? (
              <textarea className={`${adminInput} h-auto py-2 leading-6`} rows={2} required maxLength={80} value={f.title} onChange={(e) => set({ title: e.target.value })} />
            ) : (
              <input className={adminInput} required maxLength={80} value={f.title} onChange={(e) => set({ title: e.target.value })} />
            )}
          </Field>
          {!footer && (
            <Field label="설명">
              <input className={adminInput} maxLength={120} value={f.subtitle} onChange={(e) => set({ subtitle: e.target.value })} />
            </Field>
          )}
          {hero && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="문구 가로 정렬">
                <select className={adminInput} value={f.textAlign} onChange={(e) => set({ textAlign: e.target.value as HeroAlign })} disabled={f.hideText}>
                  <option value="left">왼쪽</option>
                  <option value="center">가운데</option>
                  <option value="right">오른쪽</option>
                </select>
              </Field>
              <Field label="문구 세로 위치" hint={f.hideText ? "문구를 표시하지 않는 배너라 쓰이지 않습니다." : undefined}>
                <select className={adminInput} value={f.textValign} onChange={(e) => set({ textValign: e.target.value as HeroValign })} disabled={f.hideText}>
                  <option value="auto">기본 (아래)</option>
                  <option value="top">위</option>
                  <option value="middle">가운데</option>
                  <option value="bottom">아래</option>
                </select>
              </Field>
            </div>
          )}
          {hero && (
            <div className="grid gap-3 sm:grid-cols-2">
              <ImageField label="PC 이미지 (1920×600)" value={f.imageUrl} onChange={(imageUrl) => set({ imageUrl })} hint="없으면 아래 배경색으로 채웁니다." />
              <ImageField
                label="모바일 이미지 (720×767)"
                value={f.mobileImageUrl}
                onChange={(mobileImageUrl) => set({ mobileImageUrl })}
                hint="없으면 PC 이미지의 가운데를 잘라 보여줍니다."
              />
            </div>
          )}
          {look && <ImageField label="사진" value={f.imageUrl} onChange={(imageUrl) => set({ imageUrl })} hint="세로로 긴 3:4 비율 권장 (예: 900×1200). 비율이 다르면 가운데 기준으로 잘려 보입니다. 없으면 아래 배경색으로 채웁니다." />}
          {footer && (
            <div className="grid gap-3 sm:grid-cols-2">
              <ImageField label="PC 이미지 (필수)" value={f.imageUrl} onChange={(imageUrl) => set({ imageUrl })} hint="가로로 긴 이미지. 비율 그대로 화면 폭에 맞춰 줄어듭니다 (가로 1600px 까지 선명)." />
              <ImageField label="모바일 이미지 (선택)" value={f.mobileImageUrl} onChange={(mobileImageUrl) => set({ mobileImageUrl })} hint="화면 폭 768px 미만에서 이 이미지로 바뀝니다. 비우면 PC 이미지를 그대로 줄여 보여줍니다." />
            </div>
          )}
          {hero && (
            <div className="space-y-2 rounded-lg border border-line bg-[#fafafa] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] font-semibold text-ink">움직이는 배너 (zip 파일)</p>
                <span className="flex gap-3 text-[12px] font-semibold text-brand">
                  <Link href="/admin/banners/guide" target="_blank" className="hover:underline">
                    양식 안내
                  </Link>
                  <a href="/samples/main-slide-sample.zip" download className="hover:underline">
                    샘플 zip 받기
                  </a>
                </span>
              </div>
              <p className="text-[12px] leading-5 text-sub">
                모션 배너 폴더를 zip 으로 압축해 올리면 사진 대신 그 화면이 슬라이드에 나옵니다. zip 안에는 index.html(PC용)이 꼭 있어야 하고, mobile.html(모바일용)과 images 폴더의 사진을 함께 넣을 수
                있습니다. 배너 전체가 위의 &lsquo;누르면 갈 주소&rsquo;로 연결됩니다.
              </p>
              <ZipField value={f.html} hasMobile={typeof f.mobileHtml === "string"} has={!!existing?.hasHtml || !!existing?.hasMobileHtml} onChange={(html, mobileHtml) => set({ html, mobileHtml })} />
            </div>
          )}
          {hero && (
            <label className="flex items-start gap-1.5 text-[13px] text-ink">
              <input type="checkbox" className="mt-0.5" checked={f.hideText} onChange={(e) => set({ hideText: e.target.checked })} />
              <span>
                이미지에 글자가 들어 있음
                <span className="block text-[12px] text-sub">제목·설명·버튼을 배너 위에 겹쳐 그리지 않습니다. 제목은 화면 낭독과 목록에서만 쓰입니다.</span>
              </span>
            </label>
          )}
          <div className="flex flex-wrap items-end gap-4">
            {!footer && (
              <Field label="배경색">
                <span className="flex items-center gap-1.5">
                  <input type="color" aria-label="배경 시작 색" value={f.bgFrom} onChange={(e) => set({ bgFrom: e.target.value })} className="h-10 w-12 cursor-pointer rounded border border-line" />
                  <span className="text-sub">→</span>
                  <input type="color" aria-label="배경 끝 색" value={f.bgTo} onChange={(e) => set({ bgTo: e.target.value })} className="h-10 w-12 cursor-pointer rounded border border-line" />
                </span>
              </Field>
            )}
            <Field label="순서" hint="작을수록 앞">
              <input className={`${adminInput} max-w-[80px]`} inputMode="numeric" value={f.sortOrder} onChange={(e) => set({ sortOrder: Number(e.target.value.replace(/\D/g, "") || 0) })} />
            </Field>
            <label className="flex h-10 items-center gap-1.5 text-[13px] text-ink">
              <input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} /> 보이기
            </label>
          </div>
          <PeriodFields startsAt={f.startsAt} endsAt={f.endsAt} onChange={(v) => set(v)} />
        </div>

        <div>
          <span className="mb-1 block text-[12px] font-semibold text-ink">미리보기</span>
          {look ? (
            <div className="max-w-[240px]">
              <div className="aspect-[3/4] overflow-hidden" style={{ background }}>
                {f.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- 미리보기
                  <img src={imageVariant(f.imageUrl, 800)} alt="" className="h-full w-full object-cover" />
                )}
              </div>
              <p className="mt-3 text-[15px] font-bold text-ink">{f.title || "제목"}</p>
              {f.subtitle && <p className="mt-0.5 text-[13px] text-sub">{f.subtitle}</p>}
              <span className="mt-2 inline-block text-[12px] font-semibold text-brand">{f.eyebrow || "구매하러 가기"} →</span>
            </div>
          ) : footer ? (
            f.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- 미리보기
              <img src={imageVariant(f.imageUrl, 800)} alt="" className="block h-auto w-full rounded-lg border border-line" />
            ) : (
              <div className="grid h-24 place-items-center rounded-lg border border-dashed border-line text-[12px] text-sub">이미지를 올리세요</div>
            )
          ) : strip ? (
            <div className="flex items-center justify-between gap-3 border border-line px-5 py-5" style={{ background }}>
              <div className="min-w-0">
                <p className="truncate text-[16px] font-bold text-ink">{f.title || "제목"}</p>
                <p className="mt-1 truncate text-[12px] text-sub">{f.subtitle}</p>
              </div>
              <span className="shrink-0 bg-ink px-3 py-2 text-[12px] font-semibold text-white">{f.eyebrow || "바로가기"} →</span>
            </div>
          ) : (
            <div className="relative aspect-[720/767] overflow-hidden rounded-lg text-white" style={{ background }}>
              {motion ? (
                // 올린 HTML 은 격리된 틀(sandbox) 안에서만 돈다
                <iframe title="모션 배너 미리보기" sandbox="allow-scripts" className="pointer-events-none absolute inset-0 h-full w-full border-0" {...motion} />
              ) : null}
              {!motion && (f.mobileImageUrl ?? f.imageUrl) && (
                // eslint-disable-next-line @next/next/no-img-element -- 미리보기
                <img src={imageVariant((f.mobileImageUrl ?? f.imageUrl)!, 800)} alt="" className="absolute inset-0 h-full w-full object-cover" />
              )}
              {!f.hideText && !motion && (
                <>
                  <div className={`absolute inset-0 ${text.scrim}`} aria-hidden />
                  <div className={`absolute inset-0 p-6 pb-10 ${text.box}`}>
                    {f.eyebrow && <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.28em] text-white/80">{f.eyebrow}</p>}
                    <p className="whitespace-pre-line text-[26px] font-extrabold uppercase leading-[1.04]">{f.title || "제목"}</p>
                    {f.subtitle && <p className="mt-2 text-[12px] text-white/80">{f.subtitle}</p>}
                  </div>
                </>
              )}
            </div>
          )}
          <p className="mt-1 text-[11px] text-sub">{look ? "갤러리 카드" : footer ? "PC 이미지" : strip ? "띠 배너" : "모바일 모양(720×767)"} 미리보기</p>
          {motionPc && (
            <>
              <PcPreview background={background} frame={motionPc} />
              <p className="mt-1 text-[11px] text-sub">PC 모양(1920×600) 미리보기</p>
            </>
          )}
        </div>
      </div>

      <ErrorNote error={error} />
      <button className={adminBtn.brand} disabled={busy}>
        {busy ? "저장 중…" : "저장"}
      </button>
    </form>
  );
}

/**
 * 모션 배너 zip 올리기 (양식: lib/banner-zip.ts). 브라우저에서 zip 을 풀어 사진을 올리고 경로를 바꾼 HTML 을 만든다.
 * 새 zip 은 PC용·모바일용을 함께 바꾼다 (zip 에 mobile.html 이 없으면 모바일용은 비운다).
 */
function ZipField({
  value,
  hasMobile,
  has,
  onChange,
}: {
  value: string | null | undefined;
  hasMobile: boolean;
  has: boolean;
  onChange: (html: string | null | undefined, mobileHtml: string | null | undefined) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [info, setInfo] = useState<{ name: string; images: number; unused: string[] } | null>(null);
  const fresh = typeof value === "string";
  const state = working ?? (fresh ? `새 zip: ${info?.name ?? ""} (사진 ${info?.images ?? 0}장, 모바일용 ${hasMobile ? "있음" : "없음 — PC용을 같이 씀"})` : value === null ? (has ? "저장하면 지워집니다" : "없음") : has ? "올라가 있음" : "없음");

  async function pick(file: File | undefined) {
    if (input.current) input.current.value = "";
    if (!file) return;
    setError(null);
    if (file.size > BANNER_ZIP_MAX) return setError(`zip 파일은 ${BANNER_ZIP_MAX / 1024 / 1024}MB 까지 올릴 수 있습니다.`);
    setWorking("zip 을 여는 중…");
    try {
      const bundle = await buildBanner(
        await readZip(await file.arrayBuffer()),
        (img) => uploadImage(img, "/api/admin/uploads"),
        (done, total) => setWorking(total ? `사진 올리는 중… ${done}/${total}` : "정리하는 중…"),
      );
      setInfo({ name: file.name, images: bundle.images, unused: bundle.unused });
      onChange(bundle.html, bundle.mobileHtml);
    } catch (e) {
      setError(e instanceof BannerZipError ? e.message : `zip 을 처리하지 못했습니다${e instanceof Error && e.message ? `: ${e.message}` : "."}`);
    } finally {
      setWorking(null);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" className={adminBtn.small} disabled={!!working} onClick={() => input.current?.click()}>
          zip 파일 고르기
        </button>
        {!working && (fresh || (has && value !== null)) && (
          <button type="button" className={adminBtn.small} onClick={() => onChange(has ? null : undefined, has ? null : undefined)}>
            지우기
          </button>
        )}
        {!working && value === null && has && (
          <button type="button" className={adminBtn.small} onClick={() => onChange(undefined, undefined)}>
            되돌리기
          </button>
        )}
        <span className={`text-[12px] ${working || fresh || (has && value !== null) ? "font-semibold text-brand" : "text-sub"}`}>{state}</span>
      </div>
      <input ref={input} type="file" accept=".zip,application/zip,application/x-zip-compressed" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      {error && <p className="mt-1.5 text-[12px] leading-5 text-[#d93036]">{error}</p>}
      {fresh && !error && <p className="mt-1.5 text-[11px] text-sub">아래 미리보기로 확인한 뒤 [저장]을 눌러야 반영됩니다.</p>}
      {fresh && !!info?.unused.length && <p className="mt-1 text-[11px] text-sub">HTML 에서 쓰지 않아 올리지 않은 사진: {info.unused.slice(0, 6).join(", ")}{info.unused.length > 6 ? ` 외 ${info.unused.length - 6}개` : ""}</p>}
    </div>
  );
}

/**
 * PC 모양 미리보기. 배너를 실제 PC 크기(1920×600)로 그린 뒤 상자 폭에 맞춰 통째로 줄여 보여 준다.
 * 작은 상자에 그대로 그리면 배너가 좁은 화면으로 알고 글자가 넘치기 때문.
 */
function PcPreview({ background, frame }: { background: string; frame: { srcDoc: string } | { src: string } }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / 1920));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className="relative mt-3 aspect-[1920/600] overflow-hidden rounded-lg" style={{ background }}>
      {scale > 0 && (
        <iframe
          title="모션 배너 PC 미리보기"
          sandbox="allow-scripts"
          className="pointer-events-none absolute left-0 top-0 origin-top-left border-0"
          style={{ width: 1920, height: 600, transform: `scale(${scale})` }}
          {...frame}
        />
      )}
    </div>
  );
}
