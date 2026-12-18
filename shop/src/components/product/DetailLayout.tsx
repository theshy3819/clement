import { Fragment, type CSSProperties } from "react";
import { imageSources } from "@/lib/image";
import { BOX_PAD_IN, BOX_PAD_OUT, DETAIL_WIDTH, DETAIL_WRAP_CLASS, FONTS, blockFonts, detailCss, detailFontLinks, isBox, listRows, trimTable, txtStyle, visibleBlocks, type DetailBlock } from "@/lib/detail-layout";

// 상세페이지 빌더로 만든 블록을 그린다 (쇼핑몰 상품 상세, 관리자 편집기의 미니뷰·템플릿 미리보기가 같이 쓴다).
// 마크업: <div class="detail-doc"> 안에 cdb-img / cdb-txt / cdb-space / cdb-line,
// 사진 줄(cdb-imgs), 목록(cdb-list: 정보표·포인트 카드), 사이즈표(cdb-tbl).
// 모양은 인라인 style 로 주고, 클래스는 화면이 좁을 때 글씨를 줄이는 CSS(detailCss)가 쓴다.

const IMG_SIZES = `(min-width: ${DETAIL_WIDTH}px) ${DETAIL_WIDTH}px, 100vw`;

// 바탕색: 같은 색 블록이 이어질 때 소수점 높이 때문에 블록 사이에 가는 흰 줄이 비치지 않도록, 아래로 1px 같은 색을 덧칠한다
const bgOf = (b: { bg?: string }): CSSProperties => (b.bg ? { background: `#${b.bg}`, boxShadow: `0 1px 0 #${b.bg}` } : {});
/** 사진 폭(%)을 줄였으면 가운데에 그 폭으로 */
const widthOf = (wd: number | undefined): CSSProperties => ({ width: `${Math.min(100, Math.max(30, wd ?? 100))}%`, margin: "0 auto" });

