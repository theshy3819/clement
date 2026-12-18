"use client";

// 상세페이지 빌더: 상품 등록·수정 화면의 [상세페이지 빌더 열기] 로 여는 전체화면 편집기.
//   왼쪽  : 템플릿 (기본 5종 + 저장한 것. 누르면 상세에 들어온다) / 사진 (먼저 한꺼번에 올려 두고, 누르는 순서대로 상세에 들어간다)
//           / 텍스트 (스타일을 고르면 쓰는 칸이 생긴다) / 꾸미기 (사진 줄·정보표·포인트 카드·여백·구분선)
//   가운데: 캔버스 (실제 상세 폭. 블록 선택·순서 바꾸기·삭제)
//   오른쪽: 미니뷰 (상세페이지 전체를 작게. 누르면 그 블록으로, 끌면 순서 바꾸기)
// [적용하기] 는 블록 목록을 상품 폼에 돌려줄 뿐이고, DB 저장은 상품 폼의 저장 버튼이 한다.
// HTML 이 아니라 블록 목록(lib/detail-layout.ts)을 주고받는다. 사진은 /api/admin/uploads 로 올린다.
// 빌더로 만든 적이 없는 상품은 지금의 '상품 상세 이미지'를 사진 블록으로 바꿔 놓고 시작한다.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DetailBlockView } from "@/components/product/DetailLayout";
import { WatermarkEditor } from "./WatermarkEditor";
import { api, ApiError } from "@/lib/client/api";
import { uploadImage } from "@/lib/client/upload";
import { BUILTIN_DETAIL_TEMPLATES, SIZE_DETAIL_TEMPLATES, type DetailTemplate } from "@/lib/detail-templates";
import {
  ALIGNS,
  BG_MODES,
  BOX_PAD_IN,
  BOX_PAD_OUT,
  DETAIL_MAX_BLOCKS,
  DETAIL_TEXT_MAX,
  DETAIL_WIDTH,
  DETAIL_WRAP_CLASS,
  FONTS,
  IMGS_MAX,
  IMG_WIDTHS,
  LIST_CELL_MAX,
  LIST_LOOKS,
  LIST_MAX_ROWS,
  RATIOS,
  SIZES,
  TBL_CELL_MAX,
  TBL_MAX_COLS,
  TBL_MAX_ROWS,
  SPACES,
  STYLES,
  STYLE_KEYS,
  WEIGHTS,
  blockImages,
  countDetailImages,
  detailFontLinks,
  detailRoom,
  dropSlot,
  isBox,
  isEmptyBlock,
  isTemplateAsset,
  miniMove,
  moveBlock,
  styleNote,
  styledText,
  txtStyle,
  visibleBlocks,
  type AlignKey,
  type DetailBlock,
  type FontKey,
  type ListLook,
  type RatioKey,
  type StyleKey,
} from "@/lib/detail-layout";
import { imageVariant, isAnimatedImage, MAX_DETAIL_IMAGES, thumbSrc } from "@/lib/image";
import { STORAGE } from "@/lib/app-keys";

type Photo = { id: number; src: string; name: string; state: "ok" | "wait" | "fail" };
type Tab = "tpl" | "img" | "txt" | "etc";
/** 템플릿 탭 안의 분류: 상세페이지 통째 / 분류별 실측 사이즈 묶음 / 내가 저장한 것 */
type TplKind = "page" | "size" | "mine";
/** 저장해 둔 템플릿 (GET /api/admin/detail-templates) */
type SavedTemplate = { id: number; name: string; blocks: DetailBlock[]; createdAt: string };
/** 사진 바꾸기 대상: 사진 블록(item 없음) 또는 사진 줄의 한 칸 */
type Pick = { i: number; item?: number };
/** 미니뷰 끌기: 누른 포인터 · 끈 항목의 미니뷰 순번 · 순번 → 실제 블록 번호 대응표 · 포인터 자리 · 놓일 자리 */
type MiniDrag = { id: number; ord: number; real: number[]; x0: number; y0: number; y: number; dy: number; on: boolean; slot: number; raf: number };
/** 누른 채 이만큼(px) 움직이면 끌기 시작, 미니뷰 위아래 이 안으로 끌면 자동 스크롤 */
const DRAG_START = 5;
const DRAG_EDGE = 30;

const MINI_WIDTH = 200;
const LEFT_WIDTH = 340;
const RIGHT_WIDTH = 240;
/** 이 폭 이하면 미니뷰를 숨기고 왼쪽 칸을 좁힌다 (BUILDER_CSS 의 미디어 쿼리와 같은 값) */
const NARROW = 1100;
const LEFT_NARROW = 280;
const countImages = countDetailImages;
/** 템플릿 목록의 미리보기 폭 */
const TPL_WIDTH = 150;
let uid = 0;

/** 사진함은 상품마다 브라우저에 저장해 두어, 다시 열어도 올린 사진이 남는다 */
function loadTray(key: string): Photo[] {
  try {
    const arr: unknown = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(arr)) return [];
    return arr.flatMap((p) => (p && typeof p.src === "string" && p.src ? [{ id: ++uid, src: p.src as string, name: typeof p.name === "string" ? p.name : "", state: "ok" as const }] : []));
  } catch {
    return [];
  }
}

