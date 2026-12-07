/* 검색: 헤더 검색창에 입력하는 대로 결과 표시 · 최근/인기 검색어 · 연관 검색어 · 분류 · 정렬 · 바로 담기 */
(() => {
  const { P, $, $$, esc, byId, I, cart, recent, toast, priceHtml, heartHtml, href, optSheet, sizesOf } = KL;
  const main = $("main"), input = $("#q"), form = input.closest("form");
  const POPULAR = [["로퍼", 2], ["토트백", 5], ["코트", 0], ["스니커즈", -1], ["니트", 3], ["시계", 0], ["머플러", 4], ["부츠", -2], ["블랙", 1], ["골드", 0]];   // [검색어, 순위 변동] 샘플
  // 일상 표현을 상품 분류로 이어 주는 말 묶음
  const ALIAS = { "운동화": "스니커즈", "구두": "로퍼 더비 힐", "백": "가방", "겨울": "코트 패딩 니트 머플러 부츠 장갑 모자", "선물": "지갑 머플러 팔찌 목걸이 귀걸이", "아우터": "코트 패딩 자켓", "바지": "팬츠", "쥬얼리": "주얼리", "악세사리": "액세서리", "목도리": "머플러", "스카프": "스카프 머플러" };
  const SORTS = { rel: "관련도순", rank: "랭킹순", low: "낮은 가격순", high: "높은 가격순", off: "할인율순" };
  const state = { q: (new URLSearchParams(location.search).get("q") || "").trim(), cat: "전체", sort: "rel" };
  const avgOf = p => (4.4 + (p.reviews % 6) / 10).toFixed(1);

  /* 최근 검색어 (이 브라우저에만 보관) */
  const hist = {
    all: () => { try { return (JSON.parse(localStorage.getItem("kl_searches")) || []).filter(x => typeof x === "string").slice(0, 8); } catch { return []; } },
    save: l => { try { localStorage.setItem("kl_searches", JSON.stringify(l.slice(0, 8))); } catch {} },
    add(q) { if (q.length < 1) return; hist.save([q, ...hist.all().filter(x => x !== q)]); },
  };

  /* 검색: 상품마다 점수를 매겨 관련도순으로 쓴다 */
  function search(raw) {
    const words = raw.toLowerCase().split(/\s+/).filter(Boolean).map(w => [w, ...(ALIAS[w] ? ALIAS[w].split(" ") : [])]);
    if (!words.length) return [];
    const out = [];
    for (const p of P) {
      const f = { name: p.name.toLowerCase(), type: `${p.typeKr} ${p.type} ${p.cat}`.toLowerCase(), en: p.en.toLowerCase(), color: p.color.toLowerCase(), desc: p.desc.toLowerCase() };
      let score = 0, ok = true;
      for (const alts of words) {                       // 단어는 모두 맞아야 하고, 한 단어 안에서는 원래 말이나 묶인 말 중 하나면 된다
        let best = 0;
        for (const w of alts) best = Math.max(best, f.name.includes(w) ? 5 : f.type.includes(w) ? 4 : f.en.includes(w) ? 3 : f.color.includes(w) ? 2 : f.desc.includes(w) ? 1 : 0);
        if (!best) { ok = false; break; }
        score += best;
      }
      if (ok) out.push({ p, score });
    }
    return out;
  }
  const mark = (text, q) => {            // 이름에서 검색어와 처음 겹치는 부분을 강조 (원문을 나눈 뒤 각각 이스케이프)
    const low = text.toLowerCase();
    for (const w of q.toLowerCase().split(/\s+/).filter(Boolean)) {
      const i = low.indexOf(w);
      if (i >= 0) return `${esc(text.slice(0, i))}<mark>${esc(text.slice(i, i + w.length))}</mark>${esc(text.slice(i + w.length))}`;
    }
    return esc(text);
  };
  const card = p => `<a class="card" href="${href(p)}">
      <div class="thumb">${p.off ? `<span class="flag deal-f">${p.off}%</span>` : p.isNew ? '<span class="flag">NEW</span>' : ""}
        <img src="${p.img}" alt="${esc(p.name)}" loading="lazy" width="400" height="400">
        <button class="qadd" data-quick="${p.id}" aria-label="${esc(p.name)} 바로 담기">${I.bag}</button>${heartHtml(p)}</div>
      <div class="info"><div class="brand">${esc(p.en)}</div><div class="pname">${mark(p.name, state.q)}</div>${priceHtml(p)}
        <div class="meta"><span class="rt">★ ${avgOf(p)}</span> (${p.reviews}) · <i class="sw" style="background:${p.hex}"></i>${esc(p.color)}</div></div></a>`;
  const mini = x => `<a class="rank-card mini" href="${href(x)}"><div class="thumb"><img src="${x.img}" alt="${esc(x.name)}" loading="lazy">${heartHtml(x)}</div>
      <div class="brand">${esc(x.en)}</div><div class="pname">${esc(x.name)}</div>${priceHtml(x)}</a>`;
  const kw = (k, cls = "") => `<button class="kw ${cls}" data-kw="${esc(k)}">${esc(k)}</button>`;

  /* ---------- 화면 ---------- */
  function idle() {
    const h = hist.all(), seen = recent.all().slice(0, 8), types = [...new Map(P.map(p => [p.typeKr, p])).values()].slice(0, 12);
    main.innerHTML = `<div class="page-hd"><h1>검색</h1><p>상품 이름, 종류, 컬러로 찾아보세요</p></div>
      <section class="sec sr-sec"><div class="sec-hd"><div><h2>최근 검색어</h2></div>${h.length ? '<button class="more" data-clear>전체 삭제</button>' : ""}</div>
        ${h.length ? `<div class="kws">${h.map(k => `<span class="kw-wrap">${kw(k)}<button class="x" data-del="${esc(k)}" aria-label="${esc(k)} 삭제">×</button></span>`).join("")}</div>` : '<p class="sr-none">최근 검색어가 없어요.</p>'}</section>
      <div class="band"></div>
      <section class="sec sr-sec"><div class="sec-hd"><div><h2>인기 검색어</h2><p>샘플 순위</p></div></div>
        <ol class="pop">${POPULAR.map(([k, d], i) => `<li><button data-kw="${k}"><b>${i + 1}</b><span>${k}</span>${d > 0 ? `<em class="up">▲${d}</em>` : d < 0 ? `<em class="down">▼${-d}</em>` : '<em class="same">–</em>'}</button></li>`).join("")}</ol></section>
      <div class="band"></div>
      <section class="sec sr-sec"><div class="sec-hd"><div><h2>종류로 찾기</h2></div></div>
        <div class="kws">${types.map(p => `<a class="kw" href="shop.html?type=${p.type}">${esc(p.typeKr)}</a>`).join("")}</div></section>
      ${seen.length ? `<div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>최근 본 상품</h2></div></div><div class="hscroll">${seen.map(mini).join("")}</div></section>` : ""}`;
    KL.arrows();
  }

  function results() {
    const found = search(state.q);
    if (!found.length) {
      main.innerHTML = `<div class="page-hd"><h1>'${esc(state.q)}'</h1><p>검색 결과가 없어요</p></div>
        <div class="sr-empty"><b>다른 검색어로 찾아보세요</b><p>띄어쓰기나 철자를 확인하거나, 더 짧은 단어로 검색해 보세요.</p>
          <div class="kws">${POPULAR.slice(0, 6).map(([k]) => kw(k)).join("")}</div></div>
        <div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>지금 인기 있는 상품</h2></div></div><div class="hscroll">${P.slice(0, 8).map(mini).join("")}</div></section>`;
      KL.arrows(); return;
    }
    const cats = ["전체", ...KL.CATS.filter(c => found.some(x => x.p.cat === c))];
    if (!cats.includes(state.cat)) state.cat = "전체";
    const BY = { rel: (a, b) => b.score - a.score || a.p.rank - b.p.rank, rank: (a, b) => a.p.rank - b.p.rank, low: (a, b) => a.p.price - b.p.price, high: (a, b) => b.p.price - a.p.price, off: (a, b) => b.p.off - a.p.off || a.p.rank - b.p.rank };
    const list = found.filter(x => state.cat === "전체" || x.p.cat === state.cat).sort(BY[state.sort]).map(x => x.p);
    const related = [...new Set(found.map(x => x.p.typeKr))].filter(t => !state.q.includes(t)).slice(0, 6);
    main.innerHTML = `<div class="page-hd"><h1>'${esc(state.q)}'</h1><p>검색 결과 ${found.length}개</p></div>
      ${related.length ? `<div class="sr-rel"><span>연관</span><div class="kws">${related.map(t => kw(t)).join("")}</div></div>` : ""}
      <div class="shop-cats"><div class="chips" role="tablist" aria-label="카테고리">${cats.map(c => `<button class="chip${c === state.cat ? " on" : ""}" role="tab" aria-selected="${c === state.cat}" data-cat="${c}">${c} <small>${c === "전체" ? found.length : found.filter(x => x.p.cat === c).length}</small></button>`).join("")}</div></div>
      <div class="shop-bar"><span id="cnt" aria-live="polite">${list.length}개 상품</span>
        <label><span class="sr">정렬</span><select id="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === state.sort ? "selected" : ""}>${v}</option>`).join("")}</select></label></div>
      <div class="grid" id="grid" style="padding-bottom:40px">${list.map(card).join("")}</div>`;
  }

  function draw() {
    document.title = state.q ? `'${state.q}' 검색 | CLEMENT` : "검색 | CLEMENT";
    clearBtn.hidden = !input.value;
    state.q ? results() : idle();
    history.replaceState(null, "", state.q ? `search.html?q=${encodeURIComponent(state.q)}` : "search.html");
  }
  // 검색어를 확정했을 때(엔터 · 추천어 선택)만 최근 검색어에 남긴다
  function commit(q) { state.q = q.trim(); state.cat = "전체"; state.sort = "rel"; input.value = state.q; hist.add(state.q); draw(); scrollTo(0, 0); }

  /* ---------- 헤더 검색창을 이 페이지의 검색창으로 쓴다 ---------- */
  form.insertAdjacentHTML("beforeend", `<button type="button" class="q-clear" aria-label="검색어 지우기" hidden>×</button>`);
  const clearBtn = $(".q-clear", form);
  let timer = 0;
  input.addEventListener("input", () => { clearTimeout(timer); clearBtn.hidden = !input.value;
    timer = setTimeout(() => { state.q = input.value.trim(); state.cat = "전체"; state.sort = "rel"; draw(); }, 140); });
  form.addEventListener("submit", e => { e.preventDefault(); clearTimeout(timer); commit(input.value); input.blur(); });
  clearBtn.addEventListener("click", () => { input.value = ""; state.q = ""; draw(); input.focus(); });

  main.addEventListener("click", e => {
    const t = e.target;
    const qb = t.closest("[data-quick]");
    if (qb) { e.preventDefault(); const p = byId(qb.dataset.quick);
      if (sizesOf(p).length === 1) { if (cart.add(p.id, "FREE")) toast("장바구니에 담았어요"); return; }
      return optSheet(p, { title: "바로 담기", action: "장바구니 담기", from: qb, done: s => { if (cart.add(p.id, s)) toast("장바구니에 담았어요"); } }); }
    const k = t.closest("[data-kw]"); if (k) return commit(k.dataset.kw);
    const d = t.closest("[data-del]"); if (d) { hist.save(hist.all().filter(x => x !== d.dataset.del)); return draw(); }
    if (t.closest("[data-clear]")) { hist.save([]); return draw(); }
    const c = t.closest("[data-cat]"); if (c) { state.cat = c.dataset.cat; return draw(); }
  });
  main.addEventListener("change", e => { if (e.target.id === "sort") { state.sort = e.target.value; draw(); $("#sort").focus(); } });

  const hd = $(".hd"), setTop = () => document.documentElement.style.setProperty("--hd", hd.offsetHeight + "px");
  setTop(); addEventListener("resize", setTop);
  if (state.q) hist.add(state.q);
  draw();
  if (!state.q && matchMedia("(hover: hover) and (pointer: fine)").matches) input.focus();   // 터치 기기에서는 키보드가 화면을 가리므로 자동 초점을 주지 않는다
})();
