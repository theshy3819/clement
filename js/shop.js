/* SHOP: 카테고리 헤더 · 종류 칩 · 필터 시트 · 보기 전환 · 정렬 · 더 보기 · 바로 담기 */
(() => {
  const { P, $, $$, esc, byId, I, cart, recent, toast, priceHtml, heartHtml, href, CATS, wish } = KL;
  const q = new URLSearchParams(location.search);
  const PAGE = 12;

  /* ---------- 기준 데이터 ---------- */
  const SORTS = { rank: "랭킹순", new: "신상품순", low: "낮은 가격순", high: "높은 가격순", off: "할인율순", review: "리뷰 많은순" };
  const BANDS = [
    { label: "10만원 이하", min: 0, max: 100000 }, { label: "10~30만원", min: 100000, max: 300000 },
    { label: "30~50만원", min: 300000, max: 500000 }, { label: "50만원 이상", min: 500000, max: 0 },
  ];
  // 상품 컬러를 필터용 계열로 묶는다
  const FAMS = [
    ["블랙", "#1b1b1b", ["블랙"]], ["브라운", "#6b4429", ["브라운", "다크브라운", "탄", "카멜"]], ["베이지", "#d9c9a8", ["베이지", "크림", "아이보리"]],
    ["화이트", "#f6f6f4", ["화이트"]], ["그레이", "#8f8f8f", ["그레이", "차콜", "실버"]], ["네이비", "#1f2a44", ["네이비", "인디고"]],
    ["버건디", "#5a1f24", ["버건디"]], ["그린", "#2f4a3a", ["그린"]], ["골드", "#c9a24a", ["골드"]],
  ];
  const famOf = c => (FAMS.find(f => f[2].includes(c)) || ["기타"])[0];
  const INFO = {
    "전체": ["ALL ITEMS", "SHOP", "가방부터 주얼리까지, 전 상품 무료배송"],
    "가방": ["BAGS", "가방", "매일 드는 가방부터 여행 가방까지"],
    "신발": ["SHOES", "신발", "스니커즈부터 부츠까지"],
    "의류": ["APPAREL", "의류", "코트 · 니트 · 셔츠 · 팬츠"],
    "시계·주얼리": ["WATCH & JEWELRY", "시계·주얼리", "손목과 귀에 더하는 포인트"],
    "액세서리": ["ACCESSORIES", "액세서리", "지갑 · 머플러 · 선글라스 · 벨트"],
  };
  const avgOf = p => (4.4 + (p.reviews % 6) / 10).toFixed(1);

  /* ---------- 상태 (주소의 쿼리와 맞춘다) ---------- */
  const state = {
    cat: CATS.includes(q.get("cat")) ? q.get("cat") : "전체", type: q.get("type") || "",
    sort: SORTS[q.get("sort")] ? q.get("sort") : q.get("deal") ? "off" : "rank",
    q: (q.get("q") || "").trim(), deal: !!q.get("deal"), wish: !!q.get("wish"), isNew: !!q.get("new"),
    min: +q.get("min") || 0, max: +q.get("max") || 0,
    colors: new Set((q.get("color") || "").split(",").filter(Boolean)),
    view: localStorage.getItem("kl_view") === "list" ? "list" : "grid", shown: PAGE,
  };
  const mode = q.get("sort") === "rank" ? "rank" : q.get("sort") === "new" ? "new" : "";   // 헤더 문구용
  if (state.type && state.cat === "전체") state.cat = (P.find(p => p.type === state.type) || {}).cat || "전체";

  // skip: 필터 시트에서 "이 조건을 뺀 결과"를 셀 때 쓴다
  const match = (p, skip = "") => {
    const kw = state.q.toLowerCase();
    return (state.cat === "전체" || p.cat === state.cat) && (!state.type || p.type === state.type) &&
      (skip === "deal" || !state.deal || p.off) && (skip === "new" || !state.isNew || p.isNew) && (!state.wish || wish.has(p.id)) &&
      (skip === "band" || (p.price >= state.min && (!state.max || p.price < state.max))) &&
      (skip === "color" || !state.colors.size || state.colors.has(famOf(p.color))) &&
      (!kw || `${p.name} ${p.en} ${p.type} ${p.typeKr} ${p.cat} ${p.color}`.toLowerCase().includes(kw));
  };
  const BY = { rank: (a, b) => a.rank - b.rank, new: (a, b) => b.isNew - a.isNew || a.rank - b.rank, low: (a, b) => a.price - b.price, high: (a, b) => b.price - a.price, off: (a, b) => b.off - a.off || a.rank - b.rank, review: (a, b) => b.reviews - a.reviews };
  const bandIdx = () => BANDS.findIndex(b => b.min === state.min && b.max === state.max);
  const nFilters = () => (state.min || state.max ? 1 : 0) + state.colors.size + (state.isNew ? 1 : 0) + (state.deal ? 1 : 0);

  /* ---------- 뼈대 ---------- */
  $("main").innerHTML = `
    <div class="shop-hero" id="hero"></div>
    <div class="shop-cats"><div class="chips" role="tablist" aria-label="카테고리">${["전체", ...CATS].map(c => `<button class="chip" role="tab" data-cat="${c}">${c}</button>`).join("")}</div>
      <div class="chips sub" id="types" aria-label="종류"></div></div>
    <div class="shop-bar">
      <button class="fbtn" id="openFilter" aria-haspopup="dialog"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>필터<b id="fN"></b></button>
      <span id="cnt" aria-live="polite"></span>
      <div class="views" role="group" aria-label="보기 방식">
        <button data-view="grid" aria-label="격자로 보기">${I.grid}</button>
        <button data-view="list" aria-label="목록으로 보기"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 6.5h16M4 12h16M4 17.5h16"/></svg></button></div>
      <label><span class="sr">정렬</span><select id="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select></label>
    </div>
    <div class="tags" id="tags"></div>
    <div class="grid" id="grid"></div>
    <div class="more-wrap" id="more"></div>
    <div id="recent"></div>`;

  const grid = $("#grid"), sortEl = $("#sort"), cnt = $("#cnt"), dim = $(".dim");
  sortEl.value = state.sort;

  /* ---------- 카드 ---------- */
  const card = (p, i) => `<a class="card" href="${href(p)}">
      <div class="thumb">${state.sort === "rank" && i < 3 ? `<span class="rank-no r${i + 1}">${i + 1}</span>` : p.off ? `<span class="flag deal-f">${p.off}%</span>` : p.isNew ? '<span class="flag">NEW</span>' : ""}
        <img src="${p.img}" alt="${esc(p.name)}" loading="lazy" width="400" height="400">
        <button class="qadd" data-quick="${p.id}" aria-label="${esc(p.name)} 바로 담기">${I.bag}</button>${heartHtml(p)}</div>
      <div class="info"><div class="brand">${esc(p.en)}</div><div class="pname">${esc(p.name)}</div>${priceHtml(p)}
        <div class="meta"><span class="rt">★ ${avgOf(p)}</span> (${p.reviews}) · <i class="sw" style="background:${p.hex}"></i>${esc(p.color)}</div>
        <p class="desc">${esc(p.desc)}</p></div></a>`;
  const ad = `<a class="grid-ad" href="shop.html?sort=new"><img src="assets/mock/edit-01.webp" alt="" loading="lazy">
      <span class="tx"><small>WINTER ESSENTIALS</small><b>이번 시즌 기본 아이템</b><em>신상품 모아보기 →</em></span></a>`;

  /* ---------- 그리기 ---------- */
  function draw(keepShown) {
    if (!keepShown) state.shown = PAGE;
    const list = P.filter(p => match(p)).sort(BY[state.sort]);
    const show = list.slice(0, state.shown);

    // 헤더
    const info = state.wish ? ["WISHLIST", "찜한 상품", "하트를 누른 상품을 모아봤어요"]
      : state.q ? ["SEARCH", `'${state.q}'`, "검색 결과"]
      : state.deal ? ["HOT DEAL", "이번 주 핫딜", "수량 한정 · 품절 시 종료"]
      : state.type ? [state.type.toUpperCase(), (P.find(p => p.type === state.type) || {}).typeKr || state.type, `${state.cat} 카테고리`]
      : state.cat === "전체" && mode === "rank" ? ["RANKING", "실시간 랭킹", "지금 가장 많이 찾는 상품"]
      : state.cat === "전체" && mode === "new" ? ["NEW ARRIVALS", "신상품", "새로 들어온 상품"]
      : INFO[state.cat];
    const lead = list[0];
    const plain = state.cat === "전체" && !state.wish && !state.q && !state.deal && !mode;
    const hero = $("#hero");
    hero.className = `shop-hero${plain ? " photo" : ""}`;
    hero.style.background = plain || !lead ? "" : lead.bg;
    hero.innerHTML = `<span class="tx"><small>${esc(info[0])}</small><h1>${esc(info[1])}</h1><p>${esc(info[2])}</p></span>
      ${plain ? '<img src="assets/mock/edit-03.webp" alt="">' : lead ? `<img src="${lead.img}" alt="">` : ""}`;

    // 카테고리 · 종류 칩
    $$("[data-cat]").forEach(b => { const on = b.dataset.cat === state.cat; b.classList.toggle("on", on); b.setAttribute("aria-selected", on); });
    const types = state.cat === "전체" ? [] : [...new Map(P.filter(p => p.cat === state.cat).map(p => [p.type, p.typeKr])).entries()];
    $("#types").innerHTML = types.length ? [["", "전체"], ...types].map(([t, kr]) => `<button class="chip${t === state.type ? " on" : ""}" data-type="${t}" aria-pressed="${t === state.type}">${esc(kr)}</button>`).join("") : "";
    $("#types").hidden = !types.length;

    // 적용된 조건 태그
    const tags = [];
    if (state.q) tags.push(["q", `검색: ${state.q}`]);
    if (state.deal) tags.push(["deal", "핫딜"]);
    if (state.isNew) tags.push(["new", "신상품"]);
    if (state.wish) tags.push(["wish", "찜한 상품"]);
    if (bandIdx() >= 0) tags.push(["band", BANDS[bandIdx()].label]); else if (state.min || state.max) tags.push(["band", "가격대 지정"]);
    state.colors.forEach(c => tags.push([`color:${c}`, c]));
    $("#tags").innerHTML = tags.length ? tags.map(([k, t]) => `<button data-untag="${esc(k)}" aria-label="${esc(t)} 조건 해제">${esc(t)}<span aria-hidden="true">×</span></button>`).join("") + '<button class="clr" data-untag="all">전체 해제</button>' : "";

    // 목록
    cnt.textContent = `${list.length}개 상품`;
    $("#fN").textContent = nFilters() || "";
    grid.className = `grid${state.view === "list" ? " list" : ""}`;
    $$("[data-view]").forEach(b => { b.classList.toggle("on", b.dataset.view === state.view); b.setAttribute("aria-pressed", b.dataset.view === state.view); });
    const cards = show.map(card);
    if (state.view === "grid" && show.length > 6 && !state.q && !state.wish) cards.splice(6, 0, ad);
    grid.innerHTML = list.length ? cards.join("") : `<div class="empty"><b>조건에 맞는 상품이 없어요</b>필터를 줄이거나 다른 검색어로 찾아보세요.
      <div class="sugg">${["가방", "로퍼", "니트", "블랙", "골드"].map(k => `<a href="search.html?q=${k}">${k}</a>`).join("")}</div>
      <button class="btn-line" data-untag="all">조건 초기화</button></div>`;

    // 더 보기
    $("#more").innerHTML = list.length > PAGE ? `<div class="prog"><i style="width:${Math.round(show.length / list.length * 100)}%"></i></div>
      <p>${show.length} / ${list.length}개 보는 중</p>${show.length < list.length ? `<button class="btn-line" id="moreBtn">상품 더 보기</button>` : ""}` : "";

    syncUrl(); syncTabs(); syncSheet();
  }

  // 주소를 현재 조건과 맞춰 둔다 (새로고침·공유 시 같은 화면)
  function syncUrl() {
    const u = new URLSearchParams();
    if (state.cat !== "전체" && !state.type) u.set("cat", state.cat);
    if (state.type) u.set("type", state.type);
    if (state.q) u.set("q", state.q);
    if (state.deal) u.set("deal", "1");
    if (state.wish) u.set("wish", "1");
    if (state.isNew) u.set("new", "1");
    if (state.min) u.set("min", state.min);
    if (state.max) u.set("max", state.max);
    if (state.colors.size) u.set("color", [...state.colors].join(","));
    if (state.sort !== (state.deal ? "off" : "rank") || mode) u.set("sort", state.sort);
    const s = u.toString();
    history.replaceState(null, "", s ? `shop.html?${s}` : "shop.html");
  }
  // 상단 탭 강조를 현재 카테고리에 맞춘다
  function syncTabs() {
    const want = state.cat !== "전체" ? `shop.html?cat=${state.cat}` : state.deal ? "shop.html?deal=1" : mode ? `shop.html?sort=${mode}` : "shop.html";
    $$(".tabs a").forEach(a => { const on = a.getAttribute("href") === want; a.classList.toggle("on", on); on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
  }

  /* ---------- 필터 시트 · 바로 담기 시트 ---------- */
  document.body.insertAdjacentHTML("beforeend", `<div class="sheet fsheet" role="dialog" aria-modal="true" aria-label="필터">
    <header><b>필터</b><button class="icon-btn" data-fclose aria-label="필터 닫기">${I.close}</button></header>
    <div class="fbody">
      <h4>가격대</h4><div class="fopts">${BANDS.map((b, i) => `<button data-fband="${i}">${b.label}<small></small></button>`).join("")}</div>
      <h4>컬러</h4><div class="fopts colors-f">${FAMS.map(([n, hx]) => `<button data-fcolor="${n}"><i style="background:${hx}"></i>${n}<small></small></button>`).join("")}</div>
      <h4>혜택</h4><div class="fopts"><button data-fflag="deal">핫딜만 보기<small></small></button><button data-fflag="new">신상품만 보기<small></small></button></div>
    </div>
    <div class="acts"><button data-freset>초기화</button><button class="pri" data-fclose id="fApply"></button></div></div>
    <div class="sheet qsheet" role="dialog" aria-modal="true" aria-label="바로 담기"></div>`);
  const fsheet = $(".fsheet"), qsheet = $(".qsheet");
  let opener = null;
  const openSheet = (sh, from) => { opener = from; sh.classList.add("show"); dim.classList.add("show"); const f = $("button, a", sh); if (f) f.focus(); };
  const closeSheets = () => { [fsheet, qsheet].forEach(s => s.classList.remove("show")); if (!$(".drawer.show")) dim.classList.remove("show"); if (opener) { opener.focus(); opener = null; } };
  document.addEventListener("dim-click", closeSheets);

  function syncSheet() {
    const n = skip => P.filter(p => match(p, skip));
    $$("[data-fband]").forEach(b => { const d = BANDS[+b.dataset.fband], on = bandIdx() === +b.dataset.fband;
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
      $("small", b).textContent = n("band").filter(p => p.price >= d.min && (!d.max || p.price < d.max)).length; });
    $$("[data-fcolor]").forEach(b => { const c = b.dataset.fcolor, on = state.colors.has(c), k = n("color").filter(p => famOf(p.color) === c).length;
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); b.disabled = !k && !on; $("small", b).textContent = k; });
    $$("[data-fflag]").forEach(b => { const key = b.dataset.fflag, on = key === "deal" ? state.deal : state.isNew;
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
      $("small", b).textContent = n(key).filter(p => key === "deal" ? p.off : p.isNew).length; });
    $("#fApply").textContent = `${P.filter(p => match(p)).length}개 상품 보기`;
  }
  fsheet.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-fclose")) return closeSheets();
    if (b.hasAttribute("data-freset")) { state.min = state.max = 0; state.colors.clear(); state.deal = state.isNew = false; }
    else if (b.dataset.fband) { const d = BANDS[+b.dataset.fband], on = bandIdx() === +b.dataset.fband; state.min = on ? 0 : d.min; state.max = on ? 0 : d.max; }
    else if (b.dataset.fcolor) { state.colors.has(b.dataset.fcolor) ? state.colors.delete(b.dataset.fcolor) : state.colors.add(b.dataset.fcolor); }
    else if (b.dataset.fflag === "deal") state.deal = !state.deal;
    else if (b.dataset.fflag === "new") state.isNew = !state.isNew;
    draw();
  });

  let pick = null, pickSize = null;
  function quick(p, from) {
    const OPT = { "신발": [230, 240, 250, 260, 270, 280], "의류": ["S", "M", "L", "XL"] }[p.cat];
    const sizes = OPT || ["FREE"], sold = OPT ? sizes[p.rank % sizes.length] : null;   // 상세 페이지와 같은 샘플 품절 규칙
    pick = p; pickSize = OPT ? null : "FREE";
    qsheet.innerHTML = `<header><b>바로 담기</b><button class="icon-btn" data-qclose aria-label="닫기">${I.close}</button></header>
      <div class="qrow"><span class="thumb"><img src="${p.img}" alt=""></span><span><span class="brand">${esc(p.en)}</span><span class="pname">${esc(p.name)}</span>${priceHtml(p)}</span></div>
      <h4>${p.cat === "신발" ? "사이즈 (mm)" : OPT ? "사이즈" : "옵션"}</h4>
      <div class="sizes" role="radiogroup" aria-label="옵션">${sizes.map(s => `<button role="radio" aria-checked="${!OPT}" class="${OPT ? "" : "on"}" data-qsize="${s}" ${s === sold ? "disabled" : ""}>${s}</button>`).join("")}</div>
      <div class="acts"><a href="${href(p)}">상세 보기</a><button class="pri" data-qadd>장바구니 담기</button></div>`;
    openSheet(qsheet, from);
  }
  qsheet.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-qclose")) return closeSheets();
    if (b.dataset.qsize) { pickSize = b.dataset.qsize; $$("[data-qsize]", qsheet).forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); }); return; }
    if (b.hasAttribute("data-qadd")) { if (!pickSize) return toast("사이즈를 선택해 주세요"); cart.add(pick.id, String(pickSize)); closeSheets(); toast("장바구니에 담았어요"); }
  });

  /* ---------- 이벤트 ---------- */
  $("main").addEventListener("click", e => {
    const t = e.target;
    const qb = t.closest("[data-quick]");
    if (qb) { e.preventDefault(); return quick(byId(qb.dataset.quick), qb); }
    const cb = t.closest("[data-cat]"); if (cb) { state.cat = cb.dataset.cat; state.type = ""; return draw(); }
    const tb = t.closest("[data-type]"); if (tb) { state.type = tb.dataset.type; return draw(); }
    const vb = t.closest("[data-view]"); if (vb) { state.view = vb.dataset.view; localStorage.setItem("kl_view", state.view); return draw(true); }
    const ub = t.closest("[data-untag]");
    if (ub) { const k = ub.dataset.untag;
      if (k === "all") { state.q = ""; state.deal = state.isNew = state.wish = false; state.min = state.max = 0; state.colors.clear(); state.type = ""; }
      else if (k === "q") state.q = ""; else if (k === "deal") state.deal = false; else if (k === "new") state.isNew = false; else if (k === "wish") state.wish = false;
      else if (k === "band") state.min = state.max = 0; else if (k.startsWith("color:")) state.colors.delete(k.slice(6));
      const sq = $("#q"); if (sq && !state.q) sq.value = "";
      return draw(); }
    if (t.closest("#moreBtn")) { const from = state.shown; state.shown += PAGE; draw(true);
      const next = $$("a.card", grid)[from]; if (next) next.focus({ preventScroll: true }); return; }
    if (t.closest("#openFilter")) openSheet(fsheet, $("#openFilter"));
  });
  sortEl.addEventListener("change", () => { state.sort = sortEl.value; draw(); });

  /* 최근 본 상품 */
  const seen = recent.all().slice(0, 8);
  if (seen.length) $("#recent").innerHTML = `<div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>최근 본 상품</h2></div></div>
    <div class="hscroll">${seen.map(x => `<a class="rank-card mini" href="${href(x)}"><div class="thumb"><img src="${x.img}" alt="${esc(x.name)}" loading="lazy">${heartHtml(x)}</div>
      <div class="brand">${esc(x.en)}</div><div class="pname">${esc(x.name)}</div>${priceHtml(x)}</a>`).join("")}</div></section>`;

  // 도구 막대가 헤더 바로 아래에 붙도록 헤더 높이를 알려 준다
  const hd = $(".hd"), setTop = () => document.documentElement.style.setProperty("--hd", hd.offsetHeight + "px");
  setTop(); addEventListener("resize", setTop);

  draw();
})();
