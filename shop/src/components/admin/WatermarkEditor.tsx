"use client";

// 상세페이지 빌더 > 사진 > [워터마크] 창.
//   왼쪽  : 스티커 (기본: 상점 이름·로고 / 내 스티커: 관리자가 올린 투명 배경 PNG). 누르면 사진 위에 바로 놓인다
//   가운데: 사진. 스티커를 끌어 옮기고 오른쪽 아래 모서리로 크기를 바꾼다
// [이 사진에 넣기] 는 사진과 스티커를 합친 새 사진을 올려 그 자리의 사진을 바꾼다 (빌더의 되돌리기로 원래 사진으로 돌아간다).
// [모든 사진에 넣기] 는 같은 배치로 상세의 다른 사진에도 넣는다.
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { api, ApiError } from "@/lib/client/api";
import { uploadImage } from "@/lib/client/upload";
import {
  composeWatermark,
  lastPlacement,
  loadBitmap,
  loadUploadedSticker,
  placeAt,
  PLACES,
  rememberPlacement,
  renderBuiltinStickers,
  UPLOADED_PLACE,
  type BuiltinSticker,
  type Mark,
  type PlaceKey,
  type StickerImage,
  type WatermarkBrand,
} from "@/lib/client/watermark";
import { thumbSrc } from "@/lib/image";

type SavedSticker = { id: number; name: string; src: string; createdAt: string };

const CSS = `
#cdb .cdb-wm{position:fixed;inset:0;z-index:20;display:flex;flex-direction:column;background:rgba(20,20,24,.72)}
#cdb .cdb-wm-box{margin:28px auto;flex:1;width:min(1280px,calc(100vw - 56px));min-height:0;display:flex;flex-direction:column;background:#fff;border-radius:10px;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.35)}
#cdb .cdb-wm-head{flex:0 0 52px;display:flex;align-items:center;gap:10px;padding:0 18px;border-bottom:1px solid #e3e5e8}
#cdb .cdb-wm-head h3{margin:0;font-size:17px;font-weight:700}
#cdb .cdb-wm-head .cdb-sp{flex:1}
#cdb .cdb-wm-body{flex:1;display:flex;min-height:0}
#cdb .cdb-wm-side{flex:0 0 300px;display:flex;flex-direction:column;border-right:1px solid #e3e5e8;min-height:0}
#cdb .cdb-wm-list{flex:1;overflow:auto;padding:14px}
#cdb .cdb-wm-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;margin-bottom:14px}
#cdb .cdb-wm-st{position:relative;display:flex;flex-direction:column;align-items:stretch;padding:0;border:2px solid #e3e5e8;border-radius:6px;background:#fff;text-align:left;overflow:hidden}
#cdb .cdb-wm-st:hover,#cdb .cdb-wm-st:focus-visible{border-color:var(--cdb-a);outline:0}
#cdb .cdb-wm-st .cdb-wm-pv{height:70px;display:flex;align-items:center;justify-content:center;padding:8px;background:repeating-conic-gradient(#d9dbe0 0 25%,#f2f3f5 0 50%) 0 0/14px 14px}
#cdb .cdb-wm-st .cdb-wm-pv.dark{background:#6b625a}
#cdb .cdb-wm-st img{max-width:100%;max-height:100%;object-fit:contain;display:block}
#cdb .cdb-wm-st b{display:block;padding:6px 8px;font-size:12px;font-weight:600;color:#222;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#cdb .cdb-wm-st .cdb-x{position:absolute;right:3px;top:3px;width:20px;height:20px;border:0;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;font-size:12px;line-height:20px;padding:0;display:none}
#cdb .cdb-wm-st:hover .cdb-x{display:block}
#cdb .cdb-wm-ctl{padding:14px;border-top:1px solid #e3e5e8;background:#fafbfc}
#cdb .cdb-wm-ctl label{display:flex;align-items:center;gap:10px;margin:0 0 10px;font-size:13px;color:#444}
#cdb .cdb-wm-ctl label span{flex:0 0 52px}
#cdb .cdb-wm-ctl input[type=range]{flex:1;accent-color:var(--cdb-a)}
#cdb .cdb-wm-ctl output{flex:0 0 40px;text-align:right;font-variant-numeric:tabular-nums;color:#666}
#cdb .cdb-wm-places{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:10px}
#cdb .cdb-wm-places button{height:28px;padding:0 9px;border:1px solid #d5d9df;border-radius:14px;background:#fff;font-size:12px;color:#444}
#cdb .cdb-wm-places button:hover{border-color:var(--cdb-a);color:var(--cdb-a)}
#cdb .cdb-wm-stage{flex:1;min-width:0;display:flex;align-items:center;justify-content:center;padding:24px;background:#eceef1;overflow:hidden}
#cdb .cdb-wm-photo{position:relative;max-width:100%;line-height:0;user-select:none;touch-action:none}
#cdb .cdb-wm-photo>img{display:block;max-width:100%;max-height:calc(100vh - 240px);width:auto;height:auto;box-shadow:0 1px 6px rgba(0,0,0,.15)}
#cdb .cdb-wm-mk{position:absolute;transform:translate(-50%,-50%);cursor:move;outline:1px dashed transparent;outline-offset:2px}
#cdb .cdb-wm-mk:hover{outline-color:rgba(31,111,235,.7)}
#cdb .cdb-wm-mk.sel{outline:2px solid var(--cdb-a)}
#cdb .cdb-wm-mk img{display:block;width:100%;height:auto;pointer-events:none}
#cdb .cdb-wm-rs{position:absolute;right:-8px;bottom:-8px;width:16px;height:16px;border:2px solid #fff;border-radius:50%;background:var(--cdb-a);cursor:nwse-resize;display:none}
#cdb .cdb-wm-mk.sel .cdb-wm-rs{display:block}
#cdb .cdb-wm-foot{flex:0 0 60px;display:flex;align-items:center;gap:8px;padding:0 18px;border-top:1px solid #e3e5e8}
#cdb .cdb-wm-foot .cdb-help{margin:0;flex:1}
`;

