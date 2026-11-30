/* 장바구니 */
(() => {
  const { $, won, esc, byId, cart, toast, href } = KL;
  const main = $("main");

  function draw() {
    const items = cart.items();
    if (!items.length) {
      main.innerHTML = `<div class="page-hd"><h1>장바구니</h1></div><div class="grid"><div class="empty"><b>장바구니가 비어 있어요</b><a href="shop.html" style="text-decoration:underline">상품 보러 가기</a></div></div>`;
      return;
    }
    const total = items.reduce((a, i) => a + byId(i.id).price * i.qty, 0);
    const saved = items.reduce((a, i) => { const p = byId(i.id); return a + (p.orig ? (p.orig - p.price) * i.qty : 0); }, 0);
    main.innerHTML = `<div class="page-hd"><h1>장바구니</h1><p>${items.reduce((a, i) => a + i.qty, 0)}개 상품</p></div>
      <ul class="cart-list">${items.map((i, n) => { const p = byId(i.id); return `<li>
        <a class="thumb" href="${href(p)}"><img src="${p.img}" alt="${esc(p.name)}"></a>
        <div class="info"><div class="brand">CLEMENT</div><a class="pname" href="${href(p)}">${esc(p.name)}</a><div class="meta">옵션 · ${esc(String(i.size))}</div>
          <div class="row"><div class="qty"><button data-q="-1" data-n="${n}" aria-label="수량 줄이기">−</button><span aria-live="polite">${i.qty}</span><button data-q="1" data-n="${n}" aria-label="수량 늘리기">+</button></div>
            <b class="price">${won(p.price * i.qty)}</b></div>
          <button class="del" data-del="${n}">삭제</button></div></li>`; }).join("")}</ul>
      <div class="sum"><div><span>상품 금액</span><span>${won(total + saved)}</span></div>
        ${saved ? `<div><span>할인</span><span style="color:var(--hot)">−${won(saved)}</span></div>` : ""}
        <div><span>배송비</span><span>무료</span></div>
        <div class="tot"><span>결제 예정 금액</span><span>${won(total)}</span></div>
        <button class="btn-dark" id="pay">${won(total)} 주문하기</button></div>
      <p class="note">데모 사이트입니다. 결제는 연동되어 있지 않으며 주문이 실제로 접수되지 않습니다.</p>`;
  }

  main.addEventListener("click", e => {
    const items = cart.items();
    const qb = e.target.closest("[data-q]"), db = e.target.closest("[data-del]");
    if (qb) { const it = items[+qb.dataset.n]; it.qty = Math.max(1, Math.min(9, it.qty + +qb.dataset.q)); cart.save(items); draw(); }
    else if (db) { items.splice(+db.dataset.del, 1); cart.save(items); draw(); toast("상품을 삭제했어요"); }
    else if (e.target.id === "pay") toast("데모 사이트라 결제는 연동되어 있지 않아요");
  });
  draw();
})();
