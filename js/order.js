/* 주문 상세 · 배송 조회
   회원: 내 주문은 바로 보인다 / 비회원: 주문번호 + 주문할 때 쓴 연락처로 조회 */
(() => {
  const { $, won, esc, byId, href, toast } = KL;
  const main = $("main");
  const qs = new URLSearchParams(location.search);
  const two = n => String(n).padStart(2, "0");
  const when = iso => { if (!iso) return ""; const d = new Date(iso); return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };
  document.title = "주문 조회 | CLEMENT";

  if (!(window.SHOP && SHOP.on)) {
    main.innerHTML = `<div class="page-hd"><h1>주문 조회</h1><p>주문 조회는 쇼핑몰 오픈 후 이용할 수 있어요.</p></div>`;
    return;
  }

  function form(msg = "") {
    main.innerHTML = `<div class="auth"><div class="auth-top"><h1>주문 조회</h1><p>주문번호와 주문할 때 입력한 연락처로 조회할 수 있어요</p></div>
      <form id="f" novalidate>
        <div class="fld"><label for="oid">주문번호</label><input id="oid" type="text" autocapitalize="characters" placeholder="CL20261214-ABC123" value="${esc(qs.get("id") || "")}" required></div>
        <div class="fld"><label for="tel">연락처</label><input id="tel" type="tel" inputmode="numeric" placeholder="010-0000-0000" required><p class="err" role="alert">${esc(msg)}</p></div>
        <button class="btn-dark big" type="submit">조회하기</button>
      </form>
      <p class="auth-foot">회원이신가요? <a href="login.html?next=my.html">로그인</a>하면 MY에서 모든 주문을 볼 수 있어요.</p></div>`;
    $("#f").addEventListener("submit", async e => {
      e.preventDefault();
      const btn = $("#f [type=submit]"); btn.disabled = true;
      try { show((await SHOP.fn("order-lookup", { orderId: $("#oid").value.trim(), phone: $("#tel").value })).order); }
      catch (err) { $("#f .err").textContent = err.message; }
      finally { btn.disabled = false; }
    });
  }

  function show(o) {
    const STEPS = ["paid", "preparing", "shipped", "delivered"];
    const cur = SHOP.STEP[o.status];
    const qty = o.items.reduce((a, i) => a + i.qty, 0);
    const row = (k, v) => v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : "";
    main.innerHTML = `
      <div class="page-hd"><h1>주문 상세</h1><p>${esc(o.id)} · ${when(o.paid_at || o.created_at)}</p></div>
      <section class="sec">
        ${o.status === "cancelled" ? `<div class="ct-empty" style="padding:20px 0"><b>취소된 주문이에요</b><p>${esc(o.cancel_reason || "")} · ${when(o.cancelled_at)}</p></div>`
          : `<ol class="flow">${STEPS.map((s, i) => `<li class="${i <= cur ? "on" : ""}"><b>${i < cur ? "✓" : i + 1}</b><span>${SHOP.STATUS[s]}</span></li>`).join("")}</ol>`}
        ${o.tracking_no ? `<p style="margin-top:14px">${esc(o.carrier)} <b>${esc(o.tracking_no)}</b> · <a href="${SHOP.trackUrl(o.carrier, o.tracking_no)}" target="_blank" rel="noopener">배송 조회 ↗</a></p>` : ""}
      </section>
      <div class="band"></div>
      <details class="ck-items" open><summary><span>주문 상품</span><b>${o.items.length}종 · ${qty}개</b></summary>
        <ul>${o.items.map(i => { const p = byId(i.id); return `<li>${p ? `<a class="thumb" href="${href(p)}"><img src="${p.img}" alt=""></a>` : ""}
          <div><span class="pname">${esc(i.name)}</span><span class="meta">${esc(String(i.size))} · ${i.qty}개</span></div><b>${won(i.price * i.qty)}</b></li>`; }).join("")}</ul></details>
      <div class="band"></div>
      <section class="sec"><div class="sec-hd"><div><h2>배송 정보</h2></div></div>
        <dl class="kv">${row("받는 분", esc(o.name))}${row("연락처", esc(o.phone))}${row("주소", esc(`${o.zip ? `(${o.zip}) ` : ""}${o.addr1} ${o.addr2}`.trim()))}${row("요청사항", esc(o.memo))}</dl></section>
      <div class="band"></div>
      <section class="sum"><h2>결제 정보</h2>
        ${o.pay_method ? `<div><span>결제 수단</span><span>${esc(o.pay_method)}</span></div>` : ""}
        <div><span>상품 금액</span><span>${won(o.goods)}</span></div>
        ${o.deal_off ? `<div><span>핫딜 할인</span><span class="minus">−${won(o.deal_off)}</span></div>` : ""}
        ${o.coupon_off ? `<div><span>쿠폰 할인</span><span class="minus">−${won(o.coupon_off)}</span></div>` : ""}
        ${o.point_used ? `<div><span>적립금 사용</span><span class="minus">−${won(o.point_used)}</span></div>` : ""}
        <div class="tot"><span>총 결제 금액</span><span>${won(o.total)}</span></div>
        ${o.receipt_url ? `<div><span>영수증</span><span><a href="${esc(o.receipt_url)}" target="_blank" rel="noopener">보기 ↗</a></span></div>` : ""}
      </section>
      <p class="note">주문 취소 · 교환 · 반품은 고객센터로 문의해 주세요.</p>`;
  }

  (async () => {
    const id = qs.get("id");
    if (id && await SHOP.session()) {
      const { data } = await SHOP.sb.from("orders").select("*").eq("id", id).maybeSingle();
      if (data && data.status !== "pending") return show({ ...data, phone: data.phone.replace(/^(\d{3})-?(\d{3,4})-?(\d{4})$/, "$1-****-$3") });
    }
    form();
  })().catch(e => { console.error(e); toast("주문을 불러오지 못했어요"); form(); });
})();
