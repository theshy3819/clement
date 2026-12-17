/* 공통: 헤더 · 레일 · 푸터 · 하단내비 · 장바구니/찜 저장소 */
(() => {
  const P = window.PRODUCTS.filter(p => !p.hidden);   // 관리자에서 숨긴 상품은 사이트 어디에도 나오지 않는다
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const won = n => n.toLocaleString("ko-KR") + "원";
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const byId = id => P.find(p => p.id === id);

  // 로고: C와 기울어진 L이 겹친 모노그램 + 워드마크
  const MONO = '<svg class="mono" viewBox="0 0 100 104" fill="none" stroke="currentColor" stroke-width="4" aria-hidden="true"><path d="M76 28.6A35 35 0 1 0 76 75.4"/><path d="M58 3 30 97h54"/></svg>';
  const WORD = '<span class="wm" aria-label="CLEMENT">C<svg viewBox="0 0 12 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M8.2 1 2.8 15H12"/></svg>EMENT</span>';
  const CATS = ["가방", "신발", "의류", "시계·주얼리", "액세서리"];

  const I = {
    search: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
    home: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 10.5 12 4l8 6.5V20h-5v-5H9v5H4z"/></svg>',
    grid: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/></svg>',
    bag: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M5 8h14l-1 12H6z"/><path d="M9 8V7a3 3 0 0 1 6 0v1"/></svg>',
    heart: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 20s-7-4.4-7-9.6A3.9 3.9 0 0 1 12 8a3.9 3.9 0 0 1 7 2.4C19 15.6 12 20 12 20z"/></svg>',
    user: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c.8-3.5 3.6-5 7-5s6.2 1.5 7 5"/></svg>',
    close: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    up: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 14 6-6 6 6"/></svg>',
    chat: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 4c-5 0-9 3.1-9 7 0 2.5 1.7 4.7 4.2 5.9L6.5 20l3.7-2.2c.6.1 1.2.2 1.8.2 5 0 9-3.1 9-7s-4-7-9-7z"/></svg>',
    check: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    fire: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-1.8.8-3 1.8-4 .3 1.4 1 2.2 1.9 2.5C10.2 8.5 11 5.5 12 3z"/></svg>',
    trophy: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6"/></svg>',
    spark: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 4l1.8 5.2L19 11l-5.2 1.8L12 18l-1.8-5.2L5 11l5.2-1.8z"/></svg>',
    ruler: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><rect x="3" y="8" width="18" height="8" rx="1.5"/><path d="M7 8v3M11 8v4M15 8v3M19 8v4" transform="translate(-1 0)"/></svg>',
    book: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5V19c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5zM12 6v13.5"/></svg>',
    truck: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 6h11v10H3zM14 10h4l3 3v3h-7z"/><circle cx="7.5" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/></svg>',
    care: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 3s6 6.2 6 11a6 6 0 0 1-12 0c0-4.8 6-11 6-11z"/></svg>',
    tag: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M4 4h7l9 9-7 7-9-9z"/><circle cx="8.5" cy="8.5" r="1.3"/></svg>',
  };
  
  /* ---- 저장소 ---- */
  const store = {
    get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const cart = {
    items: () => store.get("kl_cart", []).filter(i => byId(i.id)),
    count: () => cart.items().reduce((a, i) => a + i.qty, 0),
    // 품절 옵션은 담지 않고 false 를 돌려준다 (부르는 쪽은 false 면 성공 안내를 띄우지 않는다)
    add(id, size, qty = 1) {
      const p = byId(id);
      if (!p || isSold(p, size)) { toast(p && allSold(p) ? "품절된 상품이에요" : "품절된 옵션이에요"); return false; }
      const it = cart.items(); const hit = it.find(i => i.id === id && i.size === size);
      hit ? hit.qty += qty : it.push({ id, size, qty });
      store.set("kl_cart", it); syncBadges(); return true;
    },
    save(it) { store.set("kl_cart", it); syncBadges(); },
  };
  const wish = {
    all: () => store.get("kl_wish", []),
    has: id => wish.all().includes(id),
    toggle(id) { const w = wish.all(); const i = w.indexOf(id); i < 0 ? w.push(id) : w.splice(i, 1); store.set("kl_wish", w); return i < 0; },
  };
  const user = {
    get: () => { const u = store.get("kl_user", null); return u && typeof u.name === "string" && u.name ? u : null; },
    set: u => store.set("kl_user", { name: String(u.name).slice(0, 20), email: String(u.email || "").slice(0, 60) }),
    clear: () => { try { localStorage.removeItem("kl_user"); } catch {} },
  };
  const recent = {
    all: () => store.get("kl_recent", []).map(byId).filter(Boolean),
    push(id) { const r = store.get("kl_recent", []).filter(x => x !== id); r.unshift(id); store.set("kl_recent", r.slice(0, 8)); },
  };

  /* ---- 토스트 ---- */
  let toastT;
  function toast(msg) {
    let t = $(".toast"); if (!t) { t = document.createElement("div"); t.className = "toast"; t.setAttribute("role", "status"); document.body.append(t); }
    t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2200);
  }

  /* ---- 카드 조각 ---- */
  const priceHtml = p => `<div class="price">${p.off ? `<span class="off">${p.off}%</span>` : ""}${won(p.price)}${p.orig ? `<s>${won(p.orig)}</s>` : ""}</div>`;
  const heartHtml = p => `<button class="heart${wish.has(p.id) ? " on" : ""}" data-wish="${p.id}" aria-label="찜하기" aria-pressed="${wish.has(p.id)}">${I.heart}</button>`;
  const href = p => `product.html?id=${p.id}`;
  const gridCard = p => `<a href="${href(p)}">
      <div class="thumb">${allSold(p) ? '<span class="flag sold">SOLD OUT</span>' : p.off ? `<span class="flag deal-f">${p.off}%</span>` : p.isNew ? '<span class="flag">NEW</span>' : ""}
        <img src="${p.img}" alt="${esc(p.name)}" loading="lazy" width="400" height="400">${heartHtml(p)}</div>
      <div class="brand">${esc(p.en)}</div>
      <div class="pname">${esc(p.name)}</div>${priceHtml(p)}
      <div class="meta">${p.color ? `<i class="sw" style="background:${p.hex}"></i>${esc(p.color)} · ` : ""}${p.cat} · 리뷰 ${p.reviews}</div>
    </a>`;

  /* ---- 셸 렌더 ---- */
  const page = document.body.dataset.page || "";
  const q = new URLSearchParams(location.search);
  const TABS = [
    ["홈", "index.html", page === "home"],
    ["SHOP", "shop.html", page === "shop" && !q.get("cat") && !q.get("sort") && !q.get("deal")],
    ["핫딜", "shop.html?deal=1", page === "shop" && q.get("deal"), "hot"],
    ["리뷰", "index.html#review"],
    ["추천", "shop.html?sort=rank", page === "shop" && q.get("sort") === "rank", "dot"],
    ...CATS.map(c => [c, `shop.html?cat=${c}`, q.get("cat") === c]),
    ["신상품", "shop.html?sort=new", q.get("sort") === "new"],
  ];

  function shell() {
    const wrap = $(".wrap");
    wrap.insertAdjacentHTML("afterbegin", `
      <header class="hd">
        <div class="promo"><a class="logo-chip" href="index.html" aria-label="CLEMENT 홈">${MONO}</a>
          <span data-promo></span><a class="btn" data-promo-btn href="signup.html">회원가입</a></div>
        <div class="search">
          <form action="search.html" role="search">${I.search}
            <label class="sr" for="q">상품 검색</label>
            <input id="q" name="q" type="search" placeholder="상품과 카테고리를 검색해보세요." value="${esc(q.get("q") || "")}" autocomplete="off"></form>
          <a class="icon-btn" href="cart.html" aria-label="장바구니">${I.bag}<span class="dot" data-cart></span></a>
          <button class="icon-btn" data-open="drawer" aria-label="메뉴 열기">${I.menu}</button>
        </div>
        <nav class="tabs" aria-label="주요 메뉴">${TABS.map(([t, h, on, kind]) =>
          `<a href="${h}" class="${on ? "on" : kind === "hot" ? "hot" : ""}"${on ? ' aria-current="page"' : ""}>${t}${kind === "dot" ? '<i class="new"></i>' : ""}</a>`).join("")}</nav>
      </header>`);

    wrap.insertAdjacentHTML("beforeend", `
      <footer class="ft">
        <div class="word">${MONO}${WORD}</div><div class="tagline">SELECT SHOP</div>
        <div class="ft-cols">
          <div><h4>SHOP</h4><h5>쇼핑</h5><a href="shop.html">전체 상품</a>${CATS.slice(0, 3).map(c => `<a href="shop.html?cat=${c}">${c}</a>`).join("")}<a href="shop.html?deal=1">핫딜</a></div>
          <div><h4>GUIDE</h4><h5>쇼핑 가이드</h5><a href="index.html#guide">사이즈 가이드</a><a href="index.html#guide">소재 관리법</a><a href="index.html#guide">선물 포장</a><a href="index.html#guide">배송 · 교환</a></div>
          <div><h4>SUPPORT</h4><h5>고객지원</h5><a href="#" data-soon="고객센터">고객센터</a><a href="#" data-soon="공지사항">공지사항</a><a href="#" data-soon="구매후기">구매후기</a><a href="#" data-soon="회원등급">회원등급</a></div>
          <div><h4>CONNECT</h4><h5>소통</h5><a href="#" data-soon="카카오톡 채널">KakaoTalk</a><a href="#" data-soon="인스타그램">Instagram</a><a href="#" data-soon="유튜브">YouTube</a></div>
        </div>
        <div class="biz"><button aria-expanded="false">사업자정보 ▾</button>
          <dl><dt class="sr">사업자정보</dt><dd>상호: (입력 필요) · 대표: (입력 필요)</dd><dd>사업자등록번호: (입력 필요) · 통신판매업신고: (입력 필요)</dd><dd>주소: (입력 필요) · 고객센터: (입력 필요)</dd></dl>
          <div class="links"><a href="#" data-soon="회사소개">회사소개</a>·<a href="#" data-soon="이용약관">이용약관</a>·<a href="#" data-soon="취소/환불 규정">취소/환불</a>·<a href="#" data-soon="개인정보처리방침">개인정보처리방침</a></div>
          <div>© 2026 CLEMENT.${P.some(p => !p.real) ? " 디자인 시안 — 샘플 상품의 가격·사진·리뷰는 가상입니다." : ""}</div></div>
      </footer>`);

    document.body.insertAdjacentHTML("beforeend", `
      <nav class="bnav" aria-label="하단 메뉴">
        <a href="index.html" class="${page === "home" ? "on" : ""}">${I.home}HOME</a>
        <button data-open="drawer">${I.menu.replace(/22/g, "24")}메뉴</button>
        <a href="shop.html" class="${page === "shop" ? "on" : ""}">${I.grid}SHOP</a>
        <a href="cart.html" class="${page === "cart" ? "on" : ""}">${I.bag}장바구니<span class="dot" data-cart></span></a>
        <a href="login.html" data-my class="${["login", "signup", "my"].includes(page) ? "on" : ""}">${I.user}MY</a>
      </nav>
      <div class="fab"><a class="chat" href="#" data-soon="1:1 문의" aria-label="1:1 문의">${I.chat}</a><button class="top" aria-label="맨 위로">${I.up}</button></div>
      <div class="dim"></div>
      <aside class="drawer" aria-label="전체 메뉴" aria-hidden="true">
        <header><strong>${WORD}</strong><button class="icon-btn" data-close aria-label="메뉴 닫기">${I.close}</button></header>
        <h6>CATEGORY</h6><ul>${CATS.map(c => `<li><a href="shop.html?cat=${c}"${q.get("cat") === c ? ' aria-current="page"' : ""}>${c}<span>${P.filter(p => p.cat === c).length}</span></a></li>`).join("")}</ul>
        <h6>TYPE</h6><ul>${[...new Map(P.map(p => [p.type, p])).values()].map(p => `<li><a href="shop.html?type=${p.type}">${p.typeKr}<span>${p.cat}</span></a></li>`).join("")}</ul>
        <h6>MORE</h6><ul><li><a href="shop.html?deal=1">핫딜</a></li><li><a href="shop.html?sort=rank">추천 상품</a></li><li><a href="wish.html">찜한 상품</a></li><li><a href="cart.html">장바구니</a></li></ul>
        <h6>ACCOUNT</h6><ul data-account></ul>
      </aside>`);

    rails();
  }

  function rails() {
    // 상품이 적거나 없을 때도 깨지지 않게: 보여줄 상품이 없으면 그 카드를 뺀다
    const rec = recent.all()[0] || P[0];
    const news = P.filter(p => p.isNew && (!rec || p.id !== rec.id));
    if (!news.length && P.find(p => p !== rec)) news.push(P.find(p => p !== rec));
    const fresh = news[0];
    document.body.insertAdjacentHTML("beforeend", `
      <div class="rail rail-l">
        <div class="card"><div class="id"><span class="logo-chip dark">${MONO}</span><div><strong>클레망</strong><small>CLEMENT select shop</small></div></div>
          <p>가방부터 주얼리까지,<br><b>오래 곁에 두는 것들</b>을 고릅니다.</p></div>
        <div class="card cta"><h4>신규 회원 혜택</h4><small>지금 가입하면 <b>1만원 적립금</b></small>
          <ul class="perk"><li>첫 구매 쿠폰<b>10%</b></li><li>무료배송<b>전 상품</b></li><li>사이즈 교환<b>1회 무료</b></li></ul>
          <a class="btn-dark" data-rail-cta href="signup.html">가입하고 혜택 받기 →</a></div>
      </div>
      <div class="rail rail-r">
        ${rec ? `<div class="card"><h4><i></i>${recent.all().length ? "최근 본 상품" : "추천 상품"}</h4>
          <a href="${href(rec)}"><div class="thumb wide"><img src="${rec.img}" alt="${esc(rec.name)}"></div><div class="t">${esc(rec.name)}</div><div class="s">${won(rec.price)}</div></a>
          <a class="all" href="shop.html?sort=rank">추천 상품 전체보기 →</a></div>` : ""}
        ${fresh ? `<div class="card fresh"><h4>새로 들어온 상품${news.length > 1 ? `<span class="dots" aria-hidden="true">${news.map((_, i) => `<i class="${i ? "" : "on"}"></i>`).join("")}</span>` : ""}</h4>
          <a href="${href(fresh)}" data-fresh><div class="thumb"><img src="${fresh.img}" alt="${esc(fresh.name)}"></div><div class="t">${esc(fresh.name)}</div><div class="s">${fresh.cat} · ${fresh.typeKr}</div></a></div>` : ""}
        <a class="btn-talk" href="#" data-soon="카카오톡 문의"><i>K</i>카카오톡 문의</a>
      </div>`);
    swapFresh(news);
  }

  // 오른쪽 레일 "새로 들어온 상품": 신상품을 몇 초마다 바꿔 보여준다 (마우스를 올리면 멈춤)
  function swapFresh(news) {
    const card = $(".rail-r .fresh");
    if (!card || news.length < 2) return;
    const a = $("[data-fresh]", card);
    const img = $("img", a), t = $(".t", a), s = $(".s", a), dots = $$(".dots i", card);
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let i = 0, hold = false;
    const show = n => {
      i = (n + news.length) % news.length; const p = news[i];
      const put = () => { a.href = href(p); img.src = p.img; img.alt = p.name; t.textContent = p.name; s.textContent = `${p.cat} · ${p.typeKr}`;
        dots.forEach((d, k) => d.classList.toggle("on", k === i)); a.classList.remove("out"); };
      if (calm) return put();
      a.classList.add("out"); setTimeout(put, 250);
    };
    news.slice(1).forEach(p => { new Image().src = p.img; });   // 미리 받아 두어 바뀔 때 깜빡이지 않게
    card.addEventListener("mouseenter", () => hold = true);
    card.addEventListener("mouseleave", () => hold = false);
    card.addEventListener("focusin", () => hold = true);
    card.addEventListener("focusout", () => hold = false);
    setInterval(() => { if (!hold && !document.hidden) show(i + 1); }, 3500);
  }

  // 로그인 여부에 따라 상단 띠 · 메뉴 · 레일 문구를 바꾼다
  function syncUser() {
    const u = user.get(), promo = $("[data-promo]"), btn = $("[data-promo-btn]"), acc = $("[data-account]"), cta = $("[data-rail-cta]");
    if (promo) promo.innerHTML = u ? `<b>${esc(u.name)}</b>님, 반가워요 · 적립금 10,000원` : "신규 가입하고 <b>1만원 적립금</b> 받자!";
    if (btn) { btn.textContent = u ? "MY" : "회원가입"; btn.href = u ? "my.html" : "signup.html"; }
    $$("[data-my]").forEach(a => a.href = u ? "my.html" : "login.html");
    if (acc) acc.innerHTML = u ? '<li><a href="my.html">MY 페이지</a></li><li><a href="#" data-logout>로그아웃</a></li>' : '<li><a href="login.html">로그인</a></li><li><a href="signup.html">회원가입</a></li>';
    if (cta) { cta.textContent = u ? "이달의 혜택 보기 →" : "가입하고 혜택 받기 →"; cta.href = u ? "shop.html?deal=1" : "signup.html"; }
  }

  function syncBadges() { const n = cart.count(); $$("[data-cart]").forEach(e => e.textContent = n || ""); }

  // 모바일: 컬럼 전체를 덮는 메뉴 / PC(레일이 보이는 폭): 어둡게 하지 않고 컬럼을 밀어내는 사이드 메뉴
  const wide = matchMedia("(min-width: 1240px)");
  function openDrawer(open) {
    const d = $(".drawer"); d.classList.toggle("show", open); d.setAttribute("aria-hidden", !open);
    document.documentElement.classList.toggle("side-open", open);
    $$('[data-open="drawer"]').forEach(b => b.setAttribute("aria-expanded", open));
    $(".dim").classList.toggle("show", !!$(".sheet.show"));   // 메뉴는 화면을 어둡게 하지 않는다 (진입 팝업이 떠 있을 때만 유지)
    sessionStorage.setItem("kl_side", open && wide.matches ? "1" : "");   // PC에서는 페이지를 옮겨도 열린 채로 둔다
    if (open && !wide.matches) $("[data-close]", d).focus();
  }

  function bind() {
    document.addEventListener("click", e => {
      const w = e.target.closest("[data-wish]");
      if (w) { e.preventDefault(); const on = wish.toggle(w.dataset.wish);
        $$(`[data-wish="${w.dataset.wish}"]`).forEach(b => { b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
        toast(on ? "찜한 상품에 담았어요" : "찜을 해제했어요");
        document.dispatchEvent(new CustomEvent("wish-change", { detail: { id: w.dataset.wish, on } })); return; }
      if (e.target.closest("[data-logout]")) { e.preventDefault(); user.clear(); try { Object.keys(localStorage).filter(k => k.startsWith("sb-")).forEach(k => localStorage.removeItem(k)); } catch {} syncUser(); openDrawer(false); return toast("로그아웃했어요"); }
      const s = e.target.closest("[data-soon]");
      if (s) { e.preventDefault(); toast(`${s.dataset.soon} 기능은 준비 중입니다`); return; }
      if (e.target.closest('[data-open="drawer"]')) return openDrawer(!$(".drawer.show"));
      if (e.target.closest("[data-close]")) return openDrawer(false);
      if (e.target.classList.contains("dim")) { openDrawer(false); document.dispatchEvent(new CustomEvent("dim-click")); return; }
      const biz = e.target.closest(".biz > button");
      if (biz) { const o = biz.parentElement.classList.toggle("open"); biz.setAttribute("aria-expanded", o); biz.textContent = `사업자정보 ${o ? "▴" : "▾"}`; return; }
      if (e.target.closest(".fab .top")) window.scrollTo({ top: 0, behavior: "smooth" });
    });
    wide.addEventListener("change", () => { if ($(".drawer.show")) openDrawer(true); });
    if (wide.matches && sessionStorage.getItem("kl_side")) {   // 이전 페이지에서 열어 둔 사이드 메뉴는 움직임 없이 바로 연다
      const h = document.documentElement; h.classList.add("no-anim"); openDrawer(true);
      requestAnimationFrame(() => requestAnimationFrame(() => h.classList.remove("no-anim")));
    }
    document.addEventListener("keydown", e => { if (e.key === "Escape") { openDrawer(false); document.dispatchEvent(new CustomEvent("dim-click")); } });
    const top = $(".fab .top");
    addEventListener("scroll", () => top.classList.toggle("show", scrollY > 500), { passive: true });
    const tabs = $(".tabs"), on = $(".on", tabs); if (on) tabs.scrollLeft = Math.max(0, on.offsetLeft - (tabs.clientWidth - on.offsetWidth) / 2);
  }

  /* ---- 가로 스크롤 영역: 마우스로 잡아 끌기 + 관성 ---- */
  const SCROLLERS = ".hscroll, .chips, .tabs, .hero-track, .gal-track, .colors";
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  function dragScroll() {
    let el = null, startX = 0, startL = 0, lastX = 0, lastT = 0, v = 0, dragging = false, raf = 0, swallow = false;
    const maxL = t => t.scrollWidth - t.clientWidth;

    // 스냅을 끈 상태로 목표 지점까지 직접 움직인 뒤 스냅을 되살린다 (되살릴 때 튀지 않도록)
    function glide(t, to, ms = 320) {
      const from = t.scrollLeft, t0 = performance.now();
      if (calm.matches || Math.abs(to - from) < 1) { t.scrollLeft = to; t.classList.remove("dragging"); return; }
      const step = now => { const k = Math.min(1, (now - t0) / ms); t.scrollLeft = from + (to - from) * (1 - Math.pow(1 - k, 3));
        k < 1 ? raf = requestAnimationFrame(step) : t.classList.remove("dragging"); };
      raf = requestAnimationFrame(step);
    }

    document.addEventListener("pointerdown", e => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      const t = e.target.closest(SCROLLERS);
      if (!t || maxL(t) < 2) return;
      cancelAnimationFrame(raf); $$(".dragging").forEach(x => x.classList.remove("dragging"));
      el = t; startX = lastX = e.clientX; startL = t.scrollLeft; lastT = e.timeStamp; v = 0; dragging = false;
    });
    document.addEventListener("pointermove", e => {
      if (!el) return;
      const dx = e.clientX - startX;
      if (!dragging) {
        if (Math.abs(dx) < 6) return;                  // 이만큼은 움직여야 클릭이 아니라 드래그로 본다
        dragging = true; el.classList.add("dragging");
        try { el.setPointerCapture(e.pointerId); } catch {}
      }
      const dt = e.timeStamp - lastT;
      if (dt > 0) v = 0.8 * ((lastX - e.clientX) / dt) + 0.2 * v;   // px/ms
      lastX = e.clientX; lastT = e.timeStamp;
      el.scrollLeft = startL - dx;
    });
    const end = e => {
      if (!el) return;
      const t = el; el = null;
      if (!dragging) return;
      dragging = false; swallow = true; setTimeout(() => swallow = false, 80);
      if (e.timeStamp - lastT > 80) v = 0;             // 멈췄다가 놓으면 관성 없음
      v = Math.max(-2.5, Math.min(2.5, v));            // 관성으로 밀리는 거리 상한 (약 650px)
      if (t.matches(".hero-track, .gal-track")) {      // 히어로·갤러리는 한 장 단위로 넘긴다
        const w = t.clientWidth, cur = startL / w;
        const moved = t.scrollLeft - startL, flick = Math.abs(v) > 0.4 ? Math.sign(v) : 0;
        const dir = flick || (Math.abs(moved) > w * 0.2 ? Math.sign(moved) : 0);
        return glide(t, Math.min(maxL(t), Math.max(0, Math.round(cur + dir) * w)));
      }
      if (calm.matches) return t.classList.remove("dragging");
      const step = () => { t.scrollLeft += v * 16; v *= 0.94;
        Math.abs(v) > 0.02 && t.scrollLeft > 0 && t.scrollLeft < maxL(t) ? raf = requestAnimationFrame(step) : t.classList.remove("dragging"); };
      raf = requestAnimationFrame(step);
    };
    document.addEventListener("pointerup", end);
    document.addEventListener("pointercancel", end);
    // 끌고 난 직후의 클릭은 링크 이동으로 이어지지 않게 막는다
    document.addEventListener("click", e => { if (swallow) { e.preventDefault(); e.stopPropagation(); swallow = false; } }, true);
    // 이미지·링크의 기본 드래그(고스트 이미지)를 막는다
    document.addEventListener("dragstart", e => { if (e.target.closest && e.target.closest(SCROLLERS)) e.preventDefault(); });
  }

  /* ---- 데스크톱: 카드 목록 좌우 화살표 ---- */
  function arrows() {
    $$(".hscroll").forEach(sc => {
      if (sc.parentElement.classList.contains("hs-wrap")) return;
      const wrap = document.createElement("div"); wrap.className = "hs-wrap";
      sc.before(wrap); wrap.append(sc);
      const mk = (cls, label, dir) => { const b = document.createElement("button"); b.className = `hs-btn ${cls}`; b.setAttribute("aria-label", label);
        b.innerHTML = I.up; b.addEventListener("click", () => sc.scrollBy({ left: dir * sc.clientWidth * 0.8, behavior: calm.matches ? "auto" : "smooth" })); wrap.append(b); return b; };
      const prev = mk("prev", "이전", -1), next = mk("next", "다음", 1);
      const sync = () => { prev.classList.toggle("off", sc.scrollLeft < 4); next.classList.toggle("off", sc.scrollLeft > sc.scrollWidth - sc.clientWidth - 4); };
      sc.addEventListener("scroll", sync, { passive: true });
      new MutationObserver(sync).observe(sc, { childList: true });
      addEventListener("resize", sync); addEventListener("load", sync); sync();
    });
  }

  /* ---- 옵션 선택 시트 (여러 페이지 공용) ---- */
  // 사이즈 · 품절: 실제 상품은 등록한 값, 샘플은 카테고리별 샘플 규칙 (모든 페이지가 이 함수를 쓴다)
  const SIZES = { "신발": [230, 240, 250, 260, 270, 280], "의류": ["S", "M", "L", "XL"] };
  const sizesOf = p => p.real ? (p.sizes && p.sizes.length ? p.sizes : ["FREE"]) : SIZES[p.cat] || ["FREE"];
  const soldList = p => p.real ? (p.soldOut || []).map(String) : SIZES[p.cat] ? [String(sizesOf(p)[p.rank % sizesOf(p).length])] : [];
  const isSold = (p, s) => soldList(p).includes(String(s));
  const allSold = p => sizesOf(p).every(s => isSold(p, s));
  const sizeTitle = p => p.real && p.sizeLabel ? p.sizeLabel : p.cat === "신발" && sizesOf(p).length > 1 ? "사이즈 (mm)" : sizesOf(p).length > 1 ? "사이즈" : "옵션";
  let osheet = null, ojob = null;
  function closeOpt(cancelled) {
    const j = ojob; ojob = null;
    osheet.classList.remove("show"); if (!$(".drawer.show")) $(".dim").classList.remove("show");
    if (j && j.from && document.contains(j.from)) j.from.focus();
    if (cancelled && j && j.cancel) j.cancel();
  }
  // o: { current, title, action, done(size), cancel(), from }
  function optSheet(p, o) {
    if (!osheet) {
      document.body.insertAdjacentHTML("beforeend", '<div class="sheet osheet" role="dialog" aria-modal="true" aria-label="옵션 선택"></div>');
      osheet = $(".osheet");
      osheet.addEventListener("click", e => {
        const b = e.target.closest("button"); if (!b || !ojob) return;
        if (b.hasAttribute("data-oclose")) return closeOpt(true);
        if (b.dataset.osize) { ojob.size = b.dataset.osize; $$("[data-osize]", osheet).forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); }); return; }
        if (b.hasAttribute("data-odone")) { if (!ojob.size) return toast("사이즈를 선택해 주세요"); const j = ojob; closeOpt(false); j.done(String(j.size)); }
      });
      document.addEventListener("dim-click", () => { if (ojob) closeOpt(true); });
    }
    const many = sizesOf(p).length > 1;
    ojob = { size: many ? (o.current == null ? null : String(o.current)) : "FREE", done: o.done, cancel: o.cancel, from: o.from };
    osheet.innerHTML = `<header><b>${esc(o.title || "옵션 선택")}</b><button class="icon-btn" data-oclose aria-label="닫기">${I.close}</button></header>
      <div class="qrow"><span class="thumb"><img src="${p.img}" alt=""></span><span><span class="brand">${esc(p.en)}</span><span class="pname">${esc(p.name)}</span>${priceHtml(p)}</span></div>
      <h4>${esc(sizeTitle(p))}</h4>
      <div class="sizes" role="radiogroup" aria-label="옵션">${sizesOf(p).map(s => { const on = String(s) === ojob.size;
        return `<button role="radio" aria-checked="${on}" class="${on ? "on" : ""}" data-osize="${esc(s)}" ${isSold(p, s) && !on ? "disabled" : ""}>${esc(s)}</button>`; }).join("")}</div>
      <div class="acts"><button data-oclose>취소</button><button class="pri" data-odone>${esc(o.action || "확인")}</button></div>`;
    osheet.classList.add("show"); $(".dim").classList.add("show"); $("button", osheet).focus();
  }

  // 시안용 샘플 혜택 기준: 추가 적립 기준 금액 · 추가 적립액 · 쿠폰 할인율 · 기본 적립률
  const RULES = { BONUS: 500000, BONUS_PT: 5000, COUPON: 0.1, POINT: 0.01 };
  window.KL = { optSheet, sizesOf, isSold, allSold, sizeTitle, user, syncUser, RULES, arrows, MONO, WORD, CATS, P, $, $$, won, esc, byId, I, cart, wish, recent, toast, priceHtml, heartHtml, href, gridCard, syncBadges };
  shell(); bind(); syncBadges(); syncUser(); dragScroll();
  document.addEventListener("DOMContentLoaded", arrows);   // 페이지 스크립트가 본문을 그린 뒤 실행
})();