const pct = (n: number) => `${Math.round(n * 100)}%`;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function WatermarkEditor({
  src,
  others,
  onDone,
  onClose,
}: {
  /** 워터마크를 넣을 사진 */
  src: string;
  /** [모든 사진에 넣기] 로 같이 넣을 수 있는 상세의 다른 사진들 */
  others: string[];
  /** 바뀐 사진들 (원래 주소 → 새 주소) */
  onDone: (changed: Map<string, string>, note: string, all: boolean) => void;
  onClose: () => void;
}) {
  /** [모든 사진에 넣기] 에서 이 사진 말고 더 넣을 사진 */
  const rest = others.filter((s) => s !== src);
  const [builtin, setBuiltin] = useState<BuiltinSticker[]>([]);
  const [builtinState, setBuiltinState] = useState<"wait" | "ok">("wait");
  const [saved, setSaved] = useState<SavedSticker[]>([]);
  const [savedState, setSavedState] = useState<"wait" | "ok" | "fail">("wait");
  const [marks, setMarks] = useState<Mark[]>([]);
  const [sel, setSel] = useState(-1);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [ratio, setRatio] = useState(1);
  /** 화면에 보여 줄 스티커 그림 (기본 + 읽어 둔 내 스티커). 합칠 때도 이 그림을 쓴다 */
  const images = useRef(new Map<string, StickerImage>());
  const [, setLoaded] = useState(0);
  const photo = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const drag = useRef<{ i: number; mode: "move" | "size"; px: number; py: number; start: Mark } | null>(null);

  useEffect(() => {
    let alive = true;
    api<{ stickers: SavedSticker[]; brand: WatermarkBrand }>("/api/admin/detail-stickers")
      .then(async (r) => {
        if (!alive) return;
        setSaved(r.stickers);
        setSavedState("ok");
        // 기본 스티커는 설정의 상점 이름·로고·대표색으로 그린다
        const list = await renderBuiltinStickers(r.brand).catch(() => []);
        if (!alive) return;
        for (const s of list) images.current.set(s.image.key, s.image);
        setBuiltin(list);
        setBuiltinState("ok");
      })
      .catch(() => {
        if (!alive) return;
        setSavedState("fail");
        setBuiltinState("ok");
      });
    return () => {
      alive = false;
    };
  }, []);

  // 창이 열려 있는 동안 Esc 는 이 창만 닫고, Delete 는 고른 스티커만 지운다 (빌더의 단축키는 빌더가 꺼 둔다)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && ["TEXTAREA", "INPUT", "SELECT"].includes(t.tagName) && (t as HTMLInputElement).type !== "range") return;
      if (e.key === "Escape" && !busy) onClose();
      else if ((e.key === "Delete" || e.key === "Backspace") && sel >= 0) {
        e.preventDefault();
        removeMark(sel);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  /** 내 스티커 그림을 읽어 둔다 (처음 쓸 때 한 번) */
  async function stickerImage(s: SavedSticker): Promise<StickerImage> {
    const key = `up-${s.id}`;
    const have = images.current.get(key);
    if (have) return have;
    const img = await loadUploadedSticker(s);
    images.current.set(key, img);
    setLoaded((n) => n + 1);
    return img;
  }

  const addMark = (img: StickerImage, base: { x: number; y: number; w: number; o: number }) => {
    const m: Mark = { key: img.key, ...(lastPlacement(img.key) ?? base) };
    setMarks((ms) => [...ms, m]);
    setSel(marks.length);
    setErr("");
  };
  const addBuiltin = (s: BuiltinSticker) => addMark(s.image, s.place);
  async function addSaved(s: SavedSticker) {
    try {
      addMark(await stickerImage(s), UPLOADED_PLACE);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "스티커를 읽지 못했습니다.");
    }
  }
  const setMark = (i: number, p: Partial<Mark>, remember = true) => {
    setMarks((ms) =>
      ms.map((m, j) => {
        if (j !== i) return m;
        const next = { ...m, ...p };
        if (remember) rememberPlacement(next);
        return next;
      }),
    );
  };
  function removeMark(i: number) {
    setMarks((ms) => ms.filter((_, j) => j !== i));
    setSel(-1);
  }
  const moveToPlace = (i: number, p: PlaceKey) => {
    const m = marks[i];
    const img = images.current.get(m.key);
    if (!img) return;
    setMark(i, placeAt(p, m.w, ratio, img.width / img.height));
  };

  /* ---------- 끌어서 옮기기 · 크기 바꾸기 ---------- */
  const startDrag = (e: ReactPointerEvent, i: number, mode: "move" | "size") => {
    e.preventDefault();
    e.stopPropagation();
    setSel(i);
    drag.current = { i, mode, px: e.clientX, py: e.clientY, start: marks[i] };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onDrag = (e: ReactPointerEvent) => {
    const d = drag.current;
    const box = photo.current?.getBoundingClientRect();
    if (!d || !box) return;
    const dx = (e.clientX - d.px) / box.width;
    const dy = (e.clientY - d.py) / box.height;
    if (d.mode === "move") setMark(d.i, { x: clamp(d.start.x + dx, 0, 1), y: clamp(d.start.y + dy, 0, 1) }, false);
    // 가운데를 기준으로 커지므로 끈 거리의 두 배만큼 넓어진다
    else setMark(d.i, { w: clamp(d.start.w + dx * 2, 0.03, 1) }, false);
  };
  const endDrag = () => {
    const d = drag.current;
    drag.current = null;
    if (d) setMark(d.i, {}, true);
  };

  /* ---------- 내 스티커 올리기 · 지우기 ---------- */
  async function uploadSticker(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|webp)$/.test(file.type)) return setErr("투명 배경이 있는 PNG(또는 WebP) 파일을 올려 주세요.");
    setBusy("스티커를 올리는 중…");
    setErr("");
    try {
      const url = await uploadImage(file, "/api/admin/uploads");
      const name = file.name.replace(/\.[^.]+$/, "").trim().slice(0, 40) || "스티커";
      const r = await api<{ sticker: SavedSticker }>("/api/admin/detail-stickers", { body: { name, src: url } });
      setSaved((cur) => [r.sticker, ...cur]);
      await addSaved(r.sticker);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "스티커를 올리지 못했습니다.");
    } finally {
      setBusy("");
    }
  }
  async function deleteSticker(s: SavedSticker) {
    if (!window.confirm(`'${s.name}' 스티커를 지울까요? 이미 워터마크를 넣은 사진은 그대로 남습니다.`)) return;
    try {
      await api(`/api/admin/detail-stickers/${s.id}`, { method: "DELETE" });
      setSaved((cur) => cur.filter((x) => x.id !== s.id));
      const key = `up-${s.id}`;
      setMarks((ms) => ms.filter((m) => m.key !== key));
      setSel(-1);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "스티커를 지우지 못했습니다.");
    }
  }

  /* ---------- 사진에 넣기 ---------- */
  async function stamp(url: string): Promise<string> {
    const bmp = await loadBitmap(url);
    try {
      return await uploadImage(await composeWatermark(bmp, marks, images.current), "/api/admin/uploads");
    } finally {
      bmp.close();
    }
  }
  async function applyOne() {
    if (!marks.length) return setErr("왼쪽에서 스티커를 눌러 사진 위에 놓아 주세요.");
    setBusy("워터마크를 넣는 중…");
    setErr("");
    try {
      const out = await stamp(src);
      onDone(new Map([[src, out]]), "워터마크를 넣었습니다. [되돌리기]를 누르면 원래 사진으로 돌아갑니다.", false);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "워터마크를 넣지 못했습니다.");
      setBusy("");
    }
  }
  async function applyAll() {
    if (!marks.length) return setErr("왼쪽에서 스티커를 눌러 사진 위에 놓아 주세요.");
    const list = [src, ...rest];
    if (!window.confirm(`상세페이지의 사진 ${list.length}장에 지금과 같은 자리·크기로 워터마크를 넣을까요?\n사진 비율이 다르면 자리가 조금씩 달라질 수 있습니다. 넣은 뒤에도 [되돌리기] 한 번으로 모두 원래 사진으로 돌아갑니다.`)) return;
    setErr("");
    const changed = new Map<string, string>();
    let failed = 0;
    for (const [k, url] of list.entries()) {
      setBusy(`워터마크를 넣는 중… ${k + 1} / ${list.length}`);
      try {
        changed.set(url, await stamp(url));
      } catch {
        failed++;
      }
    }
    if (!changed.size) {
      setBusy("");
      return setErr("워터마크를 넣지 못했습니다. 잠시 후 다시 시도해 주세요.");
    }
    onDone(changed, `사진 ${changed.size}장에 워터마크를 넣었습니다.${failed ? ` ${failed}장은 넣지 못했습니다 (다른 사이트 사진 등).` : ""} [되돌리기]로 모두 원래 사진으로 돌아갈 수 있습니다.`, true);
  }

  const cur = sel >= 0 ? marks[sel] : null;
  const loadedSaved = (s: SavedSticker) => images.current.get(`up-${s.id}`);

  return (
    <div className="cdb-wm" role="dialog" aria-modal="true" aria-label="워터마크 넣기">
      <style>{CSS}</style>
      <div className="cdb-wm-box">
        <div className="cdb-wm-head">
          <h3>워터마크 넣기</h3>
          <span className="cdb-sp" />
          <button type="button" className="cdb-btn sub" disabled={!!busy} onClick={onClose}>
            닫기
          </button>
        </div>
        <div className="cdb-wm-body">
          <div className="cdb-wm-side">
            <div className="cdb-wm-list">
              <div className="cdb-sep">기본 스티커</div>
              <div className="cdb-wm-grid">
                {builtin.map((s) => (
                  <button key={s.image.key} type="button" className="cdb-wm-st" title={`${s.image.name} 놓기`} disabled={!!busy} onClick={() => addBuiltin(s)}>
                    <span className={`cdb-wm-pv${s.image.key.endsWith("white") ? " dark" : ""}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- 캔버스로 그린 스티커 */}
                      <img src={s.image.url} alt="" />
                    </span>
                    <b>{s.image.name}</b>
                  </button>
                ))}
              </div>
              {builtinState === "wait" && (
                <div className="cdb-tpl-note" role="status">
                  기본 스티커를 만드는 중…
                </div>
              )}
              {builtinState === "ok" && !builtin.length && (
                <div className="cdb-tpl-note">기본 스티커를 만들지 못했습니다. 설정에서 쇼핑몰 이름·로고를 확인하거나, 아래에서 PNG 스티커를 올려 쓰세요.</div>
              )}
              <div className="cdb-sep">내 스티커</div>
              <div className="cdb-row" style={{ margin: "6px 0 10px" }}>
                <button type="button" className="cdb-btn" disabled={!!busy} onClick={() => fileInput.current?.click()}>
                  PNG 스티커 올리기
                </button>
              </div>
              <input
                ref={fileInput}
                type="file"
                accept="image/png,image/webp"
                hidden
                onChange={(e) => {
                  void uploadSticker(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              {savedState === "fail" && <div className="cdb-tpl-note">스티커를 불러오지 못했습니다. 창을 닫았다가 다시 열어 주세요.</div>}
              {savedState === "ok" && !saved.length && <div className="cdb-tpl-note">투명 배경 PNG(로고 등)를 올려 두면 다른 상품에서도 계속 쓸 수 있습니다.</div>}
              <div className="cdb-wm-grid">
                {saved.map((s) => (
                  <div
                    key={s.id}
                    className="cdb-wm-st"
                    role="button"
                    tabIndex={0}
                    title={`${s.name} 놓기`}
                    onClick={() => !busy && void addSaved(s)}
                    onKeyDown={(e) => e.key === "Enter" && !busy && void addSaved(s)}
                  >
                    <span className="cdb-wm-pv">
                      {/* eslint-disable-next-line @next/next/no-img-element -- 관리자 미리보기 */}
                      <img src={loadedSaved(s)?.url ?? thumbSrc(s.src)} alt="" />
                    </span>
                    <b>{s.name}</b>
                    <button
                      type="button"
                      className="cdb-x"
                      title="이 스티커 지우기" aria-label="이 스티커 지우기"
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteSticker(s);
                      }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>
            {cur && (
              <div className="cdb-wm-ctl">
                <label>
                  <span>크기</span>
                  <input type="range" min={3} max={100} value={Math.round(cur.w * 100)} onChange={(e) => setMark(sel, { w: Number(e.target.value) / 100 })} />
                  <output>{pct(cur.w)}</output>
                </label>
                <label>
                  <span>투명도</span>
                  <input type="range" min={10} max={100} value={Math.round(cur.o * 100)} onChange={(e) => setMark(sel, { o: Number(e.target.value) / 100 })} />
                  <output>{pct(cur.o)}</output>
                </label>
                <div className="cdb-wm-places">
                  {(Object.keys(PLACES) as PlaceKey[]).map((p) => (
                    <button key={p} type="button" onClick={() => moveToPlace(sel, p)}>
                      {PLACES[p]}
                    </button>
                  ))}
                </div>
                <button type="button" className="cdb-btn sub" style={{ height: 32, fontSize: 13 }} onClick={() => removeMark(sel)}>
                  이 스티커 빼기
                </button>
              </div>
            )}
          </div>

          <div className="cdb-wm-stage" onPointerDown={() => setSel(-1)}>
            <div className="cdb-wm-photo" ref={photo}>
              {/* eslint-disable-next-line @next/next/no-img-element -- 관리자 미리보기 */}
              <img
                src={src}
                alt=""
                draggable={false}
                onLoad={(e) => {
                  const im = e.currentTarget;
                  if (im.naturalWidth && im.naturalHeight) setRatio(im.naturalWidth / im.naturalHeight);
                }}
              />
              {marks.map((m, i) => {
                const img = images.current.get(m.key);
                if (!img) return null;
                return (
                  <div
                    key={i}
                    className={`cdb-wm-mk${i === sel ? " sel" : ""}`}
                    style={{ left: pct(m.x), top: pct(m.y), width: `${m.w * 100}%` }}
                    onPointerDown={(e) => startDrag(e, i, "move")}
                    onPointerMove={onDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- 스티커 미리보기 */}
                    <img src={img.url} alt="" style={{ opacity: m.o }} />
                    <span className="cdb-wm-rs" title="끌어서 크기 바꾸기" onPointerDown={(e) => startDrag(e, i, "size")} onPointerMove={onDrag} onPointerUp={endDrag} onPointerCancel={endDrag} />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        <div className="cdb-wm-foot">
          <p className="cdb-help" style={{ color: err ? "#d92d20" : undefined }}>
            {err || busy || "스티커를 누르면 사진 위에 놓입니다. 끌어서 옮기고, 오른쪽 아래 점을 끌어 크기를 바꾸세요. 한 번 맞춘 자리·크기는 다음 사진에서도 그대로 쓰입니다. 직접 찍었거나 쓸 권리가 있는 사진에만 넣으세요."}
          </p>
          {rest.length > 0 && (
            <button type="button" className="cdb-btn sub" disabled={!!busy || !marks.length} onClick={() => void applyAll()}>
              상세의 모든 사진에 넣기 ({rest.length + 1}장)
            </button>
          )}
          <button type="button" className="cdb-btn" disabled={!!busy || !marks.length} onClick={() => void applyOne()}>
            이 사진에 넣기
          </button>
        </div>
      </div>
    </div>
  );
}
