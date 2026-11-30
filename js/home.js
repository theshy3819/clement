/* 홈: 히어로 · 퀵메뉴 · 랭킹 · 스타일 픽 · 카테고리 · 신상품 · 핫딜 · 가이드 */
(() => {
  const { P, $, $$, won, esc, byId, I, priceHtml, heartHtml, href } = KL;
  const main = $("main");
  const first = (fn) => P.find(fn) || P[0];

  const M = n => `assets/mock/${n}.webp`;
  // full: 연출 컷(사진 자체가 배경을 채움) / id: 상품 컷(상품 사진 배경색을 슬라이드 배경으로 사용)
  const HERO = [
    { img: M("hero-01"), eye: "NEW SEASON", h: "가방과 로퍼, 이 계절의 기본", p: "레더 백 · 로퍼 컬렉션 모아보기", to: "shop.html?cat=가방" },
    { img: M("hero-02"), eye: "OUTER", h: "코트 한 벌로 끝내는 겨울", p: "울 코트 · 다운 재킷 · 부츠", to: "shop.html?cat=의류" },
    { id: "c06", eye: "HOT DEAL", h: "이번 주 핫딜 최대 35%", p: "수량 한정 · 품절 시 종료", to: "shop.html?deal=1" },
    { img: M("hero-03"), eye: "WATCH & JEWELRY", h: "작은 것으로 완성하는 룩", p: "시계 · 뱅글 · 선글라스", to: "shop.html?cat=시계·주얼리" },
  ];
  const QUICK = [
    ["SHOP", "shop.html", I.grid], ["핫딜", "shop.html?deal=1", I.fire, "HOT"], ["랭킹", "shop.html?sort=rank", I.trophy], ["신상품", "shop.html?sort=new", I.spark], ["특가", "shop.html?sort=low", I.tag],
    ...KL.CATS.map(c => [c.replace("시계·", ""), `shop.html?cat=${c}`, first(p => p.cat === c)]),
  ];
  const PICKS = [
    { id: "c12", em: "카멜 코트", t: " 하나면 충분해요", to: "shop.html?type=Coat" },
    { id: "c02", em: "데일리 토트", t: " 출근길 한 가지", to: "shop.html?cat=가방" },
    { id: "c08", em: "로퍼", t: "로 단정하게", to: "shop.html?type=Loafers" },
    { id: "c17", em: "스틸 워치", t: " 손목 위 포인트", to: "shop.html?cat=시계·주얼리" },
    { id: "c14", em: "케이블 니트", t: " 포근한 겨울", to: "shop.html?type=Knit" },
  ];
  const GUIDE = [
    ["사이즈 가이드", "신발 · 의류 사이즈 고르는 법", I.ruler], ["소재 관리법", "가죽 · 니트 · 금속 손질", I.care],
    ["선물 포장", "쇼핑백 · 기프트 카드 안내", I.tag], ["배송 · 교환 안내", "무료배송 · 수령 후 7일 이내", I.truck],
  ];
  const types = [...new Map(P.map(p => [p.type, p])).values()];
  const deals = P.filter(p => p.off).sort((a, b) => b.off - a.off);
  const news = P.filter(p => p.isNew);

  const rankCard = (p, i) => `<a class="rank-card" href="${href(p)}">
      <div class="thumb">${i === 0 ? '<span class="rank-no">1</span>' : ""}<img src="${p.img}" alt="${esc(p.name)}" loading="lazy" width="400" height="400">${heartHtml(p)}</div>
      <div class="rank-row"><b>${i + 1}</b>${p.delta > 0 ? `<span class="up">▲${p.delta}</span>` : p.delta < 0 ? `<span class="down">▼${-p.delta}</span>` : '<span class="nw">NEW</span>'}</div>
      <div class="brand">CLEMENT</div><div class="pname">${esc(p.name)}</div>${priceHtml(p)}
      <div class="meta">리뷰 ${p.reviews}건</div></a>`;
  const now = new Date(), hh = String(now.getHours()).padStart(2, "0");

  main.innerHTML = `
    <h1 class="sr">CLEMENT 클레망 — 셀렉트샵</h1>
    <section class="hero" aria-roledescription="carousel" aria-label="프로모션">
      <div class="hero-track">${HERO.map((s, i) => `<a class="slide" href="${s.to}" style="background:${s.id ? byId(s.id).bg : "#2a2420"}">
        <img src="${s.id ? byId(s.id).img : s.img}" alt="" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>
        <div class="cap"><div class="eyebrow">${s.eye}</div><h2>${s.h}</h2><p>${s.p}</p></div></a>`).join("")}</div>
      <div class="hero-count" aria-hidden="true">1 / ${HERO.length}</div>
    </section>

    <nav class="quick" aria-label="바로가기">${QUICK.map(([t, h, ic, tag]) => `<a href="${h}">
      <span><span class="ic">${typeof ic === "string" ? ic : `<img src="${ic.img}" alt="" loading="lazy">`}</span>${tag ? `<span class="tag">${tag}</span>` : ""}</span>${t}</a>`).join("")}</nav>
    <div class="band"></div>

    <section class="sec" id="ranking">
      <div class="sec-hd"><div><h2>실시간 전체 랭킹 TOP 10 🏆</h2><p><i class="live"></i>매시간 갱신 · ${hh}:00 기준</p></div><a class="more" href="shop.html?sort=rank">더 보기</a></div>
      <div class="chips" role="tablist" aria-label="랭킹 분류">${["전체", "가방", "신발", "의류"].map((c, i) => `<button class="chip${i ? "" : " on"}" role="tab" aria-selected="${!i}" data-rank="${c}">${c} 랭킹</button>`).join("")}</div>
      <div class="hscroll" id="rankList"></div>
    </section>
    <div class="band"></div>

    <section class="sec">
      <div class="sec-hd"><div><h2>스타일 픽</h2><p>STYLE PICK</p></div><a class="more" href="shop.html">더보기</a></div>
      <div class="hscroll">${PICKS.map(k => `<a class="pick" href="${k.to}" style="background:${byId(k.id).bg}">
        <img src="${byId(k.id).img}" alt="" loading="lazy">
        <div class="in"><span class="pill">✦ STYLE PICK</span><h3><em>${k.em}</em>${k.t}</h3><span class="go">전체 보기 →</span></div></a>`).join("")}</div>
    </section>

    <a class="strip" href="#guide"><b><span class="ok">${I.check}</span>전 상품 무료배송 · 교환 1회 무료</b><small>쇼핑 가이드 바로 확인 ›</small></a>
    <div class="band"></div>

    <section class="sec">
      <div class="sec-hd"><div><h2>Top Category</h2><p>인기 카테고리</p></div><a class="more" href="shop.html">더 보기</a></div>
      <div class="models">${types.slice(0, 10).map(p => `<a href="shop.html?type=${p.type}"><span class="ic">${p.type}</span>${p.typeKr}</a>`).join("")}</div>
    </section>
    <div class="band"></div>

    <section class="sec">
      <div class="sec-hd"><div><h2>신상품</h2><p>NEW ARRIVALS</p></div><a class="more" href="shop.html?sort=new">더보기</a></div>
      <div class="hscroll">${news.map(p => `<a class="pick" href="${href(p)}" style="background:${p.bg}">
        <img src="${p.img}" alt="${esc(p.name)}" loading="lazy">
        <span class="who"><i>★</i>NEW</span>
        <div class="in"><div class="brand">${esc(p.en)}</div><h3>${esc(p.name)}</h3><div class="price">${won(p.price)}</div></div></a>`).join("")}</div>
    </section>
    <div class="band"></div>

    <section class="sec">
      <div class="sec-hd"><div><h2>이번 주 핫딜</h2><p>수량 한정 · 품절 시 종료</p></div><a class="more" href="shop.html?deal=1">전체보기 ›</a></div>
      <div class="hscroll">${deals.map(p => `<a class="deal" href="${href(p)}">
        <div class="thumb"><img src="${p.img}" alt="${esc(p.name)}" loading="lazy" width="400" height="400"><span class="badge">${p.off}%</span></div>
        <div class="brand">CLEMENT</div><div class="pname">${esc(p.name)}</div>
        <div><s>${won(p.orig)}</s><span class="now">${won(p.price)}</span></div><span class="left">남은 ${p.stock}개</span></a>`).join("")}</div>
    </section>
    <div class="band"></div>

    <section class="sec" id="guide" aria-labelledby="guideH">
      <div class="sec-hd"><div><h2 id="guideH">쇼핑 가이드</h2><p>처음 구매하시는 분께 추천</p></div></div>
      <div class="guide">${GUIDE.map(([t, s, ic]) => `<a href="#" data-soon="${t}"><i>${ic}</i><div><h3>${t}</h3><p>${s}</p></div></a>`).join("")}</div>
    </section>
    <div class="band"></div>

    <section class="sec about" id="about">
      <h2>CLEMENT — 셀렉트샵</h2>
      <div class="clip">
        <p>클레망은 가방, 신발, 의류, 주얼리를 한곳에서 고를 수 있는 셀렉트샵입니다. 이 자리에는 브랜드 소개 문구가 들어갑니다.</p>
        <p>매장 소개, 상품을 고르는 기준, 배송과 교환 정책처럼 처음 방문한 고객이 알고 싶어 하는 내용을 두세 문단으로 정리해 넣을 수 있습니다.</p>
        <p>현재 화면은 디자인 시안이며 상품·가격·사진·수치는 모두 가상의 샘플입니다.</p>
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
    // 팝업 프레임(2:1)에는 상품 사진을 잘라내지 않고 통째로 넣고, 남는 좌우는 사진 배경색으로 채운다.
    const d = deals[0];
    document.body.insertAdjacentHTML("beforeend", `<div class="sheet" role="dialog" aria-modal="true" aria-label="핫딜 안내">
      <a href="shop.html?deal=1">
        <div class="vis" style="background:${d.bg}"><img src="${d.img}" alt="${esc(d.name)}" style="object-fit:contain"><span class="pct">${d.off}%</span></div>
        <div class="cap"><span class="pill">탭해서 핫딜 보기 →</span><h3>이번 주 핫딜 오픈</h3><p>최대 ${d.off}% · 수량 한정으로 진행됩니다</p></div></a>
      <div class="acts"><button data-pop="today">오늘 그만 보기</button><button class="pri" data-pop="close">닫기</button></div></div>`);
    const sheet = $(".sheet"), dim = $(".dim");
    const close = () => { sheet.classList.remove("show"); if (!$(".drawer.show")) dim.classList.remove("show"); };
    setTimeout(() => { sheet.classList.add("show"); dim.classList.add("show"); }, 600);
    sheet.addEventListener("click", e => { const b = e.target.closest("[data-pop]"); if (!b) return;
      if (b.dataset.pop === "today") localStorage.setItem("kl_pop_hide", today); close(); });
    document.addEventListener("dim-click", close);
  }
})();
