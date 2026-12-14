/* 홈: 히어로 · 퀵메뉴 · 쿠폰 · 리뷰 · 추천 · 카테고리 · 스타일 픽 · 룩 · 핫딜 · 신상품 · 가격대 · 배너 · 가이드 */
(() => {
  const { P, $, $$, won, esc, byId, I, priceHtml, heartHtml, href, gridCard } = KL;
  const main = $("main");
  const first = fn => P.find(fn);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const M = n => `assets/mock/${n}.webp`;

  /* ---------- 데이터 (모두 시안용 샘플) ---------- */
  // img: 연출 컷 / id: 상품 컷(상품 사진 배경색을 슬라이드 배경으로 사용)
  const HERO = [
    { img: M("hero-01"), eye: "NEW SEASON", h: "가방과 로퍼, 이 계절의 기본", p: "레더 백 · 로퍼 컬렉션 모아보기", to: "shop.html?cat=가방" },
    { img: M("hero-02"), eye: "OUTER", h: "코트 한 벌로 끝내는 겨울", p: "울 코트 · 다운 재킷 · 부츠", to: "shop.html?cat=의류" },
    { id: "c06", eye: "HOT DEAL", h: "핫딜 최대 35%", p: "수량 한정 · 품절 시 종료", to: "shop.html?deal=1" },
    { img: M("hero-03"), eye: "WATCH & JEWELRY", h: "작은 것으로 완성하는 룩", p: "시계 · 뱅글 · 선글라스", to: "shop.html?cat=시계·주얼리" },
  ];
  const QUICK = [
    ["SHOP", "shop.html", I.grid], ["핫딜", "shop.html?deal=1", I.fire, "HOT"], ["추천", "shop.html?sort=rank", I.heart], ["신상품", "shop.html?sort=new", I.spark], ["특가", "shop.html?sort=low", I.tag],
    ...KL.CATS.map(c => [c.replace("시계·", ""), `shop.html?cat=${c}`, first(p => p.cat === c) || I.tag]),
  ];
  const PICKS = [
    { id: "c12", em: "카멜 코트", t: " 하나면 충분해요", to: "shop.html?type=Coat" },
    { id: "c02", em: "데일리 토트", t: " 출근길 한 가지", to: "shop.html?cat=가방" },
    { id: "c08", em: "로퍼", t: "로 단정하게", to: "shop.html?type=Loafers" },
    { id: "c17", em: "스틸 워치", t: " 손목 위 포인트", to: "shop.html?cat=시계·주얼리" },
    { id: "c14", em: "케이블 니트", t: " 포근한 겨울", to: "shop.html?type=Knit" },
  ];
  const LOOKS = [
    { img: M("hero-01"), name: "미팅이 있는 날", sub: "블랙 레더로 단정하게", ids: ["c01", "c08", "c21"] },
    { img: M("hero-02"), name: "주말의 산책", sub: "카멜과 브라운의 조합", ids: ["c12", "c09", "c22"] },
    { img: M("hero-03"), name: "작은 포인트", sub: "손목과 시선에 더하는 한 가지", ids: ["c17", "c18", "c23"] },
  ];
  const BANDS = [
    { label: "10만원 이하", min: 0, max: 100000 }, { label: "10~30만원", min: 100000, max: 300000 },
    { label: "30~50만원", min: 300000, max: 500000 }, { label: "50만원 이상", min: 500000, max: 0 },
  ];
  const REVIEWS = [
    ["c01", "김**", 5, "사진보다 실물 색감이 더 차분해요. 각이 잘 잡혀서 출근용으로 매일 들고 있습니다."],
    ["c07", "이**", 5, "정사이즈로 주문했는데 딱 맞아요. 어떤 바지에도 잘 어울립니다."],
    ["c12", "박**", 5, "원단이 도톰하고 핏이 깔끔해요. 길이도 적당합니다."],
    ["c17", "최**", 4, "과하지 않아서 매일 차기 좋아요. 무게감이 적당합니다."],
    ["c22", "정**", 5, "촉감이 부드럽고 포장이 꼼꼼했어요. 선물했는데 반응이 좋았습니다."],
    ["c09", "한**", 5, "신고 벗기 편해서 손이 자주 가요. 색이 화면과 거의 같습니다."],
  ];
  const TRUST = [[I.truck, "무료배송", "전 상품"], [I.ruler, "교환 1회 무료", "사이즈 교환"], [I.tag, "선물 포장", "요청 시 무료"], [I.spark, "1% 적립", "구매 확정 시"]];
  const GUIDE = [
    ["사이즈 가이드", "신발 · 의류 사이즈 고르는 법", I.ruler], ["소재 관리법", "가죽 · 니트 · 금속 손질", I.care],
    ["선물 포장", "쇼핑백 · 기프트 카드 안내", I.tag], ["배송 · 교환 안내", "무료배송 · 수령 후 7일 이내", I.truck],
  ];
  // 홈에 고정된 샘플 상품을 관리자에서 숨기거나 지워도 깨지지 않게, 지금 보이는 상품만 남긴다
  const slides = HERO.filter(s => !s.id || byId(s.id));
  const picks = PICKS.filter(k => byId(k.id));
  const looks = LOOKS.map(l => ({ ...l, ids: l.ids.filter(byId) })).filter(l => l.ids.length >= 2);
  const reviews = REVIEWS.filter(([id]) => byId(id));
  const types = [...new Map(P.map(p => [p.type, p])).values()];
  const deals = P.filter(p => p.off).sort((a, b) => b.off - a.off);
  // 행사 종료일: "YYYY-MM-DD" → 그날 밤 23:59:59 (한국 시간). 지난 날짜는 없는 것으로 본다
  const endOf = p => { if (!p.dealEnd) return null; const d = new Date(`${p.dealEnd}T23:59:59+09:00`); return d > new Date() ? d : null; };
  const md = s => { const [, m, d] = s.split("-").map(Number); return `${m}/${d}`; };
  const dealEnd = deals.map(endOf).filter(Boolean).sort((a, b) => a - b)[0] || null;
  const news = P.filter(p => p.isNew);
  const cats = KL.CATS.map(c => ({ c, list: P.filter(p => p.cat === c) }));

  /* ---------- 조각 ---------- */
  const star = n => `<span class="stars" aria-label="별점 ${n}점">${[1, 2, 3, 4, 5].map(i => `<svg width="12" height="12" viewBox="0 0 24 24" fill="${i <= n ? "currentColor" : "#ddd"}"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z"/></svg>`).join("")}</span>`;
  const rankCard = (p, i) => `<a class="rank-card" href="${href(p)}">
      <div class="thumb">${p.off ? `<span class="flag deal-f">${p.off}%</span>` : p.isNew ? '<span class="flag">NEW</span>' : ""}<img src="${p.img}" alt="${esc(p.name)}" loading="lazy" width="400" height="400">${heartHtml(p)}</div>
      <div class="brand">CLEMENT</div><div class="pname">${esc(p.name)}</div>${priceHtml(p)}
      ${p.real ? "" : `<div class="meta">리뷰 ${p.reviews}건</div>`}</a>`;
  const tile = ({ c, list }, cls = "") => `<a class="tile ${cls}" href="shop.html?cat=${c}" style="background:${list.length ? list[0].bg : "var(--tile)"}">
      ${list.length ? `<img src="${list[0].img}" alt="" loading="lazy">` : ""}<span class="tx"><b>${c}</b><small>${list.length ? `${list.length}개 상품 →` : "준비 중"}</small></span></a>`;
  const lookRow = p => `<li><a href="${href(p)}"><span class="thumb"><img src="${p.img}" alt="" loading="lazy"></span>
      <span class="tx"><span class="brand">${esc(p.en)}</span><span class="pname">${esc(p.name)}</span>${priceHtml(p)}</span></a>${heartHtml(p)}</li>`;

  main.innerHTML = `
    <h1 class="sr">CLEMENT 클레망 — 셀렉트샵</h1>
    <section class="hero" aria-roledescription="carousel" aria-label="프로모션">
      <div class="hero-track">${slides.map((s, i) => `<a class="slide" href="${s.to}" style="background:${s.id ? byId(s.id).bg : "#2a2420"}">
        <img src="${s.id ? byId(s.id).img : s.img}" alt="" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}>
        <div class="cap"><div class="eyebrow">${s.eye}</div><h2>${s.h}</h2><p>${s.p}</p><span class="cta">보러가기 →</span></div></a>`).join("")}</div>
      <div class="hero-bars" aria-hidden="true">${slides.map(() => "<i><u></u></i>").join("")}</div>
      <div class="hero-count" aria-hidden="true">1 / ${slides.length}</div>
      <button class="hero-nav prev" aria-label="이전 배너">${I.up}</button><button class="hero-nav next" aria-label="다음 배너">${I.up}</button>
    </section>

    <nav class="quick" aria-label="바로가기">${QUICK.map(([t, h, ic, tag]) => `<a href="${h}">
      <span><span class="ic">${typeof ic === "string" ? ic : `<img src="${ic.img}" alt="" loading="lazy">`}</span>${tag ? `<span class="tag">${tag}</span>` : ""}</span>${t}</a>`).join("")}</nav>

    <a class="coupon" href="#" data-soon="쿠폰 받기">
      <span class="l"><small>WELCOME COUPON</small><b>첫 구매 10% + 1만원 적립금</b><em>신규 가입 즉시 지급 · 전 상품 사용 가능</em></span>
      <span class="r">쿠폰<br>받기</span></a>
    <div class="band"></div>

    ${reviews.length ? `<section class="sec" id="review" data-reveal>
      <div class="sec-hd"><div><h2>리뷰 하이라이트</h2><p>샘플 리뷰 · 실제 구매 후기가 아닙니다</p></div></div>
      <div class="hscroll">${reviews.map(([id, who, n, t]) => { const p = byId(id); return `<a class="rv-card" href="${href(p)}#review">
        <span class="top"><span class="thumb"><img src="${p.img}" alt="" loading="lazy"></span><span><span class="pname">${esc(p.name)}</span>${star(n)}</span></span>
        <p>${t}</p><small>${who} · 샘플 리뷰</small></a>`; }).join("")}</div>
    </section>
    <div class="band"></div>` : ""}

    ${P.length ? `<section class="sec" id="ranking" data-reveal>
      <div class="sec-hd"><div><h2>추천 상품</h2><p>CLEMENT가 고른 상품</p></div><a class="more" href="shop.html?sort=rank">더 보기</a></div>
      <div class="chips" role="tablist" aria-label="추천 상품 분류">${["전체", "가방", "신발", "의류"].map((c, i) => `<button class="chip${i ? "" : " on"}" role="tab" aria-selected="${!i}" data-rank="${c}">${c}</button>`).join("")}</div>
      <div class="hscroll" id="rankList"></div>
    </section>
    <div class="band"></div>` : ""}

    <section class="sec" data-reveal>
      <div class="sec-hd"><div><h2>카테고리</h2><p>SHOP BY CATEGORY</p></div><a class="more" href="shop.html">전체 상품</a></div>
      <div class="bento">${tile(cats[0], "big")}${tile(cats[1])}${tile(cats[2])}${tile(cats[3], "wide")}${tile(cats[4], "wide")}</div>
      <div class="models">${types.slice(0, 10).map(p => `<a href="shop.html?type=${p.type}"><span class="ic">${p.type}</span>${p.typeKr}</a>`).join("")}</div>
    </section>
    <div class="band"></div>

    ${picks.length ? `<section class="sec" data-reveal>
      <div class="sec-hd"><div><h2>스타일 픽</h2><p>STYLE PICK</p></div><a class="more" href="shop.html">더보기</a></div>
      <div class="hscroll">${picks.map(k => `<a class="pick" href="${k.to}" style="background:${byId(k.id).bg}">
        <img src="${byId(k.id).img}" alt="" loading="lazy">
        <div class="in"><span class="pill">✦ STYLE PICK</span><h3><em>${k.em}</em>${k.t}</h3><span class="go">전체 보기 →</span></div></a>`).join("")}</div>
    </section>` : ""}

    <a class="wide-banner" href="shop.html?sort=new" data-reveal><img src="${M("edit-01")}" alt="" loading="lazy">
      <span class="tx"><small>WINTER ESSENTIALS</small><b>이번 시즌<br>기본 아이템</b><em>니트 · 데님 · 스니커즈 · 토트 →</em></span></a>
    <div class="band"></div>

    ${looks.length ? `<section class="sec" data-reveal>
      <div class="sec-hd"><div><h2>Shop the Look</h2><p>한 장면에 담긴 상품 모아보기</p></div></div>
      <div class="chips" role="tablist" aria-label="룩 선택">${looks.map((l, i) => `<button class="chip${i ? "" : " on"}" role="tab" aria-selected="${!i}" data-look="${i}">${l.name}</button>`).join("")}</div>
      <div class="look" id="look"></div>
    </section>
    <div class="band"></div>` : ""}

    ${deals.length ? `<section class="sec deal-sec" data-reveal>
      <div class="sec-hd"><div><h2>핫딜</h2><p>수량 한정 · 품절 시 종료</p></div><a class="more" href="shop.html?deal=1">전체보기 ›</a></div>
      ${dealEnd ? `<div class="timer" role="timer" aria-label="가장 먼저 끝나는 핫딜 종료까지 남은 시간"><span>${deals.length > 1 ? "가장 빠른 종료까지" : "종료까지"}</span><b id="tD">0</b>일<b id="tH">00</b>:<b id="tM">00</b>:<b id="tS">00</b></div>` : ""}
      <div class="hscroll">${deals.map(p => `<a class="deal" href="${href(p)}">
        <div class="thumb"><img src="${p.img}" alt="${esc(p.name)}" loading="lazy" width="400" height="400"><span class="badge">${p.off}%</span></div>
        <div class="brand">CLEMENT</div><div class="pname">${esc(p.name)}</div>
        <div><s>${won(p.orig)}</s><span class="now">${won(p.price)}</span></div>${endOf(p) ? `<div class="until">${md(p.dealEnd)}까지</div>` : ""}
        <div class="stock"><i><u style="width:${100 - p.stock * 16}%"></u></i><span>남은 ${p.stock}개</span></div></a>`).join("")}</div>
    </section>
    <div class="band"></div>` : ""}

    ${news.length ? `<section class="sec" data-reveal>
      <div class="sec-hd"><div><h2>신상품</h2><p>NEW ARRIVALS</p></div><a class="more" href="shop.html?sort=new">더보기</a></div>
      <div class="hscroll">${news.map(p => `<a class="pick" href="${href(p)}" style="background:${p.bg}">
        <img src="${p.img}" alt="${esc(p.name)}" loading="lazy">
        <span class="who"><i>★</i>NEW</span>
        <div class="in"><div class="brand">${esc(p.en)}</div><h3>${esc(p.name)}</h3><div class="price">${won(p.price)}</div></div></a>`).join("")}</div>
    </section>
    <div class="band"></div>` : ""}

    ${P.length ? `<section class="sec" data-reveal>
      <div class="sec-hd"><div><h2>가격대별 추천</h2><p>예산에 맞춰 골라보세요</p></div><a class="more" id="bandMore" href="shop.html">더 보기</a></div>
      <div class="chips" role="tablist" aria-label="가격대">${BANDS.map((b, i) => `<button class="chip${i === 1 ? " on" : ""}" role="tab" aria-selected="${i === 1}" data-band="${i}">${b.label}</button>`).join("")}</div>
      <div class="grid flush" id="bandGrid"></div>
    </section>
    <div class="band"></div>` : ""}


    <section class="sec" data-reveal>
      <div class="duo">
        <a href="#guide"><img src="${M("edit-02")}" alt="" loading="lazy"><span class="tx"><small>GIFT SERVICE</small><b>선물 포장 서비스</b><em>요청 시 무료로 포장해 드립니다</em></span></a>
        <a href="#about"><img src="${M("edit-03")}" alt="" loading="lazy"><span class="tx"><small>ABOUT</small><b>CLEMENT 이야기</b><em>오래 곁에 두는 것들을 고릅니다</em></span></a>
      </div>
      <ul class="trust">${TRUST.map(([ic, t, s]) => `<li><i>${ic}</i><b>${t}</b><span>${s}</span></li>`).join("")}</ul>
    </section>
    <div class="band"></div>

    <section class="sec" id="guide" aria-labelledby="guideH" data-reveal>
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

  /* ---------- 탭 공통 ---------- */
  const tabset = (attr, draw) => $$(`[${attr}]`).forEach(b => b.addEventListener("click", () => {
    $$(`[${attr}]`).forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b); });
    draw(b.getAttribute(attr));
  }));

  /* 추천 상품 */
  const rankList = $("#rankList");
  if (rankList) { const drawRank = c => { rankList.innerHTML = P.filter(p => c === "전체" || p.cat === c).slice(0, 10).map(rankCard).join(""); rankList.scrollLeft = 0; };
  drawRank("전체"); tabset("data-rank", drawRank); }

  /* Shop the Look */
  const look = $("#look");
  if (look) { const drawLook = i => { const l = looks[i], list = l.ids.map(byId);
    look.innerHTML = `<div class="shot"><img src="${l.img}" alt="${l.name}" loading="lazy"><span class="cap"><b>${l.name}</b>${l.sub}</span></div>
      <ul>${list.map(lookRow).join("")}</ul>
      <div class="look-sum"><span>${list.length}개 합계</span><b>${won(list.reduce((a, p) => a + p.price, 0))}</b></div>`; };
  drawLook(0); tabset("data-look", drawLook); }

  /* 가격대별 추천 */
  const bandGrid = $("#bandGrid"), bandMore = $("#bandMore");
  if (bandGrid) { const drawBand = i => { const b = BANDS[i], list = P.filter(p => p.price >= b.min && (!b.max || p.price < b.max)).slice(0, 4);
    bandGrid.innerHTML = list.length ? list.map(gridCard).join("") : '<p class="empty-note">이 가격대 상품이 아직 없어요</p>';
    bandMore.href = `shop.html?min=${b.min}${b.max ? `&max=${b.max}` : ""}`; };
  drawBand(1); tabset("data-band", drawBand); }

  /* 핫딜 카운트다운: 관리자에서 행사 종료일(dealEnd)을 넣은 상품이 있을 때만, 가장 먼저 끝나는 날 밤 12시까지 */
  const two = n => String(n).padStart(2, "0");
  const tick = () => { const s = Math.max(0, Math.floor((dealEnd - new Date()) / 1000));
    if (!s) { $(".timer")?.remove(); return; }
    $("#tD").textContent = Math.floor(s / 86400); $("#tH").textContent = two(Math.floor(s % 86400 / 3600));
    $("#tM").textContent = two(Math.floor(s % 3600 / 60)); $("#tS").textContent = two(s % 60); };
  if ($("#tD")) { tick(); setInterval(tick, 1000); }

  /* 히어로: 스크롤 스냅 + 자동 넘김 + 진행 막대 */
  const hero = $(".hero"), track = $(".hero-track"), count = $(".hero-count"), bars = $$(".hero-bars i");
  let idx = 0, timer;
  const paint = () => { count.textContent = `${idx + 1} / ${slides.length}`;
    bars.forEach((b, n) => { b.classList.toggle("done", n < idx); b.classList.remove("on"); });
    void hero.offsetWidth; bars[idx].classList.add("on"); };     // 리플로 후 다시 붙여 막대 애니메이션을 처음부터
  const go = i => { const n = (i + slides.length) % slides.length; track.scrollTo({ left: n * track.clientWidth, behavior: calm ? "auto" : "smooth" }); };
  track.addEventListener("scroll", () => { const n = Math.round(track.scrollLeft / track.clientWidth); if (n !== idx) { idx = n; paint(); } }, { passive: true });
  const stop = () => { clearInterval(timer); hero.classList.add("paused"); };
  const play = () => { clearInterval(timer); hero.classList.remove("paused"); if (!calm) { paint(); timer = setInterval(() => go(idx + 1), 4500); } };
  ["pointerdown", "mouseenter", "focusin"].forEach(e => hero.addEventListener(e, stop));
  ["pointerup", "mouseleave", "focusout"].forEach(e => hero.addEventListener(e, play));
  $(".hero-nav.prev").addEventListener("click", () => go(idx - 1));
  $(".hero-nav.next").addEventListener("click", () => go(idx + 1));
  document.addEventListener("visibilitychange", () => document.hidden ? stop() : play());
  paint(); play();

  /* 브랜드 소개 펼치기 */
  const about = $(".about"), ab = $("button", about);
  ab.addEventListener("click", () => { const o = about.classList.toggle("open"); ab.setAttribute("aria-expanded", o); ab.textContent = o ? "접기 ▲" : "자세히 보기 ▼"; });

  /* 스크롤하면 구역이 떠오르듯 나타난다 (모션 줄이기 설정이면 생략) */
  if (!calm && "IntersectionObserver" in window) {
    document.documentElement.classList.add("reveal-on");
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
    $$("[data-reveal]").forEach(el => io.observe(el));
  }

  /* 진입 팝업 (오늘 그만 보기) */
  const today = new Date().toDateString();
  if (deals.length && localStorage.getItem("kl_pop_hide") !== today) {
    // 팝업 프레임(2:1)에는 상품 사진을 잘라내지 않고 통째로 넣고, 남는 좌우는 사진 배경색으로 채운다.
    const d = deals[0];
    document.body.insertAdjacentHTML("beforeend", `<div class="sheet" role="dialog" aria-modal="true" aria-label="핫딜 안내">
      <a href="shop.html?deal=1">
        <div class="vis" style="background:${d.bg}"><img src="${d.img}" alt="${esc(d.name)}" style="object-fit:contain"><span class="pct">${d.off}%</span></div>
        <div class="cap"><span class="pill">탭해서 핫딜 보기 →</span><h3>핫딜 진행 중</h3><p>최대 ${d.off}% 할인${endOf(d) ? ` · ${md(d.dealEnd)}까지` : " · 수량 한정"}</p></div></a>
      <div class="acts"><button data-pop="today">오늘 그만 보기</button><button class="pri" data-pop="close">닫기</button></div></div>`);
    const sheet = $(".sheet"), dim = $(".dim");
    const close = () => { sheet.classList.remove("show"); if (!$(".drawer.show")) dim.classList.remove("show"); };
    setTimeout(() => { sheet.classList.add("show"); dim.classList.add("show"); }, 600);
    sheet.addEventListener("click", e => { const b = e.target.closest("[data-pop]"); if (!b) return;
      if (b.dataset.pop === "today") localStorage.setItem("kl_pop_hide", today); close(); });
    document.addEventListener("dim-click", close);
  }
})();
