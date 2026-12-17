/* MY: 프로필 · 등급 · 주문 현황 · 최근 주문 · 쿠폰 · 찜/최근 본 상품 · 메뉴
   LIVE(쇼핑몰 서버 연결됨)면 실제 회원 · 주문 · 쿠폰 · 적립금, 아니면 시안(수치와 상태는 샘플) */
(() => {
  const { $, $$, won, esc, byId, I, cart, wish, recent, toast, user, priceHtml, heartHtml, href } = KL;
  const main = $("main");
  const LIVE = !!(window.SHOP && SHOP.on);
  const two = n => String(n).padStart(2, "0");
  const day = iso => { const d = new Date(iso); return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`; };
  const STEPS = ["결제완료", "상품준비", "배송중", "배송완료"];

  if (LIVE) {
    (async () => {
      const me = await SHOP.me();
      if (!me) return location.replace("login.html?next=my.html");
      const [{ data: rows }, coupons] = await Promise.all([
        SHOP.sb.from("orders").select("*").eq("user_id", me.id).not("status", "in", "(pending,failed)").order("created_at", { ascending: false }).limit(30),
        SHOP.coupons(),
      ]);
      const orders = (rows || []).map(o => ({ no: o.id, at: o.paid_at || o.created_at, total: o.total, qty: o.items.reduce((a, i) => a + i.qty, 0),
        items: o.items, pay: o.pay_method || "", status: o.status, carrier: o.carrier, tracking: o.tracking_no }));
      render({ name: me.name, email: SHOP.mask(me.email), points: me.points, coupons, orders });
    })().catch(e => { console.error(e); toast("정보를 불러오지 못했어요"); });
    return;
  }

  // 시안: 결제 페이지가 이 브라우저에 남긴 요약(상품 · 금액 · 일시)만 쓴다. 이름 · 주소는 들어 있지 않다.
  const u = user.get();
  if (!u) { location.replace("login.html?next=my.html"); return; }
  let demo = [];
  try { demo = (JSON.parse(localStorage.getItem("kl_orders")) || []).filter(o => o && Array.isArray(o.items) && o.items.every(i => byId(i.id))); } catch {}
  demo.forEach((o, n) => { o.step = n === 0 ? 0 : n === 1 ? 2 : 3; });              // 샘플: 최근 주문일수록 앞 단계
  render({ name: u.name, email: u.email, points: 10000, coupons: null, orders: demo });

  function render({ name, email, points, coupons, orders }) {
    const stepOf = o => LIVE ? SHOP.STEP[o.status] : o.step;
    const live = orders.filter(o => !LIVE || o.status !== "cancelled");
    const counts = STEPS.map((_, s) => live.filter(o => stepOf(o) === s).length);
    const cancelled = LIVE ? orders.filter(o => o.status === "cancelled").length : 0;

    // 등급: 누적 구매 금액(취소 제외)
    const spent = live.reduce((a, o) => a + (o.total || 0), 0);
    const GRADES = [["WELCOME", 0], ["SILVER", 300000], ["GOLD", 1000000]];
    const gi = GRADES.reduce((a, g, i) => spent >= g[1] ? i : a, 0), nextG = GRADES[gi + 1];
    const pct = nextG ? Math.min(100, Math.round((spent - GRADES[gi][1]) / (nextG[1] - GRADES[gi][1]) * 100)) : 100;

    const wished = wish.all().map(byId).filter(Boolean), seen = recent.all().slice(0, 8);
    const mini = x => `<a class="rank-card mini" href="${href(x)}"><div class="thumb"><img src="${x.img}" alt="${esc(x.name)}" loading="lazy">${heartHtml(x)}</div>
        <div class="brand">${esc(x.en)}</div><div class="pname">${esc(x.name)}</div>${priceHtml(x)}</a>`;
    const group = (title, rows) => `<section class="my-group"><h3>${title}</h3><ul class="my-menu">${rows.map(([t, to, val]) =>
        `<li><a href="${to || "#"}"${to ? "" : ` data-soon="${t}"`}>${t}<span>${val || ""} ›</span></a></li>`).join("")}</ul></section>`;
    const label = o => LIVE ? SHOP.STATUS[o.status] : STEPS[o.step];

    const orderCard = (o, n) => { const first = o.items[0], p = byId(first.id), s = stepOf(o);
      return `<li class="ord"><div class="ord-hd"><span><b>${day(o.at)}</b> · ${esc(o.no)}</span><em class="st s${s ?? 0}">${label(o)}</em></div>
        <details><summary><span class="thumb">${p ? `<img src="${p.img}" alt="">` : ""}</span>
            <span class="tx"><span class="pname">${esc(first.name || p?.name || "")}${o.items.length > 1 ? ` 외 ${o.items.length - 1}건` : ""}</span><span class="meta">${o.qty}개${o.pay ? ` · ${esc(o.pay)}` : ""}</span><b>${won(o.total)}</b></span></summary>
          <ul class="ord-items">${o.items.map(i => { const q = byId(i.id); return `<li>${q ? `<a href="${href(q)}">${esc(q.name)}</a>` : `<span>${esc(i.name)}</span>`}<span>${esc(String(i.size))} · ${i.qty}개</span><b>${won((i.price || q?.price || 0) * i.qty)}</b></li>`; }).join("")}</ul></details>
        <div class="ord-acts">${LIVE ? `<a class="btn-sm" href="order.html?id=${encodeURIComponent(o.no)}">${o.tracking ? "배송 조회" : "주문 상세"}</a>` : '<button data-soon="배송 조회">배송 조회</button>'}<button data-rebuy="${n}">다시 담기</button></div></li>`; };

    const couponList = coupons || [{ name: "첫 구매 10% 할인", sub: "전 상품 · 장바구니에서 적용" }, { name: "선물 포장 무료", sub: "주문 시 선물 포장 선택", alt: true }];
    const left = c => c.expires ? `${day(c.expires)}까지${c.min_order ? ` · ${won(c.min_order)} 이상` : ""}` : c.sub;

    document.title = "MY | CLEMENT";
    main.innerHTML = `
      <section class="my-hero">
        <div class="my-top"><span class="ava" aria-hidden="true">${esc(name.slice(0, 1))}</span>
          <div><b>${esc(name)}님</b><span>${esc(email)}</span></div><a class="edit" href="#" data-soon="회원정보 수정">정보 수정</a></div>
        <div class="grade"><div class="g-hd"><em>${GRADES[gi][0]}</em><span>${nextG ? `<b>${won(nextG[1] - spent)}</b> 더 구매하면 ${nextG[0]}` : "최고 등급이에요"}</span></div>
          <div class="bar"><i style="width:${Math.max(4, pct)}%"></i></div>
          <div class="g-ft"><span>누적 구매 ${won(spent)}</span><a href="#" data-soon="등급 혜택">등급 혜택 ›</a></div></div>
        <ul class="my-stats"><li><a href="#coupons"><b>${couponList.length}장</b><span>쿠폰</span></a></li><li><a href="#" data-soon="적립금 내역"><b>${won(points)}</b><span>적립금</span></a></li>
          <li><a href="wish.html"><b>${wished.length}개</b><span>찜</span></a></li><li><a href="cart.html"><b>${cart.count()}개</b><span>장바구니</span></a></li></ul>
      </section>
      <div class="band"></div>

      <section class="sec">
        <div class="sec-hd"><div><h2>주문 · 배송 현황</h2><p>${LIVE ? "최근 주문" : "최근 주문 기준 · 샘플 상태"}</p></div></div>
        <ol class="flow">${STEPS.map((t, i) => `<li class="${counts[i] ? "on" : ""}"><b>${counts[i]}</b><span>${t}</span></li>`).join("")}</ol>
        <div class="flow-sub"><span>취소 <b>${cancelled}</b></span></div>
        ${orders.length ? `<ul class="ords">${orders.slice(0, LIVE ? 10 : 3).map(orderCard).join("")}</ul>`
          : `<div class="my-empty"><b>아직 주문 내역이 없어요</b><p>첫 구매 쿠폰으로 시작해 보세요.</p><a class="btn-dark" href="shop.html">상품 보러 가기</a></div>`}
      </section>
      <div class="band"></div>

      <section class="sec" id="coupons">
        <div class="sec-hd"><div><h2>쿠폰함</h2><p>사용 가능 ${couponList.length}장${LIVE ? "" : " · 샘플"}</p></div></div>
        ${couponList.length ? couponList.map((c, i) => `<a class="coupon${c.alt ? " alt" : ""}" href="cart.html" style="margin:0 0 8px"><span class="l"><small>COUPON</small><b>${esc(c.name)}</b><em>${esc(left(c))}</em></span><span class="r">사용<br>하기</span></a>`).join("")
          : '<p class="help">사용할 수 있는 쿠폰이 없어요.</p>'}
      </section>

      ${wished.length ? `<div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>찜한 상품</h2><p>${wished.length}개</p></div><a class="more" href="wish.html">전체보기</a></div><div class="hscroll">${wished.slice(0, 8).map(mini).join("")}</div></section>` : ""}
      ${seen.length ? `<div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>최근 본 상품</h2></div></div><div class="hscroll">${seen.map(mini).join("")}</div></section>` : ""}
      <div class="band"></div>

      ${group("쇼핑", [["주문 · 배송 조회", LIVE ? "order.html" : "", `${orders.length}건`], ["찜한 상품", "wish.html", `${wished.length}개`], ["장바구니", "cart.html", `${cart.count()}개`]])}
      ${group("고객센터", [["1:1 문의", ""], ["자주 묻는 질문", ""], ["공지사항", ""]])}
      <div class="auth" style="padding-top:20px"><button class="btn-line" id="logout">로그아웃</button>
        ${LIVE ? "" : '<p class="note">디자인 시안입니다. 등급 · 적립금 · 쿠폰 · 배송 상태는 샘플이고, 주문 내역은 이 브라우저에서 결제 화면을 거친 주문만 보여줍니다.</p>'}</div>`;

    main.addEventListener("click", async e => {
      const rb = e.target.closest("[data-rebuy]");
      if (rb) { const o = orders[+rb.dataset.rebuy]; const ok = o.items.filter(i => byId(i.id) && !KL.isSold(byId(i.id), i.size)).filter(i => cart.add(i.id, String(i.size), i.qty)).length;
        toast(ok === o.items.length ? `${ok}종을 장바구니에 다시 담았어요` : ok ? `${ok}종을 담았어요 · 품절·판매 종료 ${o.items.length - ok}종 제외` : "다시 담을 수 있는 상품이 없어요");
        $$(".my-stats b")[3].textContent = `${cart.count()}개`; return; }
      if (e.target.closest("#logout")) { if (LIVE) await SHOP.signOut(); else user.clear(); location.href = "login.html"; }
    });
  }
})();
