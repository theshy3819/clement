/* 장바구니: 선택 · 옵션 변경 · 쿠폰 · 선물 포장 · 합계 · 추천 */
(() => {
  const { P, $, $$, won, esc, byId, I, cart, wish, toast, priceHtml, heartHtml, href } = KL;
  const main = $("main"), dim = $(".dim");
  const { BONUS, BONUS_PT, COUPON, POINT } = KL.RULES;
  const { sizesOf, isSold, sizeTitle } = KL;
  const key = i => `${i.id}|${i.size}`;
  const soldItem = i => isSold(byId(i.id), i.size);   // 담은 뒤 품절된 옵션은 선택·주문에서 뺀다
  const round10 = n => Math.round(n / 10) * 10;

  // 선택 해제한 상품 · 쿠폰 · 포장 여부는 탭을 닫기 전까지 기억한다
  const mem = { get: (k, d) => { try { return JSON.parse(sessionStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const off = new Set(mem.get("kl_uncheck", []));
  let coupon = mem.get("kl_coupon", false), gift = mem.get("kl_gift", false);
  const remember = () => { mem.set("kl_uncheck", [...off]); mem.set("kl_coupon", coupon); mem.set("kl_gift", gift); };

  const mini = (x, add) => `<a class="rank-card mini" href="${href(x)}"><div class="thumb"><img src="${x.img}" alt="${esc(x.name)}" loading="lazy">
      ${add ? `<button class="qadd solo" data-add="${x.id}" aria-label="${esc(x.name)} 담기">${I.bag}</button>` : heartHtml(x)}</div>
      <div class="brand">${esc(x.en)}</div><div class="pname">${esc(x.name)}</div>${priceHtml(x)}</a>`;
  const row = (title, sub, list, add) => list.length ? `<div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>${title}</h2><p>${sub}</p></div></div>
      <div class="hscroll">${list.map(x => mini(x, add)).join("")}</div></section>` : "";
  const steps = n => `<ol class="steps" aria-label="주문 단계">${["장바구니", "주문 · 결제", "주문 완료"].map((t, i) => `<li class="${i === n ? "on" : ""}"${i === n ? ' aria-current="step"' : ""}><b>${i + 1}</b>${t}</li>`).join("")}</ol>`;

  function draw() {
    const items = cart.items();
    const inCart = new Set(items.map(i => i.id));
    const reco = P.filter(p => !inCart.has(p.id)).slice(0, 8);
    const wished = wish.all().map(byId).filter(p => p && !inCart.has(p.id)).slice(0, 8);
    $(".orderbar")?.remove();
    $(".wrap").classList.toggle("has-buybar", !!items.length);

    if (!items.length) {
      main.innerHTML = `${steps(0)}<div class="ct-empty"><i>${I.bag}</i><b>장바구니가 비어 있어요</b><p>마음에 드는 상품을 담아 보세요.</p>
        <div><a class="btn-dark" href="shop.html">상품 보러 가기</a><a class="btn-line" href="shop.html?deal=1">핫딜 보기</a></div></div>
        ${row("찜한 상품", "하트를 누른 상품", wished, true)}${row("지금 인기 있는 상품", "랭킹 상위 상품", reco, true)}`;
      KL.arrows && KL.arrows();
      return;
    }

    [...off].forEach(k => { if (!items.some(i => key(i) === k)) off.delete(k); });   // 사라진 상품의 선택 기록 정리
    const sel = items.filter(i => !off.has(key(i)) && !soldItem(i));
    const pickable = items.filter(i => !soldItem(i));
    const sum = fn => sel.reduce((a, i) => a + fn(byId(i.id)) * i.qty, 0);
    const goods = sum(p => p.orig || p.price), sub = sum(p => p.price), dealOff = goods - sub;
    const couponOff = coupon ? round10(sub * COUPON) : 0, total = sub - couponOff;
    const bonus = sub >= BONUS, points = round10(total * POINT) + (bonus ? BONUS_PT : 0);
    const nSel = sel.reduce((a, i) => a + i.qty, 0);

    main.innerHTML = `${steps(0)}
      <div class="page-hd"><h1>장바구니</h1><p>${items.reduce((a, i) => a + i.qty, 0)}개 상품을 담았어요</p></div>
      <div class="ct-prog"><p>${bonus ? `<b>${won(BONUS_PT)}</b> 추가 적립 조건을 채웠어요 🎉` : `<b>${won(BONUS - sub)}</b> 더 담으면 ${won(BONUS_PT)} 추가 적립`}</p>
        <div class="bar"><i style="width:${Math.min(100, Math.round(sub / BONUS * 100))}%"></i></div><small>${won(BONUS)} 이상 구매 시 · 샘플 혜택</small></div>

      <div class="ct-tools"><label><input type="checkbox" id="all" ${pickable.length && sel.length === pickable.length ? "checked" : ""}>전체 선택 <span>(${sel.length}/${items.length})</span></label>
        <button data-delsel ${sel.length ? "" : "disabled"}>선택 삭제</button></div>
      <ul class="ct-list">${items.map((i, n) => { const p = byId(i.id), sold = soldItem(i), on = !sold && !off.has(key(i)); return `<li class="${on ? "" : "off"}">
        <input type="checkbox" data-ck="${n}" ${on ? "checked" : ""} ${sold ? "disabled" : ""} aria-label="${esc(p.name)} 선택">
        <a class="thumb" href="${href(p)}">${sold ? '<span class="flag sold">품절</span>' : p.off ? `<span class="flag deal-f">${p.off}%</span>` : ""}<img src="${p.img}" alt="${esc(p.name)}"></a>
        <div class="info"><div class="brand">${esc(p.en)}</div><a class="pname" href="${href(p)}">${esc(p.name)}</a>
          <button class="optbtn" data-opt="${n}" ${sizesOf(p).length > 1 ? "" : "disabled"}>${esc(String(i.size))} · ${esc(p.color)}${sizesOf(p).length > 1 ? "<span>변경</span>" : ""}</button>
          <div class="line"><div class="qty"><button data-q="-1" data-n="${n}" aria-label="수량 줄이기" ${i.qty <= 1 ? "disabled" : ""}>−</button><span aria-live="polite">${i.qty}</span><button data-q="1" data-n="${n}" aria-label="수량 늘리기" ${i.qty >= 9 ? "disabled" : ""}>+</button></div>
            <div class="amt">${p.orig ? `<s>${won(p.orig * i.qty)}</s>` : ""}<b>${won(p.price * i.qty)}</b></div></div>
          <div class="acts"><button data-wish-move="${n}">${wish.has(p.id) ? "찜한 상품" : "찜으로 이동"}</button><button data-del="${n}">삭제</button></div></div>
        <button class="x" data-del="${n}" aria-label="${esc(p.name)} 삭제">${I.close}</button></li>`; }).join("")}</ul>
      <div class="band"></div>

      <section class="sec ct-opts">
        <div class="opt-row"><div><b>쿠폰</b><span>WELCOME 10% · 신규 가입 쿠폰 (샘플)</span></div>
          <button class="tog${coupon ? " on" : ""}" data-coupon aria-pressed="${coupon}">${coupon ? "적용됨" : "적용하기"}</button></div>
        <div class="opt-row"><div><b>선물 포장</b><span>요청 시 무료 · 쇼핑백 동봉</span></div>
          <button class="sw-tog${gift ? " on" : ""}" role="switch" aria-checked="${gift}" data-gift aria-label="선물 포장"><i></i></button></div>
      </section>
      <div class="band"></div>

      <section class="sum" aria-label="결제 금액">
        <h2>결제 금액</h2>
        <div><span>상품 금액 (${nSel}개)</span><span>${won(goods)}</span></div>
        ${dealOff ? `<div><span>핫딜 할인</span><span class="minus">−${won(dealOff)}</span></div>` : ""}
        ${couponOff ? `<div><span>쿠폰 할인</span><span class="minus">−${won(couponOff)}</span></div>` : ""}
        <div><span>배송비</span><span>무료</span></div>
        ${gift ? "<div><span>선물 포장</span><span>무료</span></div>" : ""}
        <div class="tot"><span>총 결제 금액</span><span>${won(total)}</span></div>
        <div class="pt"><span>적립 예정</span><span>${won(points)}${bonus ? " (추가 적립 포함)" : ""}</span></div>
      </section>
      <p class="note">디자인 시안입니다. 실제로 결제되지 않으며 쿠폰·적립 기준은 샘플입니다.</p>
      ${row("함께 담으면 좋은 상품", "아직 담지 않은 인기 상품", reco, true)}${row("찜한 상품", "하트를 누른 상품", wished, true)}`;

    document.body.insertAdjacentHTML("beforeend", `<div class="buybar orderbar"><div class="tt"><small>${nSel}개 선택${dealOff + couponOff ? ` · ${won(dealOff + couponOff)} 할인` : ""}</small><b>${won(total)}</b></div>
      <button class="b buy" id="pay" ${sel.length ? "" : "disabled"}>주문하기</button></div>`);
    KL.arrows && KL.arrows();
  }

  /* ---------- 옵션 시트 (옵션 변경 · 추천 상품 담기 공용) ---------- */
  document.body.insertAdjacentHTML("beforeend", '<div class="sheet qsheet" role="dialog" aria-modal="true" aria-label="옵션 선택"></div>');
  const sheet = $(".qsheet");
  let job = null, opener = null;
  const closeSheet = () => { sheet.classList.remove("show"); if (!$(".drawer.show")) dim.classList.remove("show"); if (opener && document.contains(opener)) opener.focus(); opener = null; };
  document.addEventListener("dim-click", closeSheet);
  function openOpt(p, current, title, action, done, from) {
    job = { p, size: sizesOf(p).length > 1 ? current : "FREE", done }; opener = from;
    sheet.innerHTML = `<header><b>${title}</b><button class="icon-btn" data-qclose aria-label="닫기">${I.close}</button></header>
      <div class="qrow"><span class="thumb"><img src="${p.img}" alt=""></span><span><span class="brand">${esc(p.en)}</span><span class="pname">${esc(p.name)}</span>${priceHtml(p)}</span></div>
      <h4>${esc(sizeTitle(p))}</h4>
      <div class="sizes" role="radiogroup" aria-label="옵션">${sizesOf(p).map(s => { const on = String(s) === String(job.size);
        return `<button role="radio" aria-checked="${on}" class="${on ? "on" : ""}" data-qsize="${esc(s)}" ${isSold(p, s) && !on ? "disabled" : ""}>${esc(s)}</button>`; }).join("")}</div>
      <div class="acts"><button data-qclose>취소</button><button class="pri" data-qdone>${action}</button></div>`;
    sheet.classList.add("show"); dim.classList.add("show"); $("button", sheet).focus();
  }
  sheet.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-qclose")) return closeSheet();
    if (b.dataset.qsize) { job.size = b.dataset.qsize; $$("[data-qsize]", sheet).forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); }); return; }
    if (b.hasAttribute("data-qdone")) { if (!job.size) return toast("사이즈를 선택해 주세요"); const j = job; closeSheet(); j.done(String(j.size)); }
  });

  /* ---------- 이벤트 ---------- */
  main.addEventListener("click", e => {
    const t = e.target, items = cart.items();
    const add = t.closest("[data-add]");
    if (add) { e.preventDefault(); const p = byId(add.dataset.add);
      return openOpt(p, null, "장바구니 담기", "담기", s => { if (!cart.add(p.id, s)) return; draw(); toast("장바구니에 담았어요"); }, add); }
    const qb = t.closest(".ct-list [data-q]");
    if (qb) { const it = items[+qb.dataset.n]; it.qty = Math.max(1, Math.min(9, it.qty + +qb.dataset.q)); cart.save(items); draw();
      const again = $(`.ct-list [data-q="${qb.dataset.q}"][data-n="${qb.dataset.n}"]`); return (again && !again.disabled ? again : $(`.ct-list [data-n="${qb.dataset.n}"]:not(:disabled)`))?.focus(); }
    const db = t.closest("[data-del]");
    if (db) { const [gone] = items.splice(+db.dataset.del, 1); off.delete(key(gone)); cart.save(items); remember(); draw(); return toast("상품을 삭제했어요"); }
    if (t.closest("[data-delsel]")) { const keep = items.filter(i => off.has(key(i))); const n = items.length - keep.length; cart.save(keep); draw(); return toast(`${n}개 상품을 삭제했어요`); }
    const wm = t.closest("[data-wish-move]");
    if (wm) { const [it] = items.splice(+wm.dataset.wishMove, 1); if (!wish.has(it.id)) wish.toggle(it.id); off.delete(key(it)); cart.save(items); remember(); draw(); return toast("찜한 상품으로 옮겼어요"); }
    const ob = t.closest("[data-opt]");
    if (ob) { const n = +ob.dataset.opt, it = items[n], p = byId(it.id);
      return openOpt(p, it.size, "옵션 변경", "변경하기", s => { const cur = cart.items(), me = cur[n]; if (!me || s === String(me.size)) return;
        const dup = cur.find((x, k) => k !== n && x.id === me.id && String(x.size) === s);
        if (dup) { dup.qty = Math.min(9, dup.qty + me.qty); cur.splice(n, 1); } else me.size = s;     // 같은 옵션이 이미 있으면 합친다
        cart.save(cur); draw(); toast("옵션을 변경했어요"); }, ob); }
    if (t.closest("[data-coupon]")) { coupon = !coupon; remember(); draw(); $("[data-coupon]").focus(); return toast(coupon ? "쿠폰을 적용했어요" : "쿠폰 적용을 해제했어요"); }
    if (t.closest("[data-gift]")) { gift = !gift; remember(); draw(); return $("[data-gift]").focus(); }
  });
  main.addEventListener("change", e => {
    const items = cart.items();
    if (e.target.id === "all") { e.target.checked ? off.clear() : items.forEach(i => off.add(key(i))); }   // 품절 항목은 off 와 무관하게 늘 빠진다
    else if (e.target.dataset.ck) { const k = key(items[+e.target.dataset.ck]); e.target.checked ? off.delete(k) : off.add(k); }
    else return;
    const back = e.target.id === "all" ? "#all" : `[data-ck="${e.target.dataset.ck}"]`;
    remember(); draw(); $(back)?.focus();
  });
  document.addEventListener("click", e => { if (e.target.closest("#pay")) { remember(); location.href = "checkout.html"; } });

  draw();
})();