/** 블록 한 개. alts 는 사진 설명이 비었을 때 넣을 기본값 (사진 줄은 칸 순서대로) */
export function DetailBlockView({ block: b, alts = [], sizes = IMG_SIZES, lazy = true }: { block: DetailBlock; alts?: string[]; sizes?: string; lazy?: boolean }) {
  if (b.t === "img") {
    return (
      <div className="cdb-img" style={{ margin: 0, padding: 0, lineHeight: 0, textAlign: "center", ...bgOf(b) }}>
        <div style={widthOf(b.wd)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- 업로드 때 미리 만든 크기(srcset). GIF 는 여기서 움직인다 */}
          <img
            {...imageSources(b.src, sizes, { animate: true })}
            alt={b.alt || alts[0] || ""}
            loading={lazy ? "lazy" : undefined}
            decoding="async"
            // 원래 크기에 맡기면 큰 사진이 1600px 보다 작을 때 srcset 1600w 로 잘못 계산돼 작게 보이므로 늘 칸에 꽉 채운다
            style={{ display: "block", width: "100%", height: "auto" }}
          />
        </div>
      </div>
    );
  }
  if (b.t === "imgs") {
    const items = b.items.filter((x) => x.src);
    if (!items.length) return null;
    return (
      <div className="cdb-imgs" style={{ margin: 0, padding: 0, lineHeight: 0, ...bgOf(b) }}>
        <div style={{ ...widthOf(b.wd), display: "grid", gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`, gap: "1.6%" }}>
          {items.map((x, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- 업로드 때 미리 만든 크기(srcset)
            <img
              key={i}
              {...imageSources(x.src, sizes)}
              alt={x.alt || alts[i] || ""}
              loading={lazy ? "lazy" : undefined}
              decoding="async"
              style={{ display: "block", width: "100%", aspectRatio: b.r, objectFit: "cover" }}
            />
          ))}
        </div>
      </div>
    );
  }
  if (b.t === "txt") {
    const lines = b.text.split("\n").map((line, i) => (
      <Fragment key={i}>
        {i > 0 && <br />}
        {line}
      </Fragment>
    ));
    const cls = `cdb-txt cdb-s-${b.s} cdb-a-${b.a} cdb-f-${b.f} cdb-z-${b.z} cdb-w-${b.w} cdb-c-${b.c}`;
    if (isBox(b)) {
      // 글자 박스: 바깥 칸에는 배경을 칠하지 않고, 글자를 감싼 상자에만 칠한다. 상자 위치는 글 정렬을 따른다
      return (
        <p className={`${cls} cdb-bgbox`} style={{ ...txtStyle(b), textAlign: b.a, margin: 0, padding: BOX_PAD_OUT, wordBreak: "keep-all" }}>
          <span className="cdb-box-in" style={{ display: "inline-block", maxWidth: "100%", boxSizing: "border-box", verticalAlign: "top", backgroundColor: `#${b.bg}`, padding: BOX_PAD_IN }}>
            {lines}
          </span>
        </p>
      );
    }
    return (
      <p className={cls} style={{ ...txtStyle(b), textAlign: b.a, margin: 0, padding: "14px 20px", wordBreak: "keep-all", ...bgOf(b) }}>
        {lines}
      </p>
    );
  }
  if (b.t === "list") {
    const rows = listRows(b);
    if (!rows.length) return null;
    const base: CSSProperties = { fontFamily: FONTS.gothic.css, margin: 0, padding: "16px 20px", ...bgOf(b) };
    if (b.look === "cards") {
      return (
        <div className="cdb-list" style={base}>
          <div className="cdb-cards" style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 16, maxWidth: 640, margin: "0 auto" }}>
            {rows.map(([k, v], i) => (
              <div key={i} className="cdb-card" style={{ background: "#fff", padding: "30px 18px", textAlign: "center", color: "#222" }}>
                <div style={{ fontFamily: FONTS.en.css, fontSize: 13, fontWeight: 600, letterSpacing: "0.2em", color: "#b0a8a2" }}>{String(i + 1).padStart(2, "0")}</div>
                {k.trim() && (
                  <div className="cdb-card-t" style={{ marginTop: 10, fontSize: 17, fontWeight: 700, lineHeight: 1.45 }}>
                    {k}
                  </div>
                )}
                {v.trim() && (
                  <div className="cdb-card-d" style={{ marginTop: 8, fontSize: 14, lineHeight: 1.65, color: "#666", whiteSpace: "pre-line" }}>
                    {v}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      );
    }
    const color = `#${b.c || "333333"}`;
    return (
      <div className="cdb-list" style={{ ...base, color }}>
        <dl style={{ maxWidth: 620, margin: "0 auto", borderTop: `1px solid ${color}33` }}>
          {rows.map(([k, v], i) => (
            <div key={i} style={{ display: "flex", gap: 16, padding: "13px 6px", borderBottom: `1px solid ${color}33` }}>
              <dt className="cdb-list-k" style={{ flex: "0 0 28%", fontSize: 15, fontWeight: 700, lineHeight: 1.6 }}>
                {k}
              </dt>
              <dd className="cdb-list-v" style={{ flex: 1, minWidth: 0, margin: 0, fontSize: 15, lineHeight: 1.6, whiteSpace: "pre-line" }}>
                {v}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    );
  }
  if (b.t === "tbl") {
    const t = trimTable(b);
    if (!t) return null;
    const color = `#${t.c || "222222"}`;
    const cell: CSSProperties = { padding: "13px 12px", border: "1px solid #ececec", whiteSpace: "nowrap" };
    return (
      <div className="cdb-tbl" style={{ fontFamily: FONTS.gothic.css, margin: 0, padding: "16px 20px", ...bgOf(b) }}>
        <div className="cdb-tbl-in" style={{ maxWidth: 760, margin: "0 auto", overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", background: "#fff", color, fontSize: 15, lineHeight: 1.5, textAlign: "center" }}>
            <thead>
              <tr>
                {t.head.map((h, i) => (
                  <th key={i} scope="col" style={{ ...cell, background: "#f5f5f5", fontWeight: 700, minWidth: i ? 64 : 96 }}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {t.rows.map((r, i) => (
                <tr key={i}>
                  <th scope="row" style={{ ...cell, background: "#fff", fontWeight: 500 }}>
                    {r[0]}
                  </th>
                  {r.slice(1).map((v, k) => (
                    <td key={k} style={cell}>
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  if (b.t === "space") {
    return (
      <div className={`cdb-space cdb-h-${b.h}`} style={{ height: b.h, lineHeight: 0, fontSize: 0, ...bgOf(b) }}>
        &nbsp;
      </div>
    );
  }
  return (
    <div className="cdb-line" style={{ padding: 20, ...bgOf(b) }}>
      <hr style={{ border: 0, borderTop: "1px solid #ddd", margin: 0, height: 0 }} />
    </div>
  );
}

/** 사진 설명 기본값: [상품명 상세 이미지 N] (N 은 사진 순번). 블록마다 그 블록의 사진 수만큼 */
export function defaultAlts(blocks: DetailBlock[], productName: string): string[][] {
  const name = productName.replace(/\s+/g, " ").trim();
  let n = 0;
  const next = () => (name ? `${name} 상세 이미지 ${++n}` : "");
  return blocks.map((b) => (b.t === "img" ? [next()] : b.t === "imgs" ? b.items.filter((x) => x.src).map(next) : []));
}

/** 쇼핑몰 상품 상세에 넣는 빌더 본문 (쓰인 글꼴과 반응형 CSS 포함) */
export function DetailLayout({ blocks, productName }: { blocks: DetailBlock[]; productName: string }) {
  const list = visibleBlocks(blocks);
  if (!list.length) return null;
  const alts = defaultAlts(list, productName);
  const fonts = new Set(list.flatMap(blockFonts));
  return (
    <>
      {/* 쓰인 글꼴만 불러온다. precedence 를 주면 React 가 <head> 로 올리고 같은 주소는 한 번만 넣는다 (본문 중간에서 글자가 뒤늦게 바뀌지 않게) */}
      {detailFontLinks(fonts).map((href) => (
        <link key={href} rel="stylesheet" href={href} precedence="default" />
      ))}
      <style dangerouslySetInnerHTML={{ __html: detailCss(list) }} />
      <div className={DETAIL_WRAP_CLASS} style={{ maxWidth: DETAIL_WIDTH, margin: "0 auto" }}>
        {list.map((b, i) => (
          <DetailBlockView key={i} block={b} alts={alts[i]} />
        ))}
      </div>
    </>
  );
}