export function DetailBuilder({
  initial,
  productName,
  storeKey,
  existingImages,
  sizeGuides,
  onApply,
  onClose,
}: {
  /** 지금 상품에 들어 있는 빌더 블록 */
  initial: DetailBlock[];
  /** 사진 설명 기본값([상품명 상세 이미지 N])에 쓴다 */
  productName: string;
  /** 사진함 저장 키 (상품번호, 새 상품은 new) */
  storeKey: string;
  /** 빌더 밖에서 넣은 '상품 상세 이미지'. 빌더가 비어 있으면 이 사진들로 시작하고, [기존 상세 사진 가져오기] 로 사진함에 넣을 수도 있다 */
  existingImages: string[];
  /**
   * 쓸 수 있는 사이즈 안내 틀 id (쇼핑몰 설정의 상품 종류에 연결된 것, 이 상품 종류의 것이 먼저).
   * 비어 있으면 실측 사이즈 탭과 견본 템플릿 탭을 숨긴다 (사이즈 안내가 필요 없는 업종). 안 주면 모두 보인다
   */
  sizeGuides?: string[];
  onApply: (blocks: DetailBlock[]) => void;
  onClose: () => void;
}) {
  const trayKey = `${STORAGE.adminDetailTray}${storeKey}`;
  // 빌더로 만든 적이 없으면 지금 상세 사진을 사진 블록으로 바꿔 놓고 시작한다 (닫을 때 '바뀌었는지'도 이 시작값과 견준다)
  const [start] = useState<DetailBlock[]>(() =>
    initial.length ? initial : [...new Set(existingImages)].slice(0, MAX_DETAIL_IMAGES).map((src): DetailBlock => ({ t: "img", src, alt: "" })),
  );
  const autoStarted = !initial.length && start.length > 0;
  const [blocks, setBlocks] = useState<DetailBlock[]>(start);
  const [sel, setSel] = useState(initial.length ? initial.length - 1 : -1);
  const [hist, setHist] = useState<DetailBlock[][]>([]);
  const [fut, setFut] = useState<DetailBlock[][]>([]);
  const [photos, setPhotos] = useState<Photo[]>(() => loadTray(trayKey));
  const [uploading, setUploading] = useState(false);
  // 비어 있으면 템플릿부터 고를 수 있게 템플릿 탭을 먼저 보여 준다
  const [tab, setTab] = useState<Tab>(start.length ? "img" : "tpl");
  const [dragOver, setDragOver] = useState(-1);
  const [pick, setPick] = useState<Pick | null>(null);
  const [saved, setSaved] = useState<SavedTemplate[]>([]);
  const [savedState, setSavedState] = useState<"wait" | "ok" | "fail">("wait");
  const [tplBusy, setTplBusy] = useState(false);
  // 사이즈 안내 틀을 하나도 연결하지 않은 상점: 견본 템플릿(의류·잡화 견본)과 실측 사이즈 탭을 숨기고 내 템플릿만 보여 준다
  const plainShop = sizeGuides !== undefined && sizeGuides.length === 0;
  // 이 상품 종류에 연결된 틀을 앞에 (나머지는 그 뒤에 그대로)
  const sizeTemplates = sizeGuides?.length
    ? [...sizeGuides.flatMap((id) => SIZE_DETAIL_TEMPLATES.filter((t) => t.id === id)), ...SIZE_DETAIL_TEMPLATES.filter((t) => !sizeGuides.includes(t.id))]
    : SIZE_DETAIL_TEMPLATES;
  const [tplKind, setTplKind] = useState<TplKind>(plainShop ? "mine" : "page");
  /** 워터마크 창을 연 사진 (사진 블록 또는 사진 줄의 한 칸) */
  const [wm, setWm] = useState<Pick | null>(null);
  /** 이 창에서 워터마크를 넣어 만든 사진 ([모든 사진에 넣기] 에서 다시 넣지 않게) */
  const [stamped, setStamped] = useState<ReadonlySet<string>>(() => new Set());
  // 화면이 좁으면 캔버스가 다 보이게 비율을 맞춘다 (30~80%). 좁은 화면에서는 미니뷰가 숨고 왼쪽 칸이 좁아진다
  const [zoom, setZoom] = useState(() => {
    const side = window.innerWidth <= NARROW ? LEFT_NARROW : LEFT_WIDTH + RIGHT_WIDTH;
    const fit = Math.floor(((window.innerWidth - side - 80) / DETAIL_WIDTH) * 10) / 10;
    return Math.max(0.3, Math.min(0.8, fit || 0.7));
  });
  const [toastMsg, setToastMsg] = useState<string | null>(() =>
    autoStarted ? `지금 상세 사진 ${start.length}장으로 시작합니다. 순서를 바꾸거나 글·여백을 더한 뒤 [적용하기]를 누르세요.` : null,
  );

  const paperRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const queue = useRef<{ id: number; file: File }[]>([]);
  const busy = useRef(false);
  const dragFrom = useRef(-1);
  const pendingScroll = useRef(-1);
  const pendingFocus = useRef(-1);
  const colorEdit = useRef("");
  /** 미니뷰에서 누르거나 끄는 중인 항목 (끌기는 조금 움직인 뒤에 on) */
  const md = useRef<MiniDrag | null>(null);
  /** 미니뷰에서 끄는 중이면 그 항목과 떠다니는 미리보기의 처음 자리 (그리기용) */
  const [mdrag, setMdrag] = useState<{ i: number; left: number; top: number; width: number; ox: number } | null>(null);
  const miniWrap = useRef<HTMLDivElement>(null);
  const miniBox = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const dropLine = useRef<HTMLDivElement>(null);

  function toast(msg: string) {
    setToastMsg(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 2200);
  }

  // 열 때 띄운 안내는 조금 더 오래 보여 준다
  useEffect(() => {
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 4500);
    return () => window.clearTimeout(toastTimer.current);
  }, []);

  // 저장해 둔 템플릿 목록. 못 받아도 기본 템플릿은 쓸 수 있다
  useEffect(() => {
    let alive = true;
    api<{ templates: SavedTemplate[] }>("/api/admin/detail-templates")
      .then((r) => {
        if (!alive) return;
        setSaved(r.templates);
        setSavedState("ok");
      })
      .catch(() => alive && setSavedState("fail"));
    return () => {
      alive = false;
    };
  }, []);

  // 편집기가 떠 있는 동안 뒤 화면은 스크롤하지 않는다
  useEffect(() => {
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(trayKey, JSON.stringify(photos.filter((p) => p.state === "ok").map((p) => ({ src: p.src, name: p.name }))));
    } catch {
      // 저장 공간이 없으면 이번 화면에서만 쓴다
    }
  }, [photos, trayKey]);

  // 블록을 넣거나 옮긴 뒤: 그 블록이 보이게 스크롤하고, 새 글 칸이면 바로 쓸 수 있게 한다
  useEffect(() => {
    if (pendingScroll.current >= 0) {
      scrollToBlock(pendingScroll.current);
      pendingScroll.current = -1;
    }
    if (pendingFocus.current >= 0) {
      paperRef.current?.querySelector<HTMLTextAreaElement>(`.cdb-blk[data-i="${pendingFocus.current}"] textarea`)?.focus();
      pendingFocus.current = -1;
    }
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT") return;
      // 워터마크 창이 떠 있으면 그 창이, 미니뷰에서 끄는 중이면 끌기가 단축키를 받는다
      if (wm || md.current) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.code === "KeyD" || e.key.toLowerCase() === "d")) {
        // Ctrl+D: 고른 블록 복제 (브라우저의 북마크 추가를 막는다)
        e.preventDefault();
        if (sel >= 0 && sel < blocks.length) duplicate(sel);
      } else if (e.key === "Delete" && sel >= 0) {
        e.preventDefault();
        removeAt(sel);
      } else if (e.key === "Escape") {
        if (pick) setPick(null);
        else requestClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  /* ---------- 되돌리기 ---------- */

  /** 바꾸기 직전 상태를 남긴다 (최대 80번) */
  function save() {
    setHist((h) => [...h.slice(-79), blocks]);
    setFut([]);
    // 블록이 바뀌면 '사진 바꾸기' 대상의 번호가 어긋날 수 있으므로 푼다
    setPick(null);
  }
  function undo() {
    if (!hist.length) return;
    const prev = hist[hist.length - 1];
    setHist(hist.slice(0, -1));
    setFut([...fut, blocks]);
    setBlocks(prev);
    setSel((s) => Math.min(s, prev.length - 1));
    setPick(null);
  }
  function redo() {
    if (!fut.length) return;
    const next = fut[fut.length - 1];
    setFut(fut.slice(0, -1));
    setHist([...hist, blocks]);
    setBlocks(next);
    setSel((s) => Math.min(s, next.length - 1));
    setPick(null);
  }

  /* ---------- 블록 다루기 ---------- */

  const insertAt = () => (sel >= 0 && sel < blocks.length ? sel + 1 : blocks.length);

  /** 블록·사진 수 한도 (서버 검증과 같은 값). replace 는 지금 내용을 갈아 끼우는 경우(템플릿 불러오기) */
  function roomFor(add: DetailBlock[], replace = false) {
    const cur = replace ? [] : blocks;
    const room = detailRoom(cur, add, MAX_DETAIL_IMAGES);
    if (room === "blocks") toast(`블록은 ${DETAIL_MAX_BLOCKS}개까지 넣을 수 있습니다.`);
    if (room === "images") toast(`사진은 ${MAX_DETAIL_IMAGES}장까지 넣을 수 있습니다. 지금 ${countImages(cur)}장입니다.`);
    return room === "ok";
  }
  /** 빈 사진 칸을 채우면 사진이 한 장 는다. 이미 사진이 있는 자리를 바꾸는 것은 늘지 않는다 */
  function roomForPick(target: Pick) {
    if (srcAt(target) || countImages(blocks) < MAX_DETAIL_IMAGES) return true;
    toast(`사진은 ${MAX_DETAIL_IMAGES}장까지 넣을 수 있습니다.`);
    return false;
  }

  /** 선택한 블록 바로 아래(없으면 맨 끝)에 넣는다 */
  function insert(add: DetailBlock[], focus = false, inheritBg = true) {
    if (!roomFor(add)) return;
    save();
    const at = insertAt();
    // 색 바탕 위에서 넣으면 같은 바탕색을 이어받는다 (색 구역 안에 글·사진을 더하기 쉽게).
    // 글자 박스의 색은 바탕이 아니라 글자 상자 색이므로 이어받지 않는다
    const bg = inheritBg && sel >= 0 && sel < blocks.length && !isBox(blocks[sel]) ? blocks[sel].bg : undefined;
    const next = [...blocks];
    next.splice(at, 0, ...(bg ? add.map((b) => (b.bg ? b : { ...b, bg })) : add));
    setBlocks(next);
    const last = at + add.length - 1;
    setSel(last);
    pendingScroll.current = last;
    if (focus) pendingFocus.current = last;
  }
  function removeAt(i: number) {
    save();
    const next = blocks.filter((_, j) => j !== i);
    setBlocks(next);
    setSel((s) => Math.min(s, next.length - 1));
  }
  /** 옮겼으면 true */
  function moveTo(from: number, to: number) {
    if (to < 0 || to >= blocks.length || to === from) return false;
    save();
    setBlocks(moveBlock(blocks, from, to));
    setSel(to);
    pendingScroll.current = to;
    return true;
  }
  /** 블록을 통째로(글꼴·색·배경·사진·표 내용까지) 복사해 바로 아래에 넣고 고른다 */
  function duplicate(i: number) {
    const b = blocks[i];
    if (!b) return;
    const copy = structuredClone(b);
    if (!roomFor([copy])) return;
    save();
    const next = [...blocks];
    next.splice(i + 1, 0, copy);
    setBlocks(next);
    setSel(i + 1);
    pendingScroll.current = i + 1;
    toast("바로 아래에 복제했습니다.");
  }

  /* ---------- 미니뷰에서 끌어서 순서 바꾸기 (포인터 이벤트: 마우스·터치 모두) ---------- */

  const miniItems = () => Array.from(miniBox.current?.querySelectorAll<HTMLElement>("[data-ord]") ?? []);
  /** 포인터 자리에 맞춰 떠다니는 미리보기와 놓일 자리 줄을 옮긴다 */
  function miniTrack() {
    const d = md.current;
    if (!d?.on) return;
    const rects = miniItems().map((el) => el.getBoundingClientRect());
    d.slot = dropSlot(
      rects.map((r) => r.top + r.height / 2),
      d.y,
    );
    if (ghost.current) ghost.current.style.top = `${d.y - d.dy}px`;
    const line = dropLine.current;
    const wrap = miniWrap.current?.getBoundingClientRect();
    const box = miniBox.current?.getBoundingClientRect();
    if (!line || !wrap || !box || !rects.length) return;
    const y = d.slot < rects.length ? rects[d.slot].top : rects[rects.length - 1].bottom;
    // 제자리(바로 위·아래 틈)거나 미니뷰 밖이면 줄을 숨긴다
    const still = miniMove(d.real, d.ord, d.slot, blocks.length) === null;
    line.style.display = still || y < wrap.top - 2 || y > wrap.bottom + 2 ? "none" : "block";
    line.style.top = `${y}px`;
    line.style.left = `${box.left}px`;
    line.style.width = `${box.width}px`;
  }
  /** 끄는 동안 매 화면: 위아래 가장자리 근처면 미니뷰를 스크롤하고 자리를 다시 잰다 */
  function miniLoop() {
    const d = md.current;
    const w = miniWrap.current;
    if (!d?.on || !w) return;
    const r = w.getBoundingClientRect();
    if (d.y < r.top + DRAG_EDGE) w.scrollTop -= Math.ceil((r.top + DRAG_EDGE - d.y) / 3) + 2;
    else if (d.y > r.bottom - DRAG_EDGE) w.scrollTop += Math.ceil((d.y - (r.bottom - DRAG_EDGE)) / 3) + 2;
    miniTrack();
    d.raf = requestAnimationFrame(miniLoop);
  }
  /** 끌기를 끝낸다 (놓기·취소 공통) */
  function miniEnd() {
    const d = md.current;
    if (d?.raf) cancelAnimationFrame(d.raf);
    md.current = null;
    setMdrag(null);
  }
  function miniDown(e: React.PointerEvent<HTMLDivElement>, ord: number, real: number[]) {
    if (md.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    md.current = { id: e.pointerId, ord, real, x0: e.clientX, y0: e.clientY, y: e.clientY, dy: 0, on: false, slot: ord, raf: 0 };
  }
  function miniPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const d = md.current;
    if (!d || d.id !== e.pointerId) return;
    d.y = e.clientY;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < DRAG_START) return;
      const r = e.currentTarget.getBoundingClientRect();
      d.on = true;
      d.dy = d.y0 - r.top + 2; // 미리보기 테두리(2px)만큼 위로
      setMdrag({ i: d.real[d.ord], left: r.left - 2, top: r.top - 2, width: r.width + 4, ox: e.clientX - r.left });
      d.raf = requestAnimationFrame(miniLoop);
    }
    miniTrack();
  }
  function miniUp(e: React.PointerEvent<HTMLDivElement>) {
    const d = md.current;
    if (!d || d.id !== e.pointerId) return;
    const i = d.real[d.ord];
    if (!d.on) {
      // 덜 움직이고 뗐으면 그 블록을 고르고 캔버스에서 보여 준다
      miniEnd();
      setSel(i);
      scrollToBlock(i);
      return;
    }
    miniTrack();
    const mv = miniMove(d.real, d.ord, d.slot, blocks.length);
    miniEnd();
    if (mv && moveTo(mv.from, mv.to)) toast(`${mv.to + 1}번 자리로 옮겼습니다.`);
  }
  // 끄는 중 Esc: 빌더 전체 Esc(닫기)보다 먼저 받아서 끌기만 취소한다
  useEffect(() => {
    if (!mdrag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const d = md.current;
      if (d?.raf) cancelAnimationFrame(d.raf);
      md.current = null;
      setMdrag(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [mdrag]);
  // 끄는 중에 빌더가 닫히면 자동 스크롤을 멈춘다
  useEffect(
    () => () => {
      if (md.current?.raf) cancelAnimationFrame(md.current.raf);
    },
    [],
  );
  /** 블록 값 바꾸기. record=false 면 되돌리기 기록을 남기지 않는다 (글 쓰는 중) */
  function patch(i: number, change: Record<string, unknown>, record = true) {
    if (record) save();
    setBlocks(blocks.map((b, j) => (j === i ? ({ ...b, ...change } as DetailBlock) : b)));
    setSel(i);
  }
  /** 색상표를 끄는 동안 계속 바뀌므로 되돌리기 기록은 처음 한 번만 남긴다 */
  function patchColor(i: number, key: "c" | "bg", value: string) {
    if (!/^#[0-9a-f]{6}$/i.test(value)) return;
    const id = `${i}:${key}`;
    patch(i, { [key]: value.slice(1).toLowerCase() }, colorEdit.current !== id);
    colorEdit.current = id;
  }

  /* ---------- 사진 바꾸기 · 사진 줄 · 목록 ---------- */

  /** 사진 바꾸기 시작: 사진함에서 고르거나 새 사진을 올리면 그 자리에 들어간다 */
  function startPick(target: Pick) {
    setSel(target.i);
    setPick(target);
    setTab("img");
  }
  function applyPick(src: string) {
    const target = pick;
    if (!target || !roomForPick(target)) return;
    const b = blocks[target.i];
    if (b?.t === "img") patch(target.i, { src });
    else if (b?.t === "imgs" && target.item != null) patch(target.i, { items: b.items.map((x, k) => (k === target.item ? { ...x, src } : x)) });
    setPick(null);
  }
  /** 새 사진 한 장을 올려 바로 그 자리에 넣는다 (사진함에도 남긴다) */
  async function uploadForPick(file: File | undefined) {
    const target = pick;
    if (!file || !target || !roomForPick(target)) return;
    setUploading(true);
    try {
      const url = await uploadImage(file, "/api/admin/uploads");
      setPhotos((cur) => [...cur, { id: ++uid, src: url, name: file.name, state: "ok" }]);
      const b = blocks[target.i];
      if (b?.t === "img") patch(target.i, { src: url });
      else if (b?.t === "imgs" && target.item != null) patch(target.i, { items: b.items.map((x, k) => (k === target.item ? { ...x, src: url } : x)) });
      setPick(null);
    } catch (e) {
      toast(`${file.name}: ${e instanceof Error ? e.message : "올리지 못했습니다."}`);
    } finally {
      setUploading(busy.current);
    }
  }
  /* ---------- 워터마크 ---------- */

  function srcAt(t: Pick) {
    const b = blocks[t.i];
    return b?.t === "img" ? b.src : b?.t === "imgs" && t.item != null ? (b.items[t.item]?.src ?? "") : "";
  }
  function openWatermark(t: Pick) {
    const src = srcAt(t);
    if (!src) return;
    if (isAnimatedImage(src)) return toast("움직이는 사진(GIF)에는 워터마크를 넣을 수 없습니다 (움직임이 사라집니다).");
    setSel(t.i);
    setPick(null);
    setWm(t);
  }
  /** 워터마크를 넣은 새 사진으로 바꾼다. all 이면 상세 전체에서, 아니면 창을 연 그 자리만. 되돌리기 한 번으로 모두 돌아간다 */
  function applyWatermark(changed: Map<string, string>, note: string, all: boolean) {
    const target = wm;
    setWm(null);
    if (!target) return;
    const swap = (src: string) => changed.get(src) ?? src;
    save();
    setBlocks(
      blocks.map((b, i): DetailBlock => {
        if (!all && i !== target.i) return b;
        if (b.t === "img") return { ...b, src: swap(b.src) };
        if (b.t === "imgs") return { ...b, items: b.items.map((x, k) => (all || k === target.item ? { ...x, src: x.src && swap(x.src) } : x)) };
        return b;
      }),
    );
    setSel(target.i);
    setStamped((cur) => new Set([...cur, ...changed.values()]));
    setPhotos((cur) => [...cur, ...[...changed.values()].map((src) => ({ id: ++uid, src, name: "워터마크", state: "ok" as const }))]);
    toast(note);
  }

  function addCell(i: number) {
    const b = blocks[i];
    if (b.t !== "imgs" || b.items.length >= IMGS_MAX) return;
    patch(i, { items: [...b.items, { src: "", alt: "" }] });
  }
  function removeCell(i: number, k: number) {
    const b = blocks[i];
    if (b.t !== "imgs") return;
    if (b.items.length <= 1) removeAt(i);
    else patch(i, { items: b.items.filter((_, j) => j !== k) });
  }
  function setRow(i: number, k: number, col: 0 | 1, value: string) {
    const b = blocks[i];
    if (b.t !== "list") return;
    patch(i, { rows: b.rows.map((r, j) => (j === k ? (col === 0 ? [value, r[1]] : [r[0], value]) : r)) }, false);
  }
  function addRow(i: number) {
    const b = blocks[i];
    if (b.t !== "list" || b.rows.length >= LIST_MAX_ROWS) return;
    patch(i, { rows: [...b.rows, ["", ""]] });
  }
  function removeRow(i: number, k: number) {
    const b = blocks[i];
    if (b.t !== "list") return;
    if (b.rows.length <= 1) removeAt(i);
    else patch(i, { rows: b.rows.filter((_, j) => j !== k) });
  }

  /* ---------- 사이즈표 ---------- */

  /** 표 전체를 [맨 윗줄, …줄] 격자로 다룬다. 줄마다 칸 수를 맨 윗줄에 맞춘다 */
  const gridOf = (i: number): string[][] | null => {
    const b = blocks[i];
    return b?.t === "tbl" ? [b.head, ...b.rows].map((r) => b.head.map((_, c) => r[c] ?? "")) : null;
  };
  const setGrid = (i: number, g: string[][], record: boolean) => patch(i, { head: g[0], rows: g.slice(1) }, record);
  /** r 은 격자의 줄 번호 (0 = 맨 윗줄) */
  function setCell(i: number, r: number, c: number, value: string) {
    const g = gridOf(i);
    if (!g) return;
    g[r][c] = value;
    setGrid(i, g, false);
  }
  function addCol(i: number) {
    const g = gridOf(i);
    if (!g || g[0].length >= TBL_MAX_COLS) return;
    setGrid(
      i,
      g.map((r) => [...r, ""]),
      true,
    );
  }
  function removeCol(i: number, c: number) {
    const g = gridOf(i);
    if (!g || c === 0 || g[0].length <= 2) return;
    setGrid(
      i,
      g.map((r) => r.filter((_, k) => k !== c)),
      true,
    );
  }
  function addTblRow(i: number) {
    const g = gridOf(i);
    if (!g || g.length - 1 >= TBL_MAX_ROWS) return;
    setGrid(i, [...g, g[0].map(() => "")], true);
  }
  function removeTblRow(i: number, r: number) {
    const g = gridOf(i);
    if (!g) return;
    if (g.length <= 2) removeAt(i);
    else
      setGrid(
        i,
        g.filter((_, k) => k !== r),
        true,
      );
  }
  /** 엑셀·표에서 여러 칸을 복사해 붙여넣으면, 누른 칸부터 오른쪽·아래로 채운다 (모자라는 줄·열은 늘린다) */
  function pasteCells(e: React.ClipboardEvent<HTMLInputElement>, i: number, r: number, c: number) {
    const text = e.clipboardData.getData("text").replace(/\r/g, "");
    if (!/[\t\n]/.test(text.replace(/\n+$/, ""))) return;
    e.preventDefault();
    const g = gridOf(i);
    if (!g) return;
    const lines = text.replace(/\n+$/, "").split("\n").map((l) => l.split("\t"));
    const cols = Math.min(TBL_MAX_COLS, Math.max(g[0].length, c + Math.max(...lines.map((l) => l.length))));
    const rows = Math.min(TBL_MAX_ROWS + 1, Math.max(g.length, r + lines.length));
    const next = Array.from({ length: rows }, (_, y) => Array.from({ length: cols }, (_, x) => g[y]?.[x] ?? ""));
    lines.forEach((l, y) =>
      l.forEach((v, x) => {
        if (r + y < rows && c + x < cols) next[r + y][c + x] = v.trim().slice(0, TBL_CELL_MAX);
      }),
    );
    setGrid(i, next, true);
  }

  /* ---------- 템플릿 ---------- */

  /** 실측 사이즈 묶음은 상세를 갈아 끼우지 않고 맨 아래에 덧붙인다 (가운데 끼워 넣으면 다른 묶음이 갈라질 수 있어서) */
  function addSizeTemplate(t: DetailTemplate) {
    if (!roomFor(t.blocks)) return;
    save();
    const at = blocks.length;
    setBlocks([...blocks, ...structuredClone(t.blocks)]);
    // 바로 숫자를 쓸 수 있게 사이즈표를 골라 보여 준다
    const tbl = at + Math.max(0, t.blocks.findIndex((b) => b.t === "tbl"));
    setSel(tbl);
    pendingScroll.current = tbl;
    toast(`'${t.name}'를 넣었습니다. 표에 숫자만 채우세요. 비워 둔 줄은 쇼핑몰에 나오지 않습니다.`);
  }

  function loadTemplate(t: { name: string; blocks: DetailBlock[] }) {
    if (!roomFor(t.blocks, true)) return;
    if (blocks.length && !window.confirm(`지금 상세 내용을 지우고 '${t.name}' 템플릿으로 바꿀까요?\n바꾼 뒤에도 [되돌리기]로 돌아올 수 있습니다.`)) return;
    save();
    setBlocks(structuredClone(t.blocks));
    setSel(-1);
    if (stageRef.current) stageRef.current.scrollTop = 0;
    toast(`'${t.name}' 템플릿을 불러왔습니다. 글은 눌러서 고치고, 사진은 [사진 바꾸기]로 바꾸세요.`);
  }
  async function saveTemplate() {
    if (uploading) {
      window.alert("사진을 올리는 중입니다. 다 올라간 뒤에 저장해 주세요.");
      return;
    }
    const out = visibleBlocks(blocks);
    if (!out.length) {
      toast("상세페이지가 비어 있어 템플릿으로 저장할 수 없습니다.");
      return;
    }
    const name = window.prompt("템플릿 이름을 쓰세요. (40자까지)", "")?.replace(/\s+/g, " ").trim();
    if (name === undefined) return;
    if (!name) {
      toast("이름을 써야 저장됩니다.");
      return;
    }
    setTplBusy(true);
    try {
      const r = await api<{ template: SavedTemplate }>("/api/admin/detail-templates", { body: { name: name.slice(0, 40), blocks: out } });
      setSaved((cur) => [r.template, ...cur]);
      setTab("tpl");
      setTplKind("mine");
      toast(`'${r.template.name}' 템플릿을 저장했습니다. 다른 상품에서도 템플릿 탭에서 불러올 수 있습니다.`);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "템플릿을 저장하지 못했습니다.");
    } finally {
      setTplBusy(false);
    }
  }
  async function deleteTemplate(t: SavedTemplate) {
    if (!window.confirm(`'${t.name}' 템플릿을 지울까요? 이미 이 템플릿으로 만든 상품 상세는 그대로 남습니다.`)) return;
    setTplBusy(true);
    try {
      await api(`/api/admin/detail-templates/${t.id}`, { method: "DELETE" });
      setSaved((cur) => cur.filter((x) => x.id !== t.id));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : "템플릿을 지우지 못했습니다.");
    } finally {
      setTplBusy(false);
    }
  }
  function scrollToBlock(i: number) {
    const el = paperRef.current?.querySelector(`.cdb-blk[data-i="${i}"]`);
    const stage = stageRef.current;
    if (!el || !stage) return;
    const r = el.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    if (r.top < sr.top || r.bottom > sr.bottom) stage.scrollTop += r.top - sr.top - 60;
  }

  /* ---------- 사진함 ---------- */

  function addFiles(files: FileList | null) {
    if (!files?.length) return;
    // 파일 이름 순서 (1, 2, 10 … 숫자도 자연스럽게)
    const list = Array.from(files)
      .filter((f) => /^image\//.test(f.type))
      .sort((a, b) => a.name.localeCompare(b.name, "ko", { numeric: true, sensitivity: "base" }));
    if (!list.length) return;
    const added: Photo[] = list.map((file) => {
      const p: Photo = { id: ++uid, src: URL.createObjectURL(file), name: file.name, state: "wait" };
      queue.current.push({ id: p.id, file });
      return p;
    });
    setPhotos((cur) => [...cur, ...added]);
    void pump();
  }

  /** 한 장씩 차례로 올린다 (고른 순서가 그대로 유지되게) */
  async function pump() {
    if (busy.current) return;
    busy.current = true;
    setUploading(true);
    for (let job = queue.current.shift(); job; job = queue.current.shift()) {
      const { id, file } = job;
      try {
        const url = await uploadImage(file, "/api/admin/uploads");
        setPhotos((cur) =>
          cur.map((p) => {
            if (p.id !== id) return p;
            URL.revokeObjectURL(p.src);
            return { ...p, src: url, state: "ok" };
          }),
        );
      } catch (e) {
        setPhotos((cur) => cur.map((p) => (p.id === id ? { ...p, state: "fail" } : p)));
        toast(`${file.name}: ${e instanceof Error ? e.message : "올리지 못했습니다."}`);
      }
    }
    busy.current = false;
    setUploading(false);
  }

  const used = new Map<string, number>();
  for (const b of blocks) for (const src of blockImages(b)) used.set(src, (used.get(src) ?? 0) + 1);

  function addAllPhotos() {
    const add = photos.filter((p) => p.state === "ok" && !used.has(p.src));
    if (!add.length) {
      toast("넣지 않은 사진이 없습니다.");
      return;
    }
    // 한도에 걸리면 들어갈 수 있는 만큼만 넣는다
    const room = Math.min(MAX_DETAIL_IMAGES - countImages(blocks), DETAIL_MAX_BLOCKS - blocks.length);
    if (room <= 0) {
      roomFor(add.slice(0, 1).map((p) => ({ t: "img", src: p.src, alt: "" })));
      return;
    }
    insert(add.slice(0, room).map((p) => ({ t: "img", src: p.src, alt: "" })));
    if (add.length > room) toast(`사진은 ${MAX_DETAIL_IMAGES}장까지라 ${room}장만 넣었습니다. 남은 ${add.length - room}장은 사진함에 있습니다.`);
  }

  /** 상품 상세 이미지와 지금 블록 속 사진(견본 사진 제외)을 사진함에 넣는다. 블록을 지운 뒤에도 사진을 다시 쓸 수 있다 */
  function importExisting() {
    const have = new Set(photos.map((p) => p.src));
    const all = [...new Set([...existingImages, ...blocks.flatMap(blockImages)])].filter((s) => !isTemplateAsset(s));
    if (!all.length) {
      toast("이 상품에는 가져올 상세 사진이 없습니다.");
      return;
    }
    const add = all.filter((s) => !have.has(s));
    setPhotos((cur) => [...cur, ...add.map((src) => ({ id: ++uid, src, name: "", state: "ok" as const }))]);
    setTab("img");
    toast(add.length ? `상세 사진 ${add.length}장을 사진함에 넣었습니다. 누르는 순서대로 들어갑니다.` : "상세 사진이 이미 사진함에 모두 있습니다.");
  }

  /* ---------- 위 줄 ---------- */

  const changed = JSON.stringify(blocks) !== JSON.stringify(start);

  function requestClose() {
    if (uploading) {
      window.alert("사진을 올리는 중입니다. 다 올라간 뒤에 닫아 주세요.");
      return;
    }
    if (changed && !window.confirm("적용하지 않고 닫을까요? 만든 내용은 상품에 들어가지 않습니다.")) return;
    onClose();
  }
  function apply() {
    if (uploading) {
      window.alert("사진을 올리는 중입니다. 다 올라간 뒤에 적용해 주세요.");
      return;
    }
    const out = visibleBlocks(blocks);
    if (!out.length && initial.length && !window.confirm("비어 있습니다. 빌더로 만든 상세를 비울까요?")) return;
    // 템플릿의 견본 사진(측정 그림 제외)이 남아 있으면 실제 상품 사진처럼 나가므로 한 번 더 묻는다
    const samples = out.flatMap(blockImages).filter((s) => isTemplateAsset(s) && !/\/size-[^/]*\.svg$/.test(s)).length;
    if (samples && !window.confirm(`템플릿 견본 사진 ${samples}장이 그대로 있습니다.\n견본은 실제 상품 사진이 아니어서, 그대로 두면 손님이 오해할 수 있습니다.\n\n그래도 적용할까요? (취소하면 [사진 바꾸기]로 바꿀 수 있습니다)`)) return;
    onApply(out);
  }
  function clearAll() {
    if (!blocks.length) return;
    if (!window.confirm("상세페이지의 블록을 모두 지울까요? (사진함의 사진은 남습니다)")) return;
    save();
    setBlocks([]);
    setSel(-1);
  }
  function editAlt(i: number) {
    const b = blocks[i];
    if (b.t !== "img") return;
    const name = productName.replace(/\s+/g, " ").trim() || "상품명";
    const v = window.prompt(
      `사진 설명을 쓰세요. 검색엔진이 사진 내용을 이해하는 데 쓰입니다.\n예) 검정 색상 옆모습\n\n비워 두면 "${name} 상세 이미지 번호"가 자동으로 들어갑니다.`,
      b.alt,
    );
    if (v === null) return;
    patch(i, { alt: v.replace(/\s+/g, " ").trim().slice(0, 200) });
  }
  /** 배경색 고르기 (모든 블록 공통). 색을 준 블록에는 [배경 없애기] 가 같이 나온다 */
  const bgTools = (i: number, b: DetailBlock) => (
    <>
      <label className="cdb-clr" title="배경색">
        배경
        <input
          type="color"
          value={`#${b.bg ?? "ffffff"}`}
          onChange={(e) => patchColor(i, "bg", e.target.value)}
          onBlur={() => {
            colorEdit.current = "";
          }}
        />
      </label>
      {b.t === "txt" && b.bg && (
        <select title="배경 모양: 가로 전체 띠 / 글자 둘레만 상자" value={b.bgm === "box" ? "box" : "full"} onChange={(e) => patch(i, { bgm: e.target.value === "box" ? "box" : undefined })}>
          {Object.entries(BG_MODES).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      )}
      {b.bg && (
        <button type="button" title="배경색 없애기 (흰 바탕)" onClick={() => patch(i, { bg: undefined, bgm: undefined })}>
          배경 ✕
        </button>
      )}
    </>
  );
  const widthSelect = (i: number, wd: number | undefined) => (
    <select title="사진 폭" value={wd ?? 100} onChange={(e) => patch(i, { wd: Number(e.target.value) === 100 ? undefined : Number(e.target.value) })}>
      {(IMG_WIDTHS.includes(wd ?? 100) ? IMG_WIDTHS : [...IMG_WIDTHS, wd ?? 100].sort((x, y) => y - x)).map((w) => (
        <option key={w} value={w}>
          {w === 100 ? "폭 꽉 차게" : `폭 ${w}%`}
        </option>
      ))}
    </select>
  );
  const stepZoom = (d: number) => setZoom((z) => Math.max(0.3, Math.min(1, Math.round((z + 0.1 * d) * 10) / 10)));

  const okCount = photos.filter((p) => p.state === "ok").length;
  const waitCount = photos.filter((p) => p.state === "wait").length;
  const imgCount = countImages(blocks);
  /** 미니뷰 순번 → 실제 블록 번호 (미니뷰에는 쇼핑몰에 안 나가는 빈 블록이 빠져 있다) */
  const miniReal = blocks.flatMap((b, i) => (isEmptyBlock(b) ? [] : [i]));
  const hasVisible = miniReal.length > 0;

  return createPortal(
    <div id="cdb" className={mdrag ? "mdrag" : undefined} role="dialog" aria-modal="true" aria-label="상세페이지 빌더">
      {detailFontLinks().map((href) => (
        <link key={href} rel="stylesheet" href={href} />
      ))}
      <style dangerouslySetInnerHTML={{ __html: BUILDER_CSS }} />

      <div className="cdb-top">
        <h2>상세페이지 빌더</h2>
        <span className="cdb-sp" />
        <button type="button" className="cdb-tbtn" disabled={tplBusy} onClick={saveTemplate}>
          템플릿으로 저장
        </button>
        <button type="button" className="cdb-tbtn" onClick={importExisting}>
          기존 상세 사진 가져오기
        </button>
        <button type="button" className="cdb-tbtn" onClick={clearAll}>
          모두 비우기
        </button>
        <button type="button" className="cdb-tbtn main" onClick={apply}>
          적용하기
        </button>
        <button type="button" className="cdb-tbtn" onClick={requestClose}>
          닫기
        </button>
      </div>

      <div className="cdb-body">
        <div className="cdb-left">
          <div className="cdb-tabs">
            {(
              [
                ["tpl", "템플릿"],
                ["img", "사진"],
                ["txt", "텍스트"],
                ["etc", "꾸미기"],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
                {label}
              </button>
            ))}
          </div>

          {tab === "tpl" && (
            <div className="cdb-pane">
              <div className="cdb-pane-head">
                <div className="cdb-chips">
                  {(
                    [
                      ["page", "상세페이지"],
                      ["size", "실측 사이즈"],
                      ["mine", `내 템플릿 ${saved.length}`],
                    ] as const
                  )
                    .filter(([k]) => !plainShop || k === "mine")
                    .map(([k, label]) => (
                    <button key={k} type="button" className={tplKind === k ? "on" : ""} onClick={() => setTplKind(k)}>
                      {label}
                    </button>
                  ))}
                </div>
                {tplKind === "page" && (
                  <p className="cdb-help">
                    템플릿을 누르면 상세페이지에 그대로 들어옵니다. <b>글은 눌러서 고치고</b>, 사진은 사진 위의 <b>[사진 바꾸기]</b>로 내 사진으로 바꾸세요.
                  </p>
                )}
                {tplKind === "size" && (
                  <p className="cdb-help">
                    분류를 누르면 <b>사이즈표 · 측정 그림 · 정보표 · 안내문</b>이 지금 상세의 <b>맨 아래에 추가</b>됩니다. 숫자만 채우면 되고, <b>비워 둔 줄은 쇼핑몰에 나오지 않습니다.</b>
                  </p>
                )}
                {tplKind === "mine" && (
                  <>
                    <div className="cdb-row">
                      <button type="button" className="cdb-btn" disabled={tplBusy} onClick={saveTemplate}>
                        지금 상세를 템플릿으로 저장
                      </button>
                    </div>
                    <p className="cdb-help">저장해 둔 템플릿은 다른 상품에서도 불러올 수 있습니다. 누르면 상세페이지에 그대로 들어옵니다.</p>
                  </>
                )}
              </div>
              <div className="cdb-tpls">
                {tplKind === "page" && (
                  <div className="cdb-tpl-grid">
                    {BUILTIN_DETAIL_TEMPLATES.map((t) => (
                      <TemplateCard key={t.id} name={t.name} tag={t.tag} blocks={t.blocks} onLoad={() => loadTemplate(t)} />
                    ))}
                  </div>
                )}
                {tplKind === "size" && (
                  <div className="cdb-tpl-grid">
                    {sizeTemplates.map((t) => (
                      <button key={t.id} type="button" className="cdb-size" title={`${t.name} 넣기`} onClick={() => addSizeTemplate(t)}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- 편집 화면 미리보기 */}
                        <img src={t.blocks.flatMap(blockImages)[0]} alt="" draggable={false} />
                        <b>{t.name.replace(" 실측 사이즈", "")}</b>
                        <small>{t.tag}</small>
                      </button>
                    ))}
                  </div>
                )}
                {tplKind === "mine" && (
                  <>
                    {savedState === "fail" && <div className="cdb-tpl-note">저장한 템플릿을 불러오지 못했습니다. 기본 템플릿은 쓸 수 있습니다.</div>}
                    {savedState === "ok" && saved.length === 0 && <div className="cdb-tpl-note">아직 저장한 템플릿이 없습니다. 상세를 만든 뒤 위 버튼으로 저장해 두면 다른 상품에서도 불러올 수 있습니다.</div>}
                    {saved.length > 0 && (
                      <div className="cdb-tpl-grid">
                        {saved.map((t) => (
                          <TemplateCard key={t.id} name={t.name} tag={`${t.createdAt.slice(0, 10)} 저장`} blocks={t.blocks} onLoad={() => loadTemplate(t)} onDelete={() => deleteTemplate(t)} />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {tab === "img" && (
            <div className="cdb-pane">
              {pick && (
                <div className="cdb-pick">
                  <b>사진 바꾸기</b> — 아래 사진함에서 고르거나 새 사진을 올리세요.
                  <div className="cdb-row">
                    <button type="button" className="cdb-btn" onClick={() => replaceRef.current?.click()}>
                      새 사진 올려서 바꾸기
                    </button>
                    <button type="button" className="cdb-btn sub" onClick={() => setPick(null)}>
                      취소
                    </button>
                  </div>
                  <input
                    ref={replaceRef}
                    type="file"
                    accept="image/jpeg,image/png,image/gif,image/webp"
                    hidden
                    onChange={(e) => {
                      void uploadForPick(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </div>
              )}
              <div className="cdb-pane-head">
                <div className="cdb-row">
                  <button type="button" className="cdb-btn" onClick={() => fileRef.current?.click()}>
                    사진 올리기
                  </button>
                  <button type="button" className="cdb-btn sub" onClick={addAllPhotos}>
                    남은 사진 모두 넣기
                  </button>
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/gif,image/webp"
                  multiple
                  hidden
                  onChange={(e) => {
                    addFiles(e.target.files);
                    e.target.value = "";
                  }}
                />
                <p className="cdb-help">
                  ① 사진을 먼저 한꺼번에 올려 두세요. 파일 이름 순서(1, 2, 3…)대로 아래에 놓입니다.
                  <br />② 사진을 <b>누르는 순서대로</b> 상세페이지에 들어갑니다. 선택한 블록이 있으면 그 아래에 들어갑니다.
                </p>
              </div>
              <div
                className="cdb-tray"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  addFiles(e.dataTransfer.files);
                }}
              >
                {photos.length === 0 && (
                  <div className="cdb-empty">
                    아직 올린 사진이 없습니다.
                    <br />
                    여기로 끌어다 놓아도 됩니다.
                  </div>
                )}
                {photos.map((p, i) => (
                  <div
                    key={p.id}
                    className={`cdb-th${p.state === "wait" ? " wait" : ""}${p.state === "fail" ? " fail" : ""}`}
                    title={p.name}
                    onClick={() => p.state === "ok" && (pick ? applyPick(p.src) : insert([{ t: "img", src: p.src, alt: "" }]))}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- 사진함 미리보기 */}
                    <img src={thumbSrc(p.src)} alt="" draggable={false} />
                    <span className="cdb-seq">{i + 1}</span>
                    {used.has(p.src) && (
                      <span className="cdb-used">
                        넣음{used.get(p.src)! > 1 ? ` ×${used.get(p.src)}` : ""}
                      </span>
                    )}
                    <button
                      type="button"
                      className="cdb-x"
                      title="사진함에서 빼기" aria-label="사진함에서 빼기"
                      onClick={(e) => {
                        e.stopPropagation();
                        setPhotos((cur) => cur.filter((x) => x.id !== p.id));
                      }}
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
              <div className="cdb-pane-foot">
                사진 {okCount}장{waitCount ? ` · 올리는 중 ${waitCount}장` : ""} · 넣은 사진에는 [넣음] 표시
              </div>
            </div>
          )}

          {tab === "txt" && (
            <div className="cdb-pane">
              <div className="cdb-pane-head">
                <p className="cdb-help" style={{ margin: 0 }}>
                  스타일을 고르면 상세페이지에 글 쓰는 칸이 생깁니다. 칸 위 메뉴에서 글꼴·크기·굵기·색·정렬을 바꿀 수 있습니다.
                  <br />
                  <b>검색 노출 팁:</b> 사진 속 글자는 검색엔진이 읽지 못합니다. 브랜드·상품명·소재·사이즈 같은 핵심 단어는 여기 글로 넣어 주세요.
                </p>
              </div>
              <div className="cdb-styles">
                {STYLE_KEYS.map((k) => (
                  <button key={k} type="button" className="cdb-sty" onClick={() => insert([styledText(k)], true)}>
                    <span style={txtStyle({ ...styledText(k), z: Math.min(26, STYLES[k].z) })}>{STYLES[k].label}</span>
                    <small>{styleNote(k)}</small>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === "etc" && (
            <div className="cdb-pane">
              <div className="cdb-styles">
                <div className="cdb-sep">사진 여러 장 나란히</div>
                <button
                  type="button"
                  className="cdb-sty"
                  onClick={() =>
                    insert([
                      {
                        t: "imgs",
                        items: [
                          { src: "", alt: "" },
                          { src: "", alt: "" },
                        ],
                        r: "3/4",
                        wd: 88,
                      },
                    ])
                  }
                >
                  사진 줄 2장 <small>세로 사진 2장을 나란히. 칸을 눌러 사진을 넣습니다</small>
                </button>
                <button
                  type="button"
                  className="cdb-sty"
                  onClick={() =>
                    insert([
                      {
                        t: "imgs",
                        items: [
                          { src: "", alt: "" },
                          { src: "", alt: "" },
                          { src: "", alt: "" },
                        ],
                        r: "1/1",
                        wd: 88,
                      },
                    ])
                  }
                >
                  사진 줄 3장 <small>정사각 사진 3장을 나란히</small>
                </button>
                <div className="cdb-sep">표 · 카드</div>
                <button
                  type="button"
                  className="cdb-sty"
                  onClick={() =>
                    insert([
                      {
                        t: "list",
                        look: "table",
                        rows: [
                          ["소재", ""],
                          ["사이즈", ""],
                          ["색상", ""],
                          ["세탁 방법", ""],
                        ],
                      },
                    ])
                  }
                >
                  정보표 <small>소재·사이즈처럼 항목과 내용을 줄줄이</small>
                </button>
                <button
                  type="button"
                  className="cdb-sty"
                  onClick={() =>
                    insert(
                      [
                        {
                          t: "tbl",
                          head: ["사이즈", "S", "M", "L"],
                          rows: [
                            ["총장", "", "", ""],
                            ["어깨단면", "", "", ""],
                            ["가슴단면", "", "", ""],
                            ["소매길이", "", "", ""],
                          ],
                        },
                      ],
                      false,
                      false,
                    )
                  }
                >
                  사이즈표 <small>사이즈별 실측 치수. 분류별 묶음은 템플릿 &gt; 실측 사이즈</small>
                </button>
                <button
                  type="button"
                  className="cdb-sty"
                  onClick={() =>
                    insert([
                      {
                        t: "list",
                        look: "cards",
                        rows: [
                          ["", ""],
                          ["", ""],
                          ["", ""],
                          ["", ""],
                        ],
                        bg: "f3f3f3",
                      },
                    ])
                  }
                >
                  포인트 카드 <small>흰 상자 2칸씩. 체크 포인트·장점 소개에</small>
                </button>
                <div className="cdb-sep">여백</div>
                {(
                  [
                    [20, "작은 여백"],
                    [50, "중간 여백"],
                    [100, "큰 여백"],
                  ] as const
                ).map(([h, label]) => (
                  <button key={h} type="button" className="cdb-sty" onClick={() => insert([{ t: "space", h }])}>
                    {label} <small>{h}px</small>
                  </button>
                ))}
                <div className="cdb-sep">구분선</div>
                <button type="button" className="cdb-sty" onClick={() => insert([{ t: "line" }])}>
                  가는 구분선 <small>회색 한 줄</small>
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="cdb-mid">
          <div className="cdb-stage" ref={stageRef}>
            <div className="cdb-paper" ref={paperRef} style={{ width: DETAIL_WIDTH, zoom }}>
              {blocks.length === 0 && (
                <div className="cdb-blank">
                  템플릿 탭에서 마음에 드는 템플릿을 고르거나,
                  <br />
                  사진 탭에서 사진을 올린 뒤 넣을 순서대로 누르세요.
                  <br />
                  텍스트 탭에서 글꼴을 고르면 글 쓰는 칸이 생깁니다.
                </div>
              )}
              {blocks.map((b, i) => (
                <div
                  key={i}
                  data-i={i}
                  className={`cdb-blk${i === sel ? " sel" : ""}${i === dragOver ? " drag-over" : ""}${pick?.i === i ? " picking" : ""}`}
                  // 글자 박스는 바깥 칸에 칠하지 않는다 (글 칸 자체가 색 상자)
                  style={b.bg && !isBox(b) ? { background: `#${b.bg}`, ...(i === dragOver ? {} : { boxShadow: `0 1px 0 #${b.bg}` }) } : undefined}
                  onClick={() => setSel(i)}
                  onDragOver={(e) => {
                    if (dragFrom.current < 0) return;
                    e.preventDefault();
                    if (dragOver !== i) setDragOver(i);
                  }}
                  onDrop={(e) => {
                    if (dragFrom.current < 0) return;
                    e.preventDefault();
                    const from = dragFrom.current;
                    dragFrom.current = -1;
                    setDragOver(-1);
                    moveTo(from, i);
                  }}
                >
                  <span className="cdb-num">{i + 1}</span>
                  <div className={`cdb-tool${b.t === "img" || b.t === "space" || b.t === "line" ? "" : " wide"}`}>
                    <button
                      type="button"
                      className="cdb-grip"
                      draggable
                      title="끌어서 옮기기" aria-label="끌어서 옮기기"
                      onDragStart={(e) => {
                        dragFrom.current = i;
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", "cdb");
                        const blk = e.currentTarget.closest(".cdb-blk");
                        if (blk) e.dataTransfer.setDragImage(blk, 20, 20);
                      }}
                      onDragEnd={() => {
                        dragFrom.current = -1;
                        setDragOver(-1);
                      }}
                    >
                      ↕
                    </button>
                    {b.t === "txt" && (
                      <>
                        <select title="글 스타일 (글꼴·크기·굵기·색을 한 번에)" value={b.s} onChange={(e) => patch(i, { ...styledText(e.target.value as StyleKey), a: b.a, text: b.text })}>
                          {STYLE_KEYS.map((k) => (
                            <option key={k} value={k}>
                              {STYLES[k].label}
                            </option>
                          ))}
                        </select>
                        <select title="글꼴" value={b.f} onChange={(e) => patch(i, { f: e.target.value as FontKey })}>
                          {(Object.keys(FONTS) as FontKey[]).map((k) => (
                            <option key={k} value={k}>
                              {FONTS[k].label}
                            </option>
                          ))}
                        </select>
                        <select title="글자 크기" value={b.z} onChange={(e) => patch(i, { z: Number(e.target.value) || b.z })}>
                          {(SIZES.includes(b.z) ? SIZES : [...SIZES, b.z].sort((x, y) => x - y)).map((z) => (
                            <option key={z} value={z}>
                              {z}px
                            </option>
                          ))}
                        </select>
                        <select title="굵기" value={b.w} onChange={(e) => patch(i, { w: Number(e.target.value) || 400 })}>
                          {Object.entries(WEIGHTS).map(([w, label]) => (
                            <option key={w} value={w}>
                              {label}
                            </option>
                          ))}
                        </select>
                        <label className="cdb-clr" title="글자 색">
                          글자
                          <input
                            type="color"
                            value={`#${b.c}`}
                            onChange={(e) => patchColor(i, "c", e.target.value)}
                            onBlur={() => {
                              colorEdit.current = "";
                            }}
                          />
                        </label>
                        <select title="정렬" value={b.a} onChange={(e) => patch(i, { a: e.target.value as AlignKey })}>
                          {(Object.keys(ALIGNS) as AlignKey[]).map((k) => (
                            <option key={k} value={k}>
                              {ALIGNS[k]}
                            </option>
                          ))}
                        </select>
                      </>
                    )}
                    {b.t === "img" && (
                      <>
                        <button
                          type="button"
                          className="cdb-main"
                          title="이 자리의 사진을 다른 사진으로 바꾸기"
                          onClick={(e) => {
                            e.stopPropagation();
                            startPick({ i });
                          }}
                        >
                          사진 바꾸기
                        </button>
                        <button
                          type="button"
                          title={isAnimatedImage(b.src) ? "움직이는 사진(GIF)에는 워터마크를 넣을 수 없습니다" : "상점 이름·로고 같은 스티커를 사진에 넣기"}
                          disabled={isAnimatedImage(b.src)}
                          onClick={(e) => {
                            e.stopPropagation();
                            openWatermark({ i });
                          }}
                        >
                          워터마크
                        </button>
                        {widthSelect(i, b.wd)}
                        <button type="button" title="사진 설명 (검색엔진용)" onClick={() => editAlt(i)}>
                          설명{b.alt ? " ✓" : ""}
                        </button>
                      </>
                    )}
                    {b.t === "imgs" && (
                      <>
                        <select title="사진 비율" value={b.r} onChange={(e) => patch(i, { r: e.target.value as RatioKey })}>
                          {(Object.keys(RATIOS) as RatioKey[]).map((k) => (
                            <option key={k} value={k}>
                              {RATIOS[k]}
                            </option>
                          ))}
                        </select>
                        {widthSelect(i, b.wd)}
                        <button type="button" title="사진 칸 하나 더" disabled={b.items.length >= IMGS_MAX} onClick={() => addCell(i)}>
                          칸 ＋
                        </button>
                      </>
                    )}
                    {b.t === "tbl" && (
                      <>
                        <button type="button" title="사이즈(열) 하나 더" disabled={b.head.length >= TBL_MAX_COLS} onClick={() => addCol(i)}>
                          사이즈 ＋
                        </button>
                        <button type="button" title="줄 하나 더" disabled={b.rows.length >= TBL_MAX_ROWS} onClick={() => addTblRow(i)}>
                          줄 ＋
                        </button>
                      </>
                    )}
                    {b.t === "list" && (
                      <>
                        <select title="모양" value={b.look} onChange={(e) => patch(i, { look: e.target.value as ListLook })}>
                          {(Object.keys(LIST_LOOKS) as ListLook[]).map((k) => (
                            <option key={k} value={k}>
                              {LIST_LOOKS[k]}
                            </option>
                          ))}
                        </select>
                        {b.look === "table" && (
                          <label className="cdb-clr" title="글자 색">
                            글자
                            <input
                              type="color"
                              value={`#${b.c ?? "333333"}`}
                              onChange={(e) => patchColor(i, "c", e.target.value)}
                              onBlur={() => {
                                colorEdit.current = "";
                              }}
                            />
                          </label>
                        )}
                        <button type="button" title="줄 하나 더" disabled={b.rows.length >= LIST_MAX_ROWS} onClick={() => addRow(i)}>
                          줄 ＋
                        </button>
                      </>
                    )}
                    {b.t === "space" && (
                      <select title="여백 높이" value={b.h} onChange={(e) => patch(i, { h: Number(e.target.value) })}>
                        {(SPACES.includes(b.h) ? SPACES : [...SPACES, b.h].sort((x, y) => x - y)).map((h) => (
                          <option key={h} value={h}>
                            여백 {h}px
                          </option>
                        ))}
                      </select>
                    )}
                    {bgTools(i, b)}
                    <button
                      type="button"
                      title="이 블록을 바로 아래에 똑같이 하나 더 (Ctrl+D)"
                      onClick={(e) => {
                        e.stopPropagation();
                        duplicate(i);
                      }}
                    >
                      복제
                    </button>
                    <button
                      type="button"
                      title="위로" aria-label="위로"
                      onClick={(e) => {
                        e.stopPropagation();
                        moveTo(i, i - 1);
                      }}
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      title="아래로" aria-label="아래로"
                      onClick={(e) => {
                        e.stopPropagation();
                        moveTo(i, i + 1);
                      }}
                    >
                      ▼
                    </button>
                    <button
                      type="button"
                      title="삭제" aria-label="삭제"
                      onClick={(e) => {
                        e.stopPropagation();
                        removeAt(i);
                      }}
                    >
                      ✕
                    </button>
                  </div>

                  {b.t === "img" && (
                    <div style={{ width: `${b.wd ?? 100}%`, margin: "0 auto" }} title="두 번 누르면 사진 바꾸기" onDoubleClick={() => startPick({ i })}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- 편집 화면 미리보기 */}
                      <img src={imageVariant(b.src, 800)} alt="" draggable={false} style={{ width: "100%" }} />
                    </div>
                  )}
                  {b.t === "imgs" && (
                    <div className="cdb-cells" style={{ width: `${b.wd ?? 100}%`, gridTemplateColumns: `repeat(${b.items.length}, minmax(0, 1fr))` }}>
                      {b.items.map((x, k) => (
                        <div
                          key={k}
                          className={`cdb-cell${pick?.i === i && pick.item === k ? " on" : ""}`}
                          style={{ aspectRatio: b.r }}
                          title={x.src ? "두 번 누르면 사진 바꾸기" : "눌러서 사진 넣기"}
                          onClick={() => !x.src && startPick({ i, item: k })}
                          onDoubleClick={() => startPick({ i, item: k })}
                        >
                          {x.src ? (
                            // eslint-disable-next-line @next/next/no-img-element -- 편집 화면 미리보기
                            <img src={imageVariant(x.src, 800)} alt="" draggable={false} />
                          ) : (
                            <span className="cdb-cell-empty">＋ 사진 넣기</span>
                          )}
                          <div className="cdb-cell-btns">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                startPick({ i, item: k });
                              }}
                            >
                              {x.src ? "사진 바꾸기" : "사진 넣기"}
                            </button>
                            {x.src && !isAnimatedImage(x.src) && (
                              <button
                                type="button"
                                title="스티커를 사진에 넣기"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openWatermark({ i, item: k });
                                }}
                              >
                                워터마크
                              </button>
                            )}
                            <button
                              type="button"
                              title="이 칸 빼기" aria-label="이 칸 빼기"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeCell(i, k);
                              }}
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {b.t === "tbl" && (
                    <div className="cdb-tedit">
                      <table>
                        <thead>
                          <tr>
                            {b.head.map((h, c) => (
                              <th key={c}>
                                <input
                                  value={h}
                                  maxLength={TBL_CELL_MAX}
                                  placeholder={c ? "사이즈" : "구분"}
                                  aria-label={`${c + 1}번째 열 제목`}
                                  onFocus={save}
                                  onChange={(e) => setCell(i, 0, c, e.target.value)}
                                  onPaste={(e) => pasteCells(e, i, 0, c)}
                                />
                                {c > 0 && b.head.length > 2 && (
                                  <button
                                    type="button"
                                    className="cdb-tx"
                                    title="이 사이즈(열) 빼기" aria-label="이 사이즈(열) 빼기"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      removeCol(i, c);
                                    }}
                                  >
                                    ✕
                                  </button>
                                )}
                              </th>
                            ))}
                            <td className="cdb-tend" />
                          </tr>
                        </thead>
                        <tbody>
                          {b.rows.map((r, k) => (
                            <tr key={k}>
                              {b.head.map((_, c) => (
                                <td key={c} className={c ? "" : "cdb-tk"}>
                                  <input
                                    value={r[c] ?? ""}
                                    maxLength={TBL_CELL_MAX}
                                    placeholder={c ? "" : "항목"}
                                    aria-label={`${k + 1}번째 줄 ${c + 1}번째 칸`}
                                    inputMode={c ? "decimal" : undefined}
                                    onFocus={save}
                                    onChange={(e) => setCell(i, k + 1, c, e.target.value)}
                                    onPaste={(e) => pasteCells(e, i, k + 1, c)}
                                  />
                                </td>
                              ))}
                              <td className="cdb-tend">
                                <button
                                  type="button"
                                  className="cdb-tx"
                                  title="이 줄 빼기" aria-label="이 줄 빼기"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeTblRow(i, k + 1);
                                  }}
                                >
                                  ✕
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p className="cdb-thelp">값을 쓴 줄·사이즈만 쇼핑몰에 보입니다 · 엑셀에서 복사해 칸에 붙여넣으면 한 번에 채워집니다</p>
                    </div>
                  )}
                  {b.t === "list" && (
                    <div className={`cdb-ledit ${b.look}`} style={b.look === "table" ? { color: `#${b.c ?? "333333"}` } : undefined}>
                      {b.rows.map((r, k) => (
                        <div key={k} className="cdb-lrow">
                          {b.look === "cards" && <span className="cdb-lnum">{String(k + 1).padStart(2, "0")}</span>}
                          <input
                            className="cdb-lk"
                            value={r[0]}
                            maxLength={LIST_CELL_MAX}
                            placeholder={b.look === "cards" ? "제목" : "항목"}
                            aria-label={`${k + 1}번째 줄 ${b.look === "cards" ? "제목" : "항목"}`}
                            onFocus={save}
                            onChange={(e) => setRow(i, k, 0, e.target.value)}
                          />
                          <GrowingTextarea
                            className="cdb-lv"
                            value={r[1]}
                            zoom={zoom}
                            maxLength={LIST_CELL_MAX}
                            placeholder={b.look === "cards" ? "설명" : "내용"}
                            style={{}}
                            onFocus={save}
                            onChange={(v) => setRow(i, k, 1, v)}
                          />
                          <button
                            type="button"
                            className="cdb-lx"
                            title="이 줄 빼기" aria-label="이 줄 빼기"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeRow(i, k);
                            }}
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {b.t === "txt" &&
                    (() => {
                      const ta = (
                        <GrowingTextarea
                          value={b.text}
                          zoom={zoom}
                          placeholder={`${STYLES[b.s].label} — 여기에 쓰세요`}
                          className={isBox(b) ? "cdb-boxta" : undefined}
                          style={{ ...txtStyle(b), textAlign: b.a, ...(isBox(b) ? { background: `#${b.bg}` } : {}) }}
                          // 쓸 때마다 되돌리기 기록을 남기지 않고, 칸에 들어갈 때 한 번 남긴다
                          onFocus={save}
                          onChange={(text) => patch(i, { text }, false)}
                        />
                      );
                      // 글자 박스: 글 칸이 글자 폭만큼의 색 상자가 되고, 정렬에 따라 가운데·왼쪽·오른쪽에 놓인다
                      return isBox(b) ? (
                        <div className="cdb-boxwrap" style={{ textAlign: b.a }}>
                          {ta}
                        </div>
                      ) : (
                        ta
                      );
                    })()}
                  {b.t === "space" && <div style={{ height: b.h, background: b.bg ? undefined : "repeating-linear-gradient(45deg,#fafafa,#fafafa 8px,#f2f2f2 8px,#f2f2f2 16px)" }} />}
                  {b.t === "line" && (
                    <div style={{ padding: 20 }}>
                      <hr style={{ border: 0, borderTop: "1px solid #ddd", margin: 0 }} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="cdb-bottom">
            <div className="cdb-row">
              <button type="button" disabled={!hist.length} onClick={undo}>
                ↶ 되돌리기
              </button>
              <button type="button" disabled={!fut.length} onClick={redo}>
                ↷ 다시하기
              </button>
            </div>
            <span className="cdb-info">
              블록 {blocks.length}개 · 사진 {imgCount}/{MAX_DETAIL_IMAGES}장
            </span>
            <div className="cdb-row">
              <button type="button" aria-label="작게 보기" onClick={() => stepZoom(-1)}>
                −
              </button>
              <span className="cdb-zoom">{Math.round(zoom * 100)}%</span>
              <button type="button" aria-label="크게 보기" onClick={() => stepZoom(1)}>
                +
              </button>
            </div>
          </div>
        </div>

        <div className="cdb-right">
          <h3>미니뷰</h3>
          <div className="cdb-mini-wrap" ref={miniWrap} title="누르면 그 블록으로, 끌면 순서 바꾸기">
            <div className="cdb-mini" ref={miniBox}>
              <div className="cdb-mini-in" style={{ width: DETAIL_WIDTH, zoom: MINI_WIDTH / DETAIL_WIDTH }}>
                {hasVisible ? (
                  <div className={DETAIL_WRAP_CLASS}>
                    {miniReal.map((i, ord) => (
                      <div
                        key={i}
                        data-ord={ord}
                        className={`cdb-mini-blk${i === sel ? " sel" : ""}${mdrag?.i === i ? " drag-src" : ""}`}
                        onPointerDown={(e) => miniDown(e, ord, miniReal)}
                        onPointerMove={miniPointerMove}
                        onPointerUp={miniUp}
                        onPointerCancel={miniEnd}
                        onLostPointerCapture={() => {
                          if (md.current) miniEnd();
                        }}
                      >
                        <DetailBlockView block={blocks[i]} sizes={`${MINI_WIDTH}px`} lazy={false} />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ padding: "200px 0", textAlign: "center", color: "#bbb", fontSize: 60 }}>비어 있음</div>
                )}
              </div>
            </div>
          </div>
        </div>
        {mdrag && blocks[mdrag.i] && (
          <>
            {/* 끄는 블록의 작은 미리보기가 떠올라 포인터를 따라온다 */}
            <div ref={ghost} className="cdb-ghost" style={{ left: mdrag.left, top: mdrag.top, width: mdrag.width, transformOrigin: `${mdrag.ox}px 20px` }}>
              <div className={DETAIL_WRAP_CLASS} style={{ width: DETAIL_WIDTH, zoom: MINI_WIDTH / DETAIL_WIDTH }}>
                <DetailBlockView block={blocks[mdrag.i]} sizes={`${MINI_WIDTH}px`} lazy={false} />
              </div>
            </div>
            <div ref={dropLine} className="cdb-dropline" />
          </>
        )}
      </div>

      {wm && srcAt(wm) && (
        <WatermarkEditor
          src={srcAt(wm)}
          // 템플릿의 견본 사진과 움직이는 사진, 이미 워터마크를 넣은 사진은 [모든 사진에 넣기] 에서 뺀다
          others={[...new Set(blocks.flatMap(blockImages))].filter((s) => !isAnimatedImage(s) && !isTemplateAsset(s) && !stamped.has(s))}
          onDone={applyWatermark}
          onClose={() => setWm(null)}
        />
      )}
      {toastMsg && (
        <div className="cdb-toast" role="status">
          {toastMsg}
        </div>
      )}
    </div>,
    document.body,
  );
}

/** 내용만큼 높이가 늘어나는 글 칸 */
function GrowingTextarea({
  value,
  zoom,
  placeholder,
  style,
  className,
  maxLength = DETAIL_TEXT_MAX,
  onFocus,
  onChange,
}: {
  value: string;
  zoom: number;
  placeholder: string;
  style: React.CSSProperties;
  className?: string;
  maxLength?: number;
  onFocus: () => void;
  onChange: (v: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const { fontFamily, fontSize, fontWeight } = style;
  useLayoutEffect(() => {
    const ta = ref.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${ta.scrollHeight}px`;
  }, [value, zoom, fontFamily, fontSize, fontWeight, className]);
  return (
    <textarea ref={ref} rows={1} className={className} maxLength={maxLength} value={value} placeholder={placeholder} aria-label={placeholder} style={style} onFocus={onFocus} onChange={(e) => onChange(e.target.value)} />
  );
}

/** 템플릿 목록의 카드: 위쪽 일부를 작게 그려 보여 주고, 누르면 불러온다 */
function TemplateCard({ name, tag, blocks, onLoad, onDelete }: { name: string; tag: string; blocks: DetailBlock[]; onLoad: () => void; onDelete?: () => void }) {
  // 미리보기는 위에서부터 몇 블록만 (카드 높이를 넘는 부분은 어차피 잘린다)
  const head = visibleBlocks(blocks).slice(0, 10);
  return (
    <div className="cdb-tpl">
      <div
        className="cdb-tpl-view"
        role="button"
        tabIndex={0}
        title={`'${name}' 템플릿 불러오기`}
        onClick={onLoad}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onLoad();
          }
        }}
      >
        <div className={DETAIL_WRAP_CLASS} style={{ width: DETAIL_WIDTH, zoom: TPL_WIDTH / DETAIL_WIDTH }}>
          {head.map((b, i) => (
            <DetailBlockView key={i} block={b} sizes={`${TPL_WIDTH}px`} />
          ))}
        </div>
      </div>
      <div className="cdb-tpl-name">
        <b>{name}</b>
        <small>{tag}</small>
      </div>
      {onDelete && (
        <button type="button" className="cdb-tpl-x" title="이 템플릿 지우기" aria-label="이 템플릿 지우기" onClick={onDelete}>
          ✕
        </button>
      )}
    </div>
  );
}

// 모든 규칙을 #cdb 아래로 두어 관리자 화면의 다른 스타일과 섞이지 않게 한다
const BUILDER_CSS = `
#cdb{--cdb-a:#1f6feb;position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;background:#f4f5f7;font-family:'Pretendard','Malgun Gothic',sans-serif;color:#222;font-size:14px;text-align:left}
#cdb *{box-sizing:border-box}
#cdb button{font-family:inherit;cursor:pointer}
#cdb .cdb-top{flex:0 0 56px;display:flex;align-items:center;gap:10px;padding:0 16px;background:var(--cdb-a);color:#fff}
#cdb .cdb-top h2{margin:0 12px 0 0;font-size:18px;font-weight:700;color:#fff}
#cdb .cdb-top .cdb-sp{flex:1}
#cdb .cdb-tbtn{height:36px;padding:0 14px;border:1px solid rgba(255,255,255,.6);border-radius:4px;background:transparent;color:#fff;font-size:14px}
#cdb .cdb-tbtn:hover{background:rgba(255,255,255,.12)}
#cdb .cdb-tbtn.main{background:#111;border-color:#111;font-weight:700}
#cdb .cdb-body{flex:1;display:flex;min-height:0}

#cdb .cdb-left{flex:0 0 ${LEFT_WIDTH}px;display:flex;flex-direction:column;background:#fff;border-right:1px solid #e3e5e8;min-height:0}
#cdb .cdb-tabs{display:flex;border-bottom:1px solid #e3e5e8}
#cdb .cdb-tabs button{flex:1;height:48px;border:0;border-bottom:3px solid transparent;background:#fafafa;font-size:15px;color:#666}
#cdb .cdb-tabs button.on{background:#fff;color:var(--cdb-a);border-bottom-color:var(--cdb-a);font-weight:700}
#cdb .cdb-pane{display:flex;flex:1;flex-direction:column;min-height:0}
#cdb .cdb-pane-head{padding:14px;border-bottom:1px solid #f0f0f0}
#cdb .cdb-btn{display:inline-flex;align-items:center;justify-content:center;height:40px;padding:0 16px;border:0;border-radius:20px;background:var(--cdb-a);color:#fff;font-size:14px;font-weight:600}
#cdb .cdb-btn.sub{background:#eef3fd;color:var(--cdb-a)}
#cdb .cdb-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
#cdb .cdb-help{margin:10px 0 0;color:#888;font-size:12px;line-height:1.6;word-break:keep-all}
#cdb .cdb-tray{flex:1;overflow:auto;padding:12px;display:grid;grid-template-columns:repeat(3,1fr);gap:8px;align-content:start}
#cdb .cdb-empty{grid-column:1/-1;padding:60px 0;text-align:center;color:#aaa}
#cdb .cdb-th{position:relative;aspect-ratio:1/1;border:2px solid #e6e6e6;border-radius:6px;overflow:hidden;background:#f3f3f3;cursor:pointer}
#cdb .cdb-th:hover{border-color:var(--cdb-a)}
#cdb .cdb-th img{width:100%;height:100%;object-fit:cover;display:block}
#cdb .cdb-th .cdb-seq{position:absolute;left:4px;top:4px;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:rgba(0,0,0,.55);color:#fff;font-size:11px;line-height:20px;text-align:center}
#cdb .cdb-th .cdb-used{position:absolute;right:4px;bottom:4px;padding:0 6px;height:20px;border-radius:10px;background:var(--cdb-a);color:#fff;font-size:11px;line-height:20px}
#cdb .cdb-th .cdb-x{position:absolute;right:3px;top:3px;z-index:1;width:20px;height:20px;border:0;border-radius:50%;background:rgba(0,0,0,.55);color:#fff;font-size:12px;line-height:20px;padding:0;display:none}
#cdb .cdb-th:hover .cdb-x{display:block}
#cdb .cdb-th.wait,#cdb .cdb-th.fail{cursor:default}
#cdb .cdb-th.wait::after{content:'올리는 중';position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.75);font-size:12px;color:#555}
#cdb .cdb-th.fail{border-color:#e55}
#cdb .cdb-th.fail::after{content:'실패';position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(255,235,235,.85);font-size:12px;color:#c00}
#cdb .cdb-pane-foot{padding:10px 14px;border-top:1px solid #f0f0f0;color:#888;font-size:12px}
#cdb .cdb-styles{flex:1;overflow:auto;padding:12px 14px;display:flex;flex-direction:column;gap:8px}
#cdb .cdb-sty{display:block;flex:none;width:100%;padding:12px 14px;border:1px solid #e3e5e8;border-radius:6px;background:#fff;text-align:left;color:#222}
#cdb .cdb-sty:hover{border-color:var(--cdb-a);background:#f7faff}
#cdb .cdb-sty small{display:block;margin-top:4px;font-family:'Pretendard',sans-serif;font-size:11px;font-weight:400;letter-spacing:0;text-transform:none;color:#999}
#cdb .cdb-sep{margin:8px 0 2px;color:#999;font-size:12px}
#cdb .cdb-tbtn:disabled{opacity:.5;cursor:default}
#cdb .cdb-btn:disabled{opacity:.5;cursor:default}
#cdb .cdb-tabs button{font-size:14px}
#cdb .cdb-tpls{flex:1;overflow:auto;padding:4px 14px 20px}
#cdb .cdb-tpls .cdb-sep{margin:14px 0 8px;font-weight:700;color:#555}
#cdb .cdb-tpl-note{padding:10px 12px;border-radius:6px;background:#f6f7f9;color:#888;font-size:12px;line-height:1.6;word-break:keep-all}
#cdb .cdb-tpl-grid{display:grid;grid-template-columns:repeat(2,${TPL_WIDTH}px);gap:12px;justify-content:space-between}
#cdb .cdb-tpl{position:relative;width:${TPL_WIDTH}px}
#cdb .cdb-tpl-view{height:200px;overflow:hidden;border:2px solid #e3e5e8;border-radius:6px;background:#fff;cursor:pointer}
#cdb .cdb-tpl-view:hover,#cdb .cdb-tpl-view:focus-visible{border-color:var(--cdb-a);outline:0}
#cdb .cdb-tpl-view .${DETAIL_WRAP_CLASS}{pointer-events:none}
#cdb .cdb-tpl-name{padding:6px 2px 0}
#cdb .cdb-tpl-name b{display:block;font-size:13px;font-weight:700;color:#222;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#cdb .cdb-tpl-name small{display:block;margin-top:2px;font-size:11px;color:#999}
#cdb .cdb-tpl-x{position:absolute;right:6px;top:6px;width:22px;height:22px;border:0;border-radius:50%;background:rgba(0,0,0,.6);color:#fff;font-size:12px;line-height:22px;padding:0;display:none}
#cdb .cdb-tpl:hover .cdb-tpl-x{display:block}
#cdb .cdb-chips{display:flex;gap:6px;margin-bottom:10px}
#cdb .cdb-chips button{flex:1;height:34px;padding:0 6px;border:1px solid #d5d9df;border-radius:17px;background:#fff;color:#555;font-size:13px;white-space:nowrap}
#cdb .cdb-chips button.on{border-color:var(--cdb-a);background:var(--cdb-a);color:#fff;font-weight:700}
#cdb .cdb-size{display:block;width:${TPL_WIDTH}px;padding:0;border:0;background:none;text-align:left;cursor:pointer}
#cdb .cdb-size img{display:block;width:100%;height:126px;object-fit:contain;border:2px solid #e3e5e8;border-radius:6px;background:#fff}
#cdb .cdb-size:hover img,#cdb .cdb-size:focus-visible img{border-color:var(--cdb-a)}
#cdb .cdb-size b{display:block;margin-top:6px;font-size:13px;font-weight:700;color:#222}
#cdb .cdb-size small{display:block;margin-top:2px;font-size:11px;color:#999;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#cdb .cdb-tedit{padding:16px 20px;font-family:'Pretendard','Noto Sans KR','Malgun Gothic',sans-serif}
#cdb .cdb-tedit table{width:100%;max-width:790px;margin:0 auto;border-collapse:collapse;table-layout:fixed}
#cdb .cdb-tedit th,#cdb .cdb-tedit td{position:relative;padding:0;border:1px solid #e3e3e3;background:#fff}
#cdb .cdb-tedit th{background:#f5f5f5}
#cdb .cdb-tedit input{display:block;width:100%;height:46px;padding:0 6px;border:0;outline:0;background:transparent;color:#222;font-family:inherit;font-size:15px;text-align:center}
#cdb .cdb-tedit th input{font-weight:700}
#cdb .cdb-tedit td.cdb-tk input{font-weight:500}
#cdb .cdb-tedit input:focus{box-shadow:inset 0 0 0 2px var(--cdb-a)}
#cdb .cdb-tedit input::placeholder{color:#c4c4c4;font-weight:400}
#cdb .cdb-tedit .cdb-tend{width:30px;border:0;background:transparent;text-align:center}
#cdb .cdb-tedit .cdb-tx{width:22px;height:22px;border:0;border-radius:50%;background:rgba(0,0,0,.45);color:#fff;font-size:10px;line-height:22px;padding:0;visibility:hidden}
#cdb .cdb-tedit th .cdb-tx{position:absolute;right:-9px;top:-11px;z-index:1}
#cdb .cdb-tedit tr:hover .cdb-tend .cdb-tx,#cdb .cdb-tedit th:hover .cdb-tx{visibility:visible}
#cdb .cdb-tedit .cdb-tx:hover{background:#d92d20}
#cdb .cdb-thelp{max-width:790px;margin:8px auto 0;color:#9aa1ab;font-size:12px;text-align:center}
#cdb .cdb-pick{padding:12px 14px;background:#fff8e1;border-bottom:1px solid #f1dfa0;color:#6b5400;font-size:13px;line-height:1.6}
#cdb .cdb-pick .cdb-row{margin-top:8px}
#cdb .cdb-pick .cdb-btn{height:34px;padding:0 14px;font-size:13px}

#cdb .cdb-mid{flex:1;display:flex;flex-direction:column;min-width:0}
#cdb .cdb-stage{flex:1;overflow:auto;padding:60px 20px 80px}
#cdb .cdb-paper{margin:0 auto;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.08);min-height:600px}
#cdb .cdb-blank{padding:200px 40px;text-align:center;color:#aaa;font-size:16px;line-height:1.8}
#cdb .cdb-blk{position:relative;outline:2px solid transparent;outline-offset:-2px}
#cdb .cdb-blk:hover{outline-color:#9ec1fb}
#cdb .cdb-blk.sel{outline-color:var(--cdb-a);z-index:3}
#cdb .cdb-blk.drag-over{box-shadow:inset 0 4px 0 var(--cdb-a)}
#cdb .cdb-blk.picking{outline-color:#f0a400}
#cdb .cdb-cells{display:grid;gap:1.6%;margin:0 auto}
#cdb .cdb-cell{position:relative;overflow:hidden;background:#eef0f3;outline:2px dashed transparent;outline-offset:-2px}
#cdb .cdb-cell img{width:100%;height:100%;object-fit:cover}
#cdb .cdb-cell.on{outline-color:#f0a400}
#cdb .cdb-cell-empty{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;border:2px dashed #c3c8d0;color:#8a93a0;font-size:15px;cursor:pointer}
#cdb .cdb-cell-btns{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);display:none;gap:4px;white-space:nowrap}
#cdb .cdb-cell:hover .cdb-cell-btns{display:flex}
#cdb .cdb-cell-btns button{height:30px;padding:0 10px;border:0;border-radius:4px;background:rgba(31,35,41,.9);color:#fff;font-size:13px}
#cdb .cdb-cell-btns button:hover{background:var(--cdb-a)}
#cdb .cdb-ledit{padding:16px 20px;font-family:'Pretendard','Noto Sans KR','Malgun Gothic',sans-serif}
#cdb .cdb-ledit input,#cdb .cdb-ledit textarea{border:0;outline:0;background:transparent;color:inherit;font-family:inherit;padding:0;margin:0;resize:none;overflow:hidden;word-break:keep-all}
#cdb .cdb-ledit input::placeholder,#cdb .cdb-ledit textarea::placeholder{color:#b5b5b5}
#cdb .cdb-ledit .cdb-lx{flex:none;width:24px;height:24px;border:0;border-radius:50%;background:rgba(0,0,0,.45);color:#fff;font-size:11px;line-height:24px;padding:0;visibility:hidden}
#cdb .cdb-lrow:hover .cdb-lx{visibility:visible}
#cdb .cdb-ledit.table{max-width:660px;margin:0 auto}
#cdb .cdb-ledit.table .cdb-lrow{display:flex;align-items:flex-start;gap:16px;padding:13px 6px;border-bottom:1px solid rgba(128,128,128,.3)}
#cdb .cdb-ledit.table .cdb-lrow:first-child{border-top:1px solid rgba(128,128,128,.3)}
#cdb .cdb-ledit.table .cdb-lk{flex:0 0 28%;min-width:0;font-size:15px;font-weight:700;line-height:1.6}
#cdb .cdb-ledit.table .cdb-lv{flex:1;min-width:0;font-size:15px;line-height:1.6}
#cdb .cdb-ledit.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;max-width:680px;margin:0 auto}
#cdb .cdb-ledit.cards .cdb-lrow{position:relative;display:flex;flex-direction:column;align-items:center;background:#fff;padding:30px 18px;color:#222}
#cdb .cdb-ledit.cards .cdb-lnum{font-family:'Poppins','Pretendard',sans-serif;font-size:13px;font-weight:600;letter-spacing:.2em;color:#b0a8a2}
#cdb .cdb-ledit.cards .cdb-lk{width:100%;margin-top:10px;text-align:center;font-size:17px;font-weight:700;line-height:1.45}
#cdb .cdb-ledit.cards .cdb-lv{width:100%;margin-top:8px;text-align:center;font-size:14px;line-height:1.65;color:#666}
#cdb .cdb-ledit.cards .cdb-lx{position:absolute;right:6px;top:6px}
#cdb .cdb-blk img{display:block;max-width:100%;height:auto;margin:0 auto}
#cdb .cdb-blk textarea{display:block;width:100%;min-height:0;border:0;outline:0;resize:none;overflow:hidden;background:transparent;padding:14px 20px;margin:0;word-break:keep-all}
#cdb .cdb-blk textarea::placeholder{color:#bbb}
#cdb .cdb-boxwrap{padding:${BOX_PAD_OUT}}
#cdb .cdb-blk textarea.cdb-boxta{display:inline-block;width:auto;min-width:160px;max-width:100%;field-sizing:content;padding:${BOX_PAD_IN};vertical-align:top}
#cdb .cdb-tool{position:absolute;right:6px;top:6px;z-index:2;display:none;gap:4px;padding:4px;border-radius:6px;background:#1f2329;box-shadow:0 2px 8px rgba(0,0,0,.2)}
#cdb .cdb-blk:hover .cdb-tool,#cdb .cdb-blk.sel .cdb-tool{display:flex}
#cdb .cdb-blk:hover{z-index:4}
#cdb .cdb-tool button,#cdb .cdb-tool select{height:28px;min-width:28px;padding:0 8px;border:0;border-radius:4px;background:#30363d;color:#fff;font-size:13px;font-family:'Pretendard','Malgun Gothic',sans-serif}
#cdb .cdb-tool button:hover{background:var(--cdb-a)}
#cdb .cdb-tool .cdb-grip{cursor:grab}
#cdb .cdb-tool.wide{top:auto;bottom:100%;right:auto;left:0;flex-wrap:wrap;max-width:100%;border-radius:6px 6px 0 0;z-index:5}
#cdb .cdb-tool input[type=color]{width:30px;height:24px;padding:1px;border:0;border-radius:4px;background:#30363d;cursor:pointer}
#cdb .cdb-tool .cdb-clr{display:inline-flex;align-items:center;gap:3px;height:28px;padding:0 4px 0 8px;border-radius:4px;background:#30363d;color:#fff;font-size:12px;cursor:pointer}
#cdb .cdb-tool .cdb-main{background:var(--cdb-a);font-weight:700}
#cdb .cdb-tool button:disabled{opacity:.4;cursor:default}
#cdb .cdb-num{position:absolute;left:6px;top:6px;z-index:2;padding:0 7px;height:22px;border-radius:11px;background:rgba(31,111,235,.9);color:#fff;font-size:12px;line-height:22px;display:none}
#cdb .cdb-blk:hover .cdb-num,#cdb .cdb-blk.sel .cdb-num{display:block}
#cdb .cdb-bottom{flex:0 0 52px;display:flex;align-items:center;justify-content:space-between;padding:0 20px;border-top:1px solid #e3e5e8;background:#fff}
#cdb .cdb-bottom .cdb-row button{height:34px;padding:0 12px;border:1px solid #d9dce1;border-radius:17px;background:#fff;font-size:13px;color:#222}
#cdb .cdb-bottom .cdb-row button:disabled{opacity:.4;cursor:default}
#cdb .cdb-zoom{min-width:44px;text-align:center;font-size:13px}
#cdb .cdb-info{color:#888;font-size:12px}

#cdb .cdb-right{flex:0 0 ${RIGHT_WIDTH}px;display:flex;flex-direction:column;background:#fff;border-left:1px solid #e3e5e8;min-height:0}
#cdb .cdb-right h3{margin:0;padding:15px 16px;background:#253858;color:#fff;font-size:16px;font-weight:700}
#cdb .cdb-mini-wrap{flex:1;overflow:auto;padding:14px 20px}
#cdb .cdb-mini{width:${MINI_WIDTH}px;min-height:120px;overflow:hidden;border:1px solid #e3e5e8;background:#fff}
#cdb .cdb-mini-blk{position:relative;cursor:pointer;touch-action:none}
#cdb .cdb-mini-blk:hover::after,#cdb .cdb-mini-blk.sel::after{content:'';position:absolute;inset:0;background:rgba(31,111,235,.15);pointer-events:none}
#cdb .cdb-mini-blk.sel::after{background:rgba(31,111,235,.25);box-shadow:inset 0 0 0 4px var(--cdb-a)}
#cdb .cdb-mini-blk.drag-src{background:repeating-linear-gradient(45deg,#eef0f3 0 30px,#dbe0e6 30px 60px)}
#cdb .cdb-mini-blk.drag-src>*{visibility:hidden}
#cdb.mdrag{user-select:none;-webkit-user-select:none;cursor:grabbing}
#cdb.mdrag *{cursor:grabbing!important}
#cdb.mdrag .cdb-mini-blk::after{display:none}
#cdb .cdb-ghost{position:fixed;z-index:100002;overflow:hidden;max-height:40vh;border:2px solid var(--cdb-a);border-radius:4px;background:#fff;box-shadow:0 14px 30px rgba(0,0,0,.3);pointer-events:none;animation:cdb-lift 160ms cubic-bezier(.2,1.4,.4,1) forwards}
@keyframes cdb-lift{from{transform:scale(.92)}to{transform:scale(1.07) rotate(-1deg)}}
@media (prefers-reduced-motion:reduce){#cdb .cdb-ghost{animation:none}}
#cdb .cdb-dropline{position:fixed;z-index:100002;display:none;height:3px;margin-top:-2px;border-radius:2px;background:var(--cdb-a);pointer-events:none}
#cdb .cdb-dropline::before,#cdb .cdb-dropline::after{content:'';position:absolute;top:50%;width:9px;height:9px;margin-top:-4.5px;border-radius:50%;background:var(--cdb-a)}
#cdb .cdb-dropline::before{left:-5px}
#cdb .cdb-dropline::after{right:-5px}
#cdb .cdb-toast{position:fixed;left:50%;bottom:80px;transform:translateX(-50%);max-width:80vw;padding:10px 18px;border-radius:20px;background:rgba(0,0,0,.8);color:#fff;font-size:13px;z-index:100001}
@media (max-width:${NARROW}px){#cdb .cdb-right{display:none}#cdb .cdb-left{flex-basis:${LEFT_NARROW}px}#cdb .cdb-tpl-grid{grid-template-columns:${TPL_WIDTH}px;justify-content:center}#cdb .cdb-tray{grid-template-columns:repeat(2,1fr)}#cdb .cdb-top{gap:6px;padding:0 10px}#cdb .cdb-top h2{font-size:16px;margin-right:4px;white-space:nowrap}#cdb .cdb-tbtn{padding:0 9px;font-size:13px;white-space:nowrap}#cdb .cdb-bottom{padding:0 10px}}
`;
