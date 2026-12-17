/* 주문 완료
   LIVE: 결제창에서 돌아온 값으로 서버에 결제 승인을 요청하고, 승인된 주문을 보여준다
   시안: 결제 페이지가 이 탭에 잠시 보관한 주문 내용을 보여준다 */
(() => {
  const { P, $, won, esc, byId, I, priceHtml, heartHtml, href, cart } = KL;
  const main = $("main");
  const qs = new URLSearchParams(location.search);
  if (window.SHOP && SHOP.on && qs.get("paymentKey")) return live();
  if (window.SHOP && SHOP.on && qs.get("order")) return location.replace(`order.html?id=${encodeURIComponent(qs.get("order"))}`);   // 완료 화면을 새로고침한 경우

  async function live() {
    const steps = `<ol class="steps" aria-label="주문 단계">${["장바구니", "주문 · 결제", "주문 완료"].map((t, i) => `<li class="${i === 2 ? "on" : "done"}"><b>${i === 2 ? 3 : "✓"}</b>${t}</li>`).join("")}</ol>`;
    main.innerHTML = `${steps}<div class="ct-empty"><b>결제를 확인하고 있어요</b><p>창을 닫지 말고 잠시만 기다려 주세요.</p></div>`;
    let o;
    try {
      o = (await SHOP.fn("payment-confirm", { paymentKey: qs.get("paymentKey"), orderId: qs.get("orderId"), amount: Number(qs.get("amount")) })).order;
    } catch (e) {
      main.innerHTML = `${steps}<div class="ct-empty"><i>${I.bag}</i><b>결제가 완료되지 않았어요</b><p>${esc(e.message)}</p>
        <div><a class="btn-dark" href="checkout.html">다시 주문하기</a><a class="btn-line" href="cart.html">장바구니</a></div></div>`;
      return;
    }
    // 결제된 상품만 장바구니에서 뺀다
    try { const pend = JSON.parse(sessionStorage.getItem("kl_paying") || "null");
      if (pend && pend.orderId === o.id) { const done = new Set(pend.keys); cart.save(cart.items().filter(i => !done.has(`${i.id}|${i.size}`))); sessionStorage.removeItem("kl_paying"); sessionStorage.setItem("kl_uncheck", "[]"); }
    } catch {}
    history.replaceState(null, "", `complete.html?order=${encodeURIComponent(o.id)}`);   // 승인 값이 주소창 · 기록에 남지 않게
    const d = new Date(o.paid_at || o.created_at), two = n => String(n).padStart(2, "0");
    const rowTxt = (k, v) => v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : "";
    const qty = o.items.reduce((a, i) => a + i.qty, 0);
    main.innerHTML = `${steps}
      <section class="order-done">
        <svg class="tick" width="72" height="72" viewBox="0 0 72 72" fill="none" aria-hidden="true"><circle cx="36" cy="36" r="33" stroke="currentColor" stroke-width="3"/><path d="M22 37.5 32 47l19-21" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <h1>주문이 완료되었습니다</h1><p>${esc(o.name)}님, 주문해 주셔서 감사합니다.</p>
        <dl class="ono"><div><dt>주문번호</dt><dd>${esc(o.id)}</dd></div><div><dt>결제일시</dt><dd>${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}</dd></div></dl>
      </section>
      <div class="band"></div>
      <details class="ck-items" open><summary><span>주문 상품</span><b>${o.items.length}종 · ${qty}개</b></summary>
        <ul>${o.items.map(i => { const p = byId(i.id); return `<li>${p ? `<a class="thumb" href="${href(p)}"><img src="${p.img}" alt=""></a>` : ""}
          <div><span class="pname">${esc(i.name)}</span><span class="meta">${esc(String(i.size))} · ${i.qty}개</span></div><b>${won(i.price * i.qty)}</b></li>`; }).join("")}</ul></details>
      <div class="band"></div>
      <section class="sec"><div class="sec-hd"><div><h2>배송 정보</h2></div></div>
        <dl class="kv">${rowTxt("받는 분", o.name)}${rowTxt("연락처", o.phone)}${rowTxt("주소", `${o.zip ? `(${o.zip}) ` : ""}${o.addr1} ${o.addr2}`.trim())}${rowTxt("요청사항", o.memo)}${o.gift ? rowTxt("선물 포장", o.gift_msg ? `신청 · "${o.gift_msg}"` : "신청") : ""}</dl></section>
      <div class="band"></div>
      <section class="sum" aria-label="결제 정보"><h2>결제 정보</h2>
        ${o.pay_method ? `<div><span>결제 수단</span><span>${esc(o.pay_method)}</span></div>` : ""}
        <div><span>상품 금액 (${qty}개)</span><span>${won(o.goods)}</span></div>
        ${o.deal_off ? `<div><span>핫딜 할인</span><span class="minus">−${won(o.deal_off)}</span></div>` : ""}
        ${o.coupon_off ? `<div><span>쿠폰 할인</span><span class="minus">−${won(o.coupon_off)}</span></div>` : ""}
        ${o.point_used ? `<div><span>적립금 사용</span><span class="minus">−${won(o.point_used)}</span></div>` : ""}
        <div><span>배송비</span><span>무료</span></div>
        <div class="tot"><span>총 결제 금액</span><span>${won(o.total)}</span></div>
        ${o.earn ? `<div class="pt"><span>적립 예정 (배송 완료 후)</span><span>${won(o.earn)}</span></div>` : ""}
        ${o.receipt_url ? `<div><span>영수증</span><span><a href="${esc(o.receipt_url)}" target="_blank" rel="noopener">보기 ↗</a></span></div>` : ""}
      </section>
      <div class="done-acts"><a class="btn-dark" href="shop.html">쇼핑 계속하기</a><a class="btn-line" href="order.html?id=${encodeURIComponent(o.id)}">주문 상세 · 배송 조회</a></div>
      <p class="note">주문번호와 연락처로 언제든 주문 · 배송 상태를 조회할 수 있어요.</p>`;
  }

  let o = null;
  try { o = JSON.parse(sessionStorage.getItem("kl_order")); } catch {}
  const steps = `<ol class="steps" aria-label="주문 단계">${["장바구니", "주문 · 결제", "주문 완료"].map((t, i) => `<li class="${i === 2 ? "on" : "done"}"${i === 2 ? ' aria-current="step"' : ""}><b>${i === 2 ? 3 : "✓"}</b>${t}</li>`).join("")}</ol>`;

  if (!o || !Array.isArray(o.items) || !o.items.every(i => byId(i.id))) {
    main.innerHTML = `${steps}<div class="ct-empty"><i>${I.bag}</i><b>확인할 주문이 없어요</b><p>주문을 마치면 이 화면에서 내용을 볼 수 있어요.</p>
      <div><a class="btn-dark" href="shop.html">상품 보러 가기</a><a class="btn-line" href="cart.html">장바구니</a></div></div>`;
    return;
  }

  const d = new Date(o.at), two = n => String(n).padStart(2, "0");
  const when = `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
  const ship = new Date(d); ship.setDate(ship.getDate() + 3);
  const bought = new Set(o.items.map(i => i.id));
  const reco = P.filter(p => !bought.has(p.id)).slice(0, 8);
  const rowTxt = (k, v) => v ? `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>` : "";

  main.innerHTML = `${steps}
    <section class="order-done">
      <svg class="tick" width="72" height="72" viewBox="0 0 72 72" fill="none" aria-hidden="true"><circle cx="36" cy="36" r="33" stroke="currentColor" stroke-width="3"/><path d="M22 37.5 32 47l19-21" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <h1>주문이 완료되었습니다</h1>
      <p>${esc(o.name)}님, 주문해 주셔서 감사합니다.</p>
      <dl class="ono"><div><dt>주문번호</dt><dd>${esc(o.no)}</dd></div><div><dt>주문일시</dt><dd>${when}</dd></div><div><dt>출고 예정</dt><dd>${ship.getMonth() + 1}월 ${ship.getDate()}일까지</dd></div></dl>
    </section>
    <div class="band"></div>

    <details class="ck-items" open><summary><span>주문 상품</span><b>${o.items.length}종 · ${o.qty}개</b></summary>
      <ul>${o.items.map(i => { const p = byId(i.id); return `<li><a class="thumb" href="${href(p)}"><img src="${p.img}" alt=""></a>
        <div><span class="brand">${esc(p.en)}</span><span class="pname">${esc(p.name)}</span><span class="meta">${esc(String(i.size))} · ${esc(p.color)} · ${i.qty}개</span></div>
        <b>${won(p.price * i.qty)}</b></li>`; }).join("")}</ul></details>
    <div class="band"></div>

    <section class="sec"><div class="sec-hd"><div><h2>배송 정보</h2></div></div>
      <dl class="kv">${rowTxt("받는 분", o.name)}${rowTxt("연락처", o.tel)}${rowTxt("주소", o.addr)}${rowTxt("요청사항", o.memo)}${o.gift ? rowTxt("선물 포장", o.giftMsg ? `신청 · "${o.giftMsg}"` : "신청") : ""}</dl>
    </section>
    <div class="band"></div>

    <section class="sum" aria-label="결제 정보">
      <h2>결제 정보</h2>
      <div><span>결제 수단</span><span>${esc(o.pay)}</span></div>
      <div><span>상품 금액 (${o.qty}개)</span><span>${won(o.goods)}</span></div>
      ${o.dealOff ? `<div><span>핫딜 할인</span><span class="minus">−${won(o.dealOff)}</span></div>` : ""}
      ${o.couponOff ? `<div><span>쿠폰 할인</span><span class="minus">−${won(o.couponOff)}</span></div>` : ""}
      ${o.ptOff ? `<div><span>적립금 사용</span><span class="minus">−${won(o.ptOff)}</span></div>` : ""}
      <div><span>배송비</span><span>무료</span></div>
      <div class="tot"><span>총 결제 금액</span><span>${won(o.total)}</span></div>
      <div class="pt"><span>적립 예정</span><span>${won(o.earn)}</span></div>
    </section>
    <div class="done-acts"><a class="btn-dark" href="shop.html">쇼핑 계속하기</a><a class="btn-line" href="my.html">주문 내역 보기</a></div>
    <p class="note">디자인 시안입니다. 실제로 결제되거나 주문이 접수되지 않았고, 이 내용은 탭을 닫으면 사라집니다.</p>
    ${reco.length ? `<div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>이런 상품은 어떠세요</h2><p>지금 인기 있는 상품</p></div></div>
      <div class="hscroll">${reco.map(x => `<a class="rank-card mini" href="${href(x)}"><div class="thumb"><img src="${x.img}" alt="${esc(x.name)}" loading="lazy">${heartHtml(x)}</div>
        <div class="brand">${esc(x.en)}</div><div class="pname">${esc(x.name)}</div>${priceHtml(x)}</a>`).join("")}</div></section>` : ""}`;
})();
