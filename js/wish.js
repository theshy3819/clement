/* 찜한 상품: 카테고리 · 정렬 · 선택 · 해제(되돌리기) · 장바구니 담기 · 추천 */
(() => {
  const { P, $, $$, won, esc, byId, I, cart, wish, toast, priceHtml, heartHtml, href, optSheet, sizesOf } = KL;
  const main = $("main");
  const SORTS = { recent: "최근 찜한 순", low: "낮은 가격순", high: "높은 가격순", off: "할인율순" };
  const state = { cat: "전체", sort: "recent", picked: new Set() };
  const save = ids => { try { localStorage.setItem("kl_wish", JSON.stringify(ids)); } catch {} };
  const avgOf = p => (4.4 + (p.reviews % 6) / 10).toFixed(1);
  let undo = null, undoT = 0;

  const mini = x => `<a class="rank-card mini" href="${href(x)}"><div class="thumb">${x.off ? `<span class="flag">${x.off}%</span>` : ""}<img src="${x.img}" alt="${esc(x.name)}" loading="lazy">${heartHtml(x)}</div>
      <div class="brand">${esc(x.en)}</div><div class="pname">${esc(x.name)}</div>${priceHtml(x)}</a>`;

  function draw() {
    const ids = wish.all().filter(byId);
    const all = ids.map(byId).reverse();                         // 최근에 찜한 것이 앞으로
    [...state.picked].forEach(id => { if (!ids.includes(id)) state.picked.delete(id); });
    const inCart = new Set(cart.items().map(i => i.id));
    $(".orderbar")?.remove();

    if (!all.length) {
      $(".wrap").classList.remove("has-buybar");
      main.innerHTML = `<div class="page-hd"><h1>찜한 상품</h1><p>마음에 드는 상품을 모아 두는 곳</p></div>
        <div class="ct-empty"><i class="heart-ic">${I.heart}</i><b>아직 찜한 상품이 없어요</b><p>상품의 하트를 누르면 여기에 모입니다.</p>
          <div><a class="btn-dark" href="shop.html">상품 보러 가기</a><a class="btn-line" href="shop.html?sort=rank">추천 상품 보기</a></div></div>
        <div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>지금 인기 있는 상품</h2><p>하트를 눌러 담아 보세요</p></div></div>
          <div class="hscroll">${P.slice(0, 8).map(mini).join("")}</div></section>`;
      KL.arrows(); return;
    }

    const cats = ["전체", ...KL.CATS.filter(c => all.some(p => p.cat === c))];
    if (!cats.includes(state.cat)) state.cat = "전체";
    const BY = { recent: () => 0, low: (a, b) => a.price - b.price, high: (a, b) => b.price - a.price, off: (a, b) => b.off - a.off };
    const list = all.filter(p => state.cat === "전체" || p.cat === state.cat).sort(BY[state.sort]);
    const deals = all.filter(p => p.off), sumAll = all.reduce((a, p) => a + p.price, 0);
    const picked = list.filter(p => state.picked.has(p.id)), sumPick = picked.reduce((a, p) => a + p.price, 0);
    const wishCats = new Set(all.map(p => p.cat));
    const reco = P.filter(p => !ids.includes(p.id) && wishCats.has(p.cat)).slice(0, 8);

    main.innerHTML = `<div class="page-hd"><h1>찜한 상품</h1><p>${all.length}개 · 모두 담으면 ${won(sumAll)}</p></div>
      ${deals.length ? `<a class="wl-alert" href="shop.html?deal=1"><i>${I.fire}</i><span><b>${deals.length}개가 핫딜 중이에요</b>찜한 상품 최대 ${Math.max(...deals.map(p => p.off))}% 할인 · 수량 한정</span><em>›</em></a>` : ""}
      <div class="shop-cats"><div class="chips" role="tablist" aria-label="카테고리">${cats.map(c => `<button class="chip${c === state.cat ? " on" : ""}" role="tab" aria-selected="${c === state.cat}" data-cat="${c}">${c} <small>${c === "전체" ? all.length : all.filter(p => p.cat === c).length}</small></button>`).join("")}</div></div>
      <div class="ct-tools"><label><input type="checkbox" id="all" ${list.length && picked.length === list.length ? "checked" : ""}>전체 선택 <span>(${picked.length}/${list.length})</span></label>
        <div class="wl-right"><button data-delsel ${picked.length ? "" : "disabled"}>선택 해제</button>
          <label><span class="sr">정렬</span><select id="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === state.sort ? "selected" : ""}>${v}</option>`).join("")}</select></label></div></div>
      <div class="grid wl-grid">${list.map(p => `<article class="wl-card${state.picked.has(p.id) ? " on" : ""}">
        <div class="thumb">
          <input type="checkbox" data-pick="${p.id}" ${state.picked.has(p.id) ? "checked" : ""} aria-label="${esc(p.name)} 선택">
          ${p.off ? `<span class="flag">${p.off}%</span>` : p.isNew ? '<span class="flag nw">NEW</span>' : ""}
          <a href="${href(p)}"><img src="${p.img}" alt="${esc(p.name)}" loading="lazy" width="400" height="400"></a>
          <button class="heart on" data-unwish="${p.id}" aria-label="${esc(p.name)} 찜 해제">${I.heart}</button></div>
        <div class="brand">${esc(p.en)}</div><a class="pname" href="${href(p)}">${esc(p.name)}</a>${priceHtml(p)}
        <div class="meta"><span class="rt">★ ${avgOf(p)}</span> (${p.reviews}) · <i class="sw" style="background:${p.hex}"></i>${esc(p.color)}</div>
        <p class="wl-state">${inCart.has(p.id) ? '<span class="in">장바구니에 담겨 있어요</span>' : p.off ? `<span class="hot">핫딜 · 남은 ${p.stock}개</span>` : "&nbsp;"}</p>
        <button class="wl-add" data-add="${p.id}">${I.bag}${inCart.has(p.id) ? "하나 더 담기" : "장바구니 담기"}</button></article>`).join("")}</div>
      ${reco.length ? `<div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>찜한 상품과 비슷한 상품</h2><p>같은 카테고리의 인기 상품</p></div></div><div class="hscroll">${reco.map(mini).join("")}</div></section>` : ""}`;

    $(".wrap").classList.toggle("has-buybar", !!picked.length);
    if (picked.length) document.body.insertAdjacentHTML("beforeend", `<div class="buybar orderbar"><div class="tt"><small>${picked.length}개 선택</small><b>${won(sumPick)}</b></div>
      <button class="b buy" id="addPicked">장바구니 담기</button></div>`);
    KL.arrows();
  }

  /* 찜 해제 + 되돌리기 막대 */
  function remove(idsToDrop) {
    const before = wish.all();
    save(before.filter(id => !idsToDrop.includes(id)));
    idsToDrop.forEach(id => state.picked.delete(id));
    draw();
    clearTimeout(undoT); undo?.remove();
    document.body.insertAdjacentHTML("beforeend", `<div class="undo" role="status"><span>${idsToDrop.length > 1 ? `${idsToDrop.length}개 상품의 ` : ""}찜을 해제했어요</span><button>되돌리기</button></div>`);
    const bar = undo = $(".undo");                       // 이 막대만 가리키는 지역 참조 (곧바로 닫혀도 안전)
    requestAnimationFrame(() => bar.classList.add("show"));
    $("button", bar).addEventListener("click", () => { save(before); clearTimeout(undoT); bar.remove(); undo = null; draw(); toast("찜을 되돌렸어요"); });
    undoT = setTimeout(() => { bar.remove(); if (undo === bar) undo = null; }, 5000);
  }

  // 사이즈가 필요한 상품은 옵션 시트를 차례로 띄워 담는다
  function addMany(products, from) {
    const queue = [...products]; let done = 0;
    const step = () => {
      const p = queue.shift();
      if (!p) { draw(); return done && toast(`${done}개 상품을 장바구니에 담았어요`); }
      if (KL.allSold(p)) { if (products.length === 1) toast("품절된 상품이에요"); return step(); }   // 품절 상품은 건너뛴다
      if (sizesOf(p).length === 1) { if (cart.add(p.id, "FREE")) done++; return step(); }
      optSheet(p, { title: products.length > 1 ? `사이즈 선택 (${products.length - queue.length}/${products.length})` : "장바구니 담기", action: "담기", from,
        done: s => { if (cart.add(p.id, s)) done++; step(); }, cancel: step });
    };
    step();
  }

  main.addEventListener("click", e => {
    const t = e.target;
    const cb = t.closest("[data-cat]"); if (cb) { state.cat = cb.dataset.cat; return draw(); }
    const ub = t.closest("[data-unwish]"); if (ub) return remove([ub.dataset.unwish]);
    if (t.closest("[data-delsel]")) return remove([...state.picked]);
    const ab = t.closest("[data-add]"); if (ab) return addMany([byId(ab.dataset.add)], ab);
  });
  main.addEventListener("change", e => {
    const t = e.target;
    if (t.id === "sort") { state.sort = t.value; draw(); return $("#sort").focus(); }
    if (t.id === "all") { const ids = $$("[data-pick]").map(c => c.dataset.pick); ids.forEach(id => t.checked ? state.picked.add(id) : state.picked.delete(id)); draw(); return $("#all").focus(); }
    if (t.dataset.pick) { t.checked ? state.picked.add(t.dataset.pick) : state.picked.delete(t.dataset.pick); draw(); $(`[data-pick="${t.dataset.pick}"]`)?.focus(); }
  });
  document.addEventListener("click", e => { if (e.target.closest("#addPicked")) { const list = [...state.picked].map(byId).filter(Boolean); state.picked.clear(); addMany(list, null); } });
  document.addEventListener("wish-change", draw);      // 추천 상품의 하트를 눌렀을 때 목록에 바로 반영

  draw();
})();
