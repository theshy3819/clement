/* MY: 프로필 · 등급 · 주문 현황 · 최근 주문 · 쿠폰 · 찜/최근 본 상품 · 메뉴 (시안 — 수치와 상태는 샘플) */
(() => {
  const { $, $$, won, esc, byId, I, cart, wish, recent, toast, user, priceHtml, heartHtml, href } = KL;
  const main = $("main");
  const u = user.get();
  if (!u) { location.replace("login.html?next=my.html"); return; }

  // 주문 내역: 결제 페이지가 이 브라우저에 남긴 요약(상품 · 금액 · 일시)만 쓴다. 이름 · 주소는 들어 있지 않다.
  let orders = [];
  try { orders = (JSON.parse(localStorage.getItem("kl_orders")) || []).filter(o => o && Array.isArray(o.items) && o.items.every(i => byId(i.id))); } catch {}
  const STEPS = ["결제완료", "상품준비", "배송중", "배송완료"];
  const stateOf = n => n === 0 ? 0 : n === 1 ? 2 : 3;                      // 샘플: 최근 주문일수록 앞 단계
  const counts = STEPS.map((_, s) => orders.filter((_, n) => stateOf(n) === s).length);

  // 등급(샘플 기준): 누적 구매 금액으로 계산
  const spent = orders.reduce((a, o) => a + (o.total || 0), 0);
  const GRADES = [["WELCOME", 0], ["SILVER", 300000], ["GOLD", 1000000]];
  const gi = GRADES.reduce((a, g, i) => spent >= g[1] ? i : a, 0), nextG = GRADES[gi + 1];
  const pct = nextG ? Math.min(100, Math.round((spent - GRADES[gi][1]) / (nextG[1] - GRADES[gi][1]) * 100)) : 100;

  const two = n => String(n).padStart(2, "0");
  const day = iso => { const d = new Date(iso); return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`; };
  const wished = wish.all().map(byId).filter(Boolean), seen = recent.all().slice(0, 8);
  const mini = x => `<a class="rank-card mini" href="${href(x)}"><div class="thumb"><img src="${x.img}" alt="${esc(x.name)}" loading="lazy">${heartHtml(x)}</div>
      <div class="brand">${esc(x.en)}</div><div class="pname">${esc(x.name)}</div>${priceHtml(x)}</a>`;
  const group = (title, rows) => `<section class="my-group"><h3>${title}</h3><ul class="my-menu">${rows.map(([t, to, val]) =>
      `<li><a href="${to || "#"}"${to ? "" : ` data-soon="${t}"`}>${t}<span>${val || ""} ›</span></a></li>`).join("")}</ul></section>`;

  const orderCard = (o, n) => { const first = byId(o.items[0].id), s = stateOf(n);
    return `<li class="ord"><div class="ord-hd"><span><b>${day(o.at)}</b> · ${esc(o.no)}</span><em class="st s${s}">${STEPS[s]}</em></div>
      <details><summary><span class="thumb"><img src="${first.img}" alt=""></span>
          <span class="tx"><span class="pname">${esc(first.name)}${o.items.length > 1 ? ` 외 ${o.items.length - 1}건` : ""}</span><span class="meta">${o.qty}개 · ${esc(o.pay || "")}</span><b>${won(o.total)}</b></span></summary>
        <ul class="ord-items">${o.items.map(i => { const p = byId(i.id); return `<li><a href="${href(p)}">${esc(p.name)}</a><span>${esc(String(i.size))} · ${i.qty}개</span><b>${won(p.price * i.qty)}</b></li>`; }).join("")}</ul></details>
      <div class="ord-acts"><button data-soon="배송 조회">배송 조회</button><button data-rebuy="${n}">다시 담기</button><button data-soon="리뷰 작성">리뷰 쓰기</button></div></li>`; };

  document.title = "MY | CLEMENT";
  main.innerHTML = `
    <section class="my-hero">
      <div class="my-top"><span class="ava" aria-hidden="true">${esc(u.name.slice(0, 1))}</span>
        <div><b>${esc(u.name)}님</b><span>${esc(u.email)}</span></div><a class="edit" href="#" data-soon="회원정보 수정">정보 수정</a></div>
      <div class="grade"><div class="g-hd"><em>${GRADES[gi][0]}</em><span>${nextG ? `<b>${won(nextG[1] - spent)}</b> 더 구매하면 ${nextG[0]}` : "최고 등급이에요"}</span></div>
        <div class="bar"><i style="width:${Math.max(4, pct)}%"></i></div>
        <div class="g-ft"><span>누적 구매 ${won(spent)}</span><a href="#" data-soon="등급 혜택">등급 혜택 ›</a></div></div>
      <ul class="my-stats"><li><a href="#coupons"><b>2장</b><span>쿠폰</span></a></li><li><a href="#" data-soon="적립금 내역"><b>${won(10000)}</b><span>적립금</span></a></li>
        <li><a href="wish.html"><b>${wished.length}개</b><span>찜</span></a></li><li><a href="cart.html"><b>${cart.count()}개</b><span>장바구니</span></a></li></ul>
    </section>
    <div class="band"></div>

    <section class="sec">
      <div class="sec-hd"><div><h2>주문 · 배송 현황</h2><p>최근 주문 기준 · 샘플 상태</p></div><a class="more" href="#" data-soon="주문 내역 전체보기">전체보기</a></div>
      <ol class="flow">${STEPS.map((t, i) => `<li class="${counts[i] ? "on" : ""}"><b>${counts[i]}</b><span>${t}</span></li>`).join("")}</ol>
      <div class="flow-sub"><span>취소 <b>0</b></span><span>교환 <b>0</b></span><span>반품 <b>0</b></span></div>
      ${orders.length ? `<ul class="ords">${orders.slice(0, 3).map(orderCard).join("")}</ul>`
        : `<div class="my-empty"><b>아직 주문 내역이 없어요</b><p>첫 구매 쿠폰으로 시작해 보세요.</p><a class="btn-dark" href="shop.html">상품 보러 가기</a></div>`}
    </section>
    <div class="band"></div>

    <section class="sec" id="coupons">
      <div class="sec-hd"><div><h2>쿠폰함</h2><p>사용 가능 2장 · 샘플</p></div></div>
      <a class="coupon" href="cart.html" style="margin:0 0 8px"><span class="l"><small>WELCOME COUPON</small><b>첫 구매 10% 할인</b><em>전 상품 · 장바구니에서 적용</em></span><span class="r">사용<br>하기</span></a>
      <a class="coupon alt" href="cart.html" style="margin:0"><span class="l"><small>GIFT SERVICE</small><b>선물 포장 무료</b><em>주문 시 선물 포장 선택</em></span><span class="r">사용<br>하기</span></a>
    </section>

    ${wished.length ? `<div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>찜한 상품</h2><p>${wished.length}개</p></div><a class="more" href="wish.html">전체보기</a></div><div class="hscroll">${wished.slice(0, 8).map(mini).join("")}</div></section>` : ""}
    ${seen.length ? `<div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>최근 본 상품</h2></div></div><div class="hscroll">${seen.map(mini).join("")}</div></section>` : ""}
    <div class="band"></div>

    ${group("쇼핑", [["주문 · 배송 내역", "", `${orders.length}건`], ["취소 · 교환 · 반품", ""], ["내 리뷰", ""], ["찜한 상품", "wish.html", `${wished.length}개`], ["장바구니", "cart.html", `${cart.count()}개`]])}
    ${group("계정", [["회원정보 수정", ""], ["배송지 관리", ""], ["알림 설정", ""]])}
    ${group("고객센터", [["1:1 문의", ""], ["자주 묻는 질문", ""], ["공지사항", ""]])}
    <div class="auth" style="padding-top:20px"><button class="btn-line" id="logout">로그아웃</button>
      <p class="note">디자인 시안입니다. 등급 · 적립금 · 쿠폰 · 배송 상태는 샘플이고, 주문 내역은 이 브라우저에서 결제 화면을 거친 주문만 보여줍니다.</p></div>`;

  main.addEventListener("click", e => {
    const rb = e.target.closest("[data-rebuy]");
    if (rb) { const o = orders[+rb.dataset.rebuy]; const n = o.items.filter(i => !KL.isSold(byId(i.id), i.size)).filter(i => cart.add(i.id, String(i.size), i.qty)).length;
      toast(n === o.items.length ? `${n}종을 장바구니에 다시 담았어요` : n ? `${n}종을 담았어요 · 품절 ${o.items.length - n}종 제외` : "모두 품절된 상품이에요");
      $$(".my-stats b")[3].textContent = `${cart.count()}개`; return; }
    if (e.target.closest("#logout")) { user.clear(); location.href = "login.html"; }
  });
})();
