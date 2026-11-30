/* 홈: 히어로 · 퀵메뉴 · 랭킹 · 컬렉션 · 모델 · 신상품 · 핫딜 · 가이드 */
(() => {
  const { P, $, $$, won, esc, byId, I, priceHtml, heartHtml, href } = KL;
  const main = $("main");
  const first = (fn) => P.find(fn) || P[0];

  const HERO = [
    { id: "118631054", bg: "#e6dfd2", eye: "THE ICON", h: "파드로, 클레망의 시작", p: "티롤리안 실루엣과 러버솔 · 매일 신는 워크슈즈", to: "shop.html?model=Padror" },
    { id: "126517677", bg: "#dfe1e4", eye: "LOAFER COLLECTION", h: "묵직하게 신는 로퍼", p: "달리오르 · 에스칼 라인 모아보기", to: "shop.html?cat=로퍼" },
    { id: "126517701", bg: "#ead9c8", eye: "HOT DEAL", h: "이번 주 핫딜 최대 35%", p: "수량 한정 · 품절 시 종료", to: "shop.html?deal=1" },
    { id: "126510084", bg: "#dcd6cb", eye: "BOOTS", h: "겨울을 위한 옥살 부츠", p: "두툼한 솔, 발목을 잡아주는 하이컷", to: "shop.html?cat=부츠" },
  ];
  const QUICK = [
    ["SHOP", "shop.html", I.grid], ["핫딜", "shop.html?deal=1", I.fire, "HOT"], ["랭킹", "shop.html?sort=rank", I.trophy], ["신상품", "shop.html?sort=new", I.spark], ["특가", "shop.html?sort=low", I.tag],
    ["더비", "shop.html?cat=더비", first(p => p.cat === "더비")], ["로퍼", "shop.html?cat=로퍼", first(p => p.cat === "로퍼")], ["부츠", "shop.html?cat=부츠", first(p => p.cat === "부츠")],
    ["몽크", "shop.html?cat=몽크스트랩", first(p => p.cat === "몽크스트랩")], ["스웨이드", "shop.html?q=스웨이드", first(p => p.name.includes("스웨이드"))],
  ];
  const PICKS = [
    { id: "125360139", bg: "#e3ddd2", em: "파드로 VV", t: " 벨크로로 편하게", to: "shop.html?q=VV" },
    { id: "125360542", bg: "#e9dccb", em: "코냑", t: " 컬러로 가을 완성", to: "shop.html?q=코냑" },
    { id: "126509997", bg: "#e2d9d9", em: "버건디", t: " 로퍼 한 켤레", to: "shop.html?q=버건디" },
    { id: "125360840", bg: "#dcdfe3", em: "쿠리에", t: " 더 포멀한 더비", to: "shop.html?model=Courrier" },
    { id: "127046967", bg: "#e6dfd0", em: "포니헤어", t: " 텍스처 포인트", to: "shop.html?model=Padrini" },
  ];
  const GUIDE = [
    ["사이즈 가이드", "EU 사이즈 · 발볼 기준 고르는 법", I.ruler], ["가죽 관리법", "스무스 · 스웨이드 · 그레인 손질", I.care],
    ["모델 비교", "파드로 vs 메이저 vs 프로단", I.book], ["배송 · 교환 안내", "무료배송 · 수령 후 7일 이내", I.truck],
  ];
  const models = [...new Map(P.map(p => [p.model, p])).values()];
  const deals = P.filter(p => p.off).sort((a, b) => b.off - a.off);
  const news = P.filter(p => p.isNew);

  const rankCard = (p, i) => `<a class="rank-card" href="${href(p)}">
      <div class="thumb">${i === 0 ? '<span class="rank-no">1</span>' : ""}<img src="${p.img}" alt="${esc(p.name)}" loading="lazy" width="400" height="400">${heartHtml(p)}</div>
      <div class="rank-row"><b>${i + 1}</b>${p.delta > 0 ? `<span class="up">▲${p.delta}</span>` : p.delta < 0 ? `<span class="down">▼${-p.delta}</span>` : '<span class="nw">NEW</span>'}</div>
      <div class="brand">KLEMAN</div><div class="pname">${esc(p.name)}</div>${priceHtml(p)}
      <div class="meta">리뷰 ${p.reviews}건</div></a>`;
  const now = new Date(), hh = String(now.getHours()).padStart(2, "0");

  main.innerHTML = `
    <h1 class="sr">KLEMAN 클레망 — 프렌치 워크슈즈</h1>
    <section class="hero" aria-roledescription="carousel" aria-label="프로모션">
      <div class="hero-track">${HERO.map((s, i) => `<a class="slide" href="${s.to}" style="background:${s.bg}">
        <img src="${byId(s.id).img}" alt="" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>
        <div class="cap"><div class="eyebrow">${s.eye}</div><h2>${s.h}</h2><p>${s.p}</p></div></a>`).join("")}</div>
      <div class="hero-count" aria-hidden="true">1 / ${HERO.length}</div>
    </section>

    <nav class="quick" aria-label="바로가기">${QUICK.map(([t, h, ic, tag]) => `<a href="${h}">
      <span><span class="ic">${typeof ic === "string" ? ic : `<img src="${ic.img}" alt="" loading="lazy">`}</span>${tag ? `<span class="tag">${tag}</span>` : ""}</span>${t}</a>`).join("")}</nav>
    <div class="band"></div>

    <section class="sec" id="ranking">
      <div class="sec-hd"><div><h2>실시간 전체 랭킹 TOP 10 🏆</h2><p><i class="live"></i>매시간 갱신 · ${hh}:00 기준</p></div><a class="more" href="shop.html?sort=rank">더 보기</a></div>
      <div class="chips" role="tablist" aria-label="랭킹 분류">${["전체", "더비", "로퍼", "부츠"].map((c, i) => `<button class="chip${i ? "" : " on"}" role="tab" aria-selected="${!i}" data-rank="${c}">${c} 랭킹</button>`).join("")}</div>
      <div class="hscroll" id="rankList"></div>
    </section>
    <div class="band"></div>

    <section class="sec">
      <div class="sec-hd"><div><h2>스타일 픽</h2><p>STYLE PICK</p></div><a class="more" href="shop.html">더보기</a></div>
      <div class="hscroll">${PICKS.map(k => `<a class="pick" href="${k.to}" style="background:${k.bg}">
        <img src="${byId(k.id).img}" alt="" loading="lazy">
        <div class="in"><span class="pill">✦ STYLE PICK</span><h3><em>${k.em}</em>${k.t}</h3><span class="go">전체 보기 →</span></div></a>`).join("")}</div>
    </section>

    <a class="strip" href="#guide"><b><span class="ok">${I.check}</span>전 상품 무료배송 · 사이즈 교환 1회 무료</b><small>쇼핑 가이드 바로 확인 ›</small></a>
    <div class="band"></div>

    <section class="sec">
      <div class="sec-hd"><div><h2>Top Model</h2><p>인기 모델 라인</p></div><a class="more" href="shop.html">더 보기</a></div>
      <div class="models">${models.slice(0, 10).map(p => `<a href="shop.html?model=${p.model}"><span class="ic">${p.model}</span>${p.modelKr}</a>`).join("")}</div>
    </section>
    <div class="band"></div>

    <section class="sec">
      <div class="sec-hd"><div><h2>신상품</h2><p>NEW ARRIVALS</p></div><a class="more" href="shop.html?sort=new">더보기</a></div>
      <div class="hscroll">${news.map(p => `<a class="pick" href="${href(p)}" style="background:#e7e2d8">
        <img src="${p.img}" alt="${esc(p.name)}" loading="lazy">
        <span class="who"><i>★</i>NEW</span>
        <div class="in"><div class="brand">${esc(p.en)}</div><h3>${esc(p.name)}</h3><div class="price">${won(p.price)}</div></div></a>`).join("")}</div>
    </section>
    <div class="band"></div>

    <section class="sec">
      <div class="sec-hd"><div><h2>이번 주 핫딜</h2><p>수량 한정 · 품절 시 종료</p></div><a class="more" href="shop.html?deal=1">전체보기 ›</a></div>
      <div class="hscroll">${deals.map(p => `<a class="deal" href="${href(p)}">
        <div class="thumb"><img src="${p.img}" alt="${esc(p.name)}" loading="lazy" width="400" height="400"><span class="badge">${p.off}%</span></div>
        <div class="brand">KLEMAN</div><div class="pname">${esc(p.name)}</div>
        <div><s>${won(p.orig)}</s><span class="now">${won(p.price)}</span></div><span class="left">남은 ${p.stock}개</span></a>`).join("")}</div>
    </section>
    <div class="band"></div>

    <section class="sec" id="guide" aria-labelledby="guideH">
      <div class="sec-hd"><div><h2 id="guideH">쇼핑 가이드</h2><p>처음 구매하시는 분께 추천</p></div></div>
      <div class="guide">${GUIDE.map(([t, s, ic]) => `<a href="#" data-soon="${t}"><i>${ic}</i><div><h3>${t}</h3><p>${s}</p></div></a>`).join("")}</div>
    </section>
    <div class="band"></div>

    <section class="sec about" id="about">
      <h2>KLEMAN — 프랑스에서 온 워크슈즈</h2>
      <div class="clip">
        <p>클레망은 프랑스의 가족 경영 신발 메이커에서 시작된 브랜드입니다. 현장에서 신던 작업화의 구조를 그대로 가져와, 두꺼운 러버솔과 통가죽 어퍼로 오래 신을 수 있는 신발을 만듭니다.</p>
        <p>대표 모델 파드로(Padror)는 티롤리안 스타일의 모카신 토와 2홀 레이스가 특징이며, 메이저·프로단·달리오르 등 더비와 로퍼 라인으로 이어집니다.</p>
        <p>이 사이트의 상품 정보·가격·재고는 데모용 샘플 데이터입니다.</p>
      </div>
      <button aria-expanded="false">자세히 보기 ▼</button>
    </section>`;

  /* 랭킹 탭 */
  const rankList = $("#rankList");
  const drawRank = c => { rankList.innerHTML = P.filter(p => c === "전체" || p.cat === c).slice(0, 10).map(rankCard).join(""); rankList.scrollLeft = 0; };
  drawRank("전체");
  $$("[data-rank]").forEach(b => b.addEventListener("click", () => {
    $$("[data-rank]").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b); });
    drawRank(b.dataset.rank);
  }));

  /* 히어로 슬라이더: 스크롤 스냅 + 자동 넘김 */
  const track = $(".hero-track"), count = $(".hero-count");
  let idx = 0, timer;
  const go = i => { idx = (i + HERO.length) % HERO.length; track.scrollTo({ left: idx * track.clientWidth, behavior: "smooth" }); };
  track.addEventListener("scroll", () => { idx = Math.round(track.scrollLeft / track.clientWidth); count.textContent = `${idx + 1} / ${HERO.length}`; }, { passive: true });
  const play = () => { stop(); if (!matchMedia("(prefers-reduced-motion: reduce)").matches) timer = setInterval(() => go(idx + 1), 4500); };
  const stop = () => clearInterval(timer);
  ["pointerdown", "mouseenter", "focusin"].forEach(e => track.addEventListener(e, stop));
  ["pointerup", "mouseleave", "focusout"].forEach(e => track.addEventListener(e, play));
  document.addEventListener("visibilitychange", () => document.hidden ? stop() : play());
  play();

  /* 브랜드 소개 펼치기 */
  const about = $(".about"), ab = $("button", about);
  ab.addEventListener("click", () => { const o = about.classList.toggle("open"); ab.setAttribute("aria-expanded", o); ab.textContent = o ? "접기 ▲" : "자세히 보기 ▼"; });

  /* 진입 팝업 (오늘 그만 보기) */
  const today = new Date().toDateString();
  if (localStorage.getItem("kl_pop_hide") !== today) {
    // 팝업 프레임(2:1)에 구두 전체가 들어가는 핫딜 중 할인율이 가장 큰 상품을 고르고,
    // 사진 속 구두 중심(fy)이 프레임 가운데 오도록 크롭 위치를 계산한다.
    const d = deals.find(p => p.fh * p.ar <= 0.46) || deals[0];
    const FRAME = 0.5, posY = Math.round(Math.min(1, Math.max(0, (d.fy * d.ar - FRAME / 2) / (d.ar - FRAME))) * 100);
    document.body.insertAdjacentHTML("beforeend", `<div class="sheet" role="dialog" aria-modal="true" aria-label="핫딜 안내">
      <a href="shop.html?deal=1">
        <div class="vis"><img src="${d.img}" alt="${esc(d.name)}" style="object-position:50% ${posY}%"><span class="pct">${deals[0].off}%</span></div>
        <div class="cap"><span class="pill">탭해서 핫딜 보기 →</span><h3>이번 주 핫딜 오픈</h3><p>최대 ${deals[0].off}% · 수량 한정으로 진행됩니다</p></div></a>
      <div class="acts"><button data-pop="today">오늘 그만 보기</button><button class="pri" data-pop="close">닫기</button></div></div>`);
    const sheet = $(".sheet"), dim = $(".dim");
    const close = () => { sheet.classList.remove("show"); if (!$(".drawer.show")) dim.classList.remove("show"); };
    setTimeout(() => { sheet.classList.add("show"); dim.classList.add("show"); }, 600);
    sheet.addEventListener("click", e => { const b = e.target.closest("[data-pop]"); if (!b) return;
      if (b.dataset.pop === "today") localStorage.setItem("kl_pop_hide", today); close(); });
    document.addEventListener("dim-click", close);
  }
})();
