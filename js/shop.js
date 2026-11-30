/* SHOP: 카테고리 칩 · 정렬 · 검색 · 핫딜/찜 필터 */
(() => {
  const { P, $, $$, esc, gridCard, wish } = KL;
  const q = new URLSearchParams(location.search);
  const state = { cat: q.get("cat") || "전체", sort: q.get("sort") || (q.get("deal") ? "off" : "rank"), q: (q.get("q") || "").trim(), deal: !!q.get("deal"), type: q.get("type") || "", wish: !!q.get("wish"), min: +q.get("min") || 0, max: +q.get("max") || 0 };
  const CATS = ["전체", ...KL.CATS];
  const SORTS = { rank: "랭킹순", new: "신상품순", low: "낮은 가격순", high: "높은 가격순", off: "할인율순", review: "리뷰 많은순" };
  const typeKr = state.type && (P.find(p => p.type === state.type) || {}).typeKr;
  const won = n => n >= 10000 ? `${n / 10000}만원` : `${n}원`;
  const band = state.min || state.max ? (state.max ? (state.min ? `${won(state.min)}~${won(state.max)}` : `${won(state.max)} 이하`) : `${won(state.min)} 이상`) : "";
  const title = band ? `가격대 ${band}` : state.wish ? "찜한 상품" : state.deal ? "이번 주 핫딜" : state.q ? `'${state.q}' 검색 결과` : typeKr ? typeKr : state.sort === "rank" && q.get("sort") ? "실시간 랭킹" : "SHOP";
  const sub = state.deal ? "수량 한정 · 품절 시 종료" : state.wish ? "하트를 누른 상품을 모아봤어요" : "CLEMENT 전 상품 무료배송";

  $("main").innerHTML = `
    <div class="page-hd"><h1>${esc(title)}</h1><p>${sub}</p></div>
    <div class="sec" style="padding:12px 16px 0"><div class="chips" role="tablist" aria-label="카테고리">${CATS.map(c => `<button class="chip" role="tab" data-cat="${c}">${c}</button>`).join("")}</div></div>
    <div class="toolbar"><span id="cnt" aria-live="polite"></span>
      <label><span class="sr">정렬</span><select id="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label></div>
    <div class="grid" id="grid"></div>`;

  const grid = $("#grid"), sortEl = $("#sort"), cnt = $("#cnt");
  sortEl.value = SORTS[state.sort] ? state.sort : "rank";

  function draw() {
    const kw = state.q.toLowerCase();
    let list = P.filter(p =>
      (state.cat === "전체" || p.cat === state.cat) && (!state.deal || p.off) && (!state.type || p.type === state.type) && p.price >= state.min && (!state.max || p.price < state.max) &&
      (!state.wish || wish.has(p.id)) && (!kw || `${p.name} ${p.en} ${p.type} ${p.typeKr} ${p.cat} ${p.color}`.toLowerCase().includes(kw)));
    const by = { rank: (a, b) => a.rank - b.rank, new: (a, b) => b.isNew - a.isNew || a.rank - b.rank, low: (a, b) => a.price - b.price, high: (a, b) => b.price - a.price, off: (a, b) => b.off - a.off || a.rank - b.rank, review: (a, b) => b.reviews - a.reviews };
    list.sort(by[sortEl.value]);
    cnt.textContent = `${list.length}개 상품`;
    grid.innerHTML = list.length ? list.map(gridCard).join("") : `<div class="empty"><b>조건에 맞는 상품이 없어요</b>다른 카테고리나 검색어로 찾아보세요.</div>`;
    $$("[data-cat]").forEach(b => { const on = b.dataset.cat === state.cat; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
  }
  $$("[data-cat]").forEach(b => b.addEventListener("click", () => { state.cat = b.dataset.cat; draw(); }));
  sortEl.addEventListener("change", draw);
  draw();
})();
