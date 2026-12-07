/* 상품 상세: 갤러리 · 구매 정보 · 옵션/수량 · 상세정보 · 리뷰 · 사이즈 · 배송 */
(() => {
  const { P, $, $$, won, esc, byId, I, cart, wish, recent, toast, priceHtml, heartHtml, href } = KL;
  const p = byId(new URLSearchParams(location.search).get("id"));
  const main = $("main");
  if (!p) { main.innerHTML = `<div class="grid"><div class="empty"><b>상품을 찾을 수 없어요</b><a href="shop.html" style="text-decoration:underline">SHOP으로 돌아가기</a></div></div>`; return; }

  document.title = `${p.name} | CLEMENT`;
  const seen = recent.all().filter(x => x.id !== p.id).slice(0, 8);
  recent.push(p.id);
  const sibs = P.filter(x => x.type === p.type);
  const related = P.filter(x => x.cat === p.cat && x.id !== p.id).slice(0, 8);

  // real: tools/shop.py 로 등록한 실제 상품. 사진·옵션·소재·리뷰를 상품 데이터에서 가져오고 샘플 문구를 쓰지 않는다.
  const real = !!p.real;

  /* ---- 카테고리별 내용 (샘플 상품용 문구) ---- */
  const OPT = real
    ? (p.sizes && p.sizes.length ? { label: p.sizeLabel || (p.cat === "신발" ? "사이즈 (mm)" : "사이즈"), list: p.sizes } : null)
    : { "신발": { label: "사이즈 (mm)", list: [230, 240, 250, 260, 270, 280] }, "의류": { label: "사이즈", list: ["S", "M", "L", "XL"] } }[p.cat];
  const sizes = OPT ? OPT.list : ["FREE"];
  const soldAll = KL.allSold(p);   // 품절 판단은 app.js 공용 규칙 (KL.isSold)
  const POINTS = real ? (p.points || []) : {
    "가방": [["소재", "쓸수록 부드럽게 길드는 가죽"], ["수납", "내부 포켓과 넉넉한 공간"], ["마감", "손으로 정리한 엣지 코트"]],
    "신발": [["착화감", "쿠션 인솔로 편안한 착화감"], ["아웃솔", "미끄럼을 줄인 러버 아웃솔"], ["소재", "발에 맞게 길드는 어퍼"]],
    "의류": [["원단", "탄탄하고 부드러운 원단"], ["핏", "어깨선이 편안한 레귤러 핏"], ["관리", "드라이클리닝 권장"]],
    "시계·주얼리": [["소재", "변색에 강한 스틸 · 도금"], ["착용감", "가볍고 매끈한 마감"], ["구성", "전용 케이스 포함"]],
    "액세서리": [["소재", "촉감 좋은 천연 소재"], ["활용", "사계절 두루 쓰는 기본 아이템"], ["구성", "선물 포장 가능"]],
  }[p.cat];
  const SPEC = real ? (p.spec || []) : {
    "가방": [["소재", "소가죽 · 면 안감"], ["크기", "가로 28 × 세로 21 × 폭 11 cm"], ["구성", "본품 · 더스트백"]],
    "신발": [["소재", "가죽 어퍼 · 러버 아웃솔"], ["굽 높이", "약 3 cm"], ["구성", "본품 · 슈백"]],
    "의류": [["소재", "울 80% · 나일론 20%"], ["핏", "레귤러"], ["세탁", "드라이클리닝"]],
    "시계·주얼리": [["소재", "스테인리스 스틸 · 14K 도금"], ["크기", "프리 사이즈"], ["구성", "본품 · 케이스"]],
    "액세서리": [["소재", "천연 소재"], ["크기", "프리 사이즈"], ["구성", "본품 · 선물 박스"]],
  }[p.cat];
  const REVIEWS = {
    "가방": ["사진보다 실물 색감이 더 차분해서 마음에 들어요. 수납도 생각보다 넉넉합니다.", "가죽이 탄탄해서 모양이 잘 잡혀요. 출근용으로 매일 들고 있습니다.", "포장이 꼼꼼했고 배송도 빨랐어요. 끈 길이가 딱 좋습니다."],
    "신발": ["정사이즈로 주문했는데 잘 맞아요. 처음 신은 날부터 편했습니다.", "발볼이 넓은 편이라 한 사이즈 올렸더니 딱 맞네요.", "어떤 바지에도 잘 어울려서 손이 자주 갑니다."],
    "의류": ["핏이 깔끔해서 어디에나 걸치기 좋아요. 평소 사이즈로 맞습니다.", "원단이 생각보다 도톰하고 마감이 좋습니다.", "색감이 화면과 거의 같아요. 길이도 적당합니다."],
    "시계·주얼리": ["과하지 않아서 매일 차기 좋아요. 선물용으로도 괜찮습니다.", "마감이 매끈하고 무게감이 적당해요.", "케이스가 예뻐서 선물했는데 반응이 좋았어요."],
    "액세서리": ["소재가 부드럽고 마감이 깔끔합니다.", "실물이 더 고급스러워요. 재구매 의사 있습니다.", "선물 포장으로 받았는데 구성이 좋았어요."],
  }[p.cat];

  const avg = 4.4 + (p.reviews % 6) / 10;
  const dist = [0.72, 0.18, 0.07, 0.02, 0.01].map(r => Math.round(r * p.reviews));
  const star = (n, size = 13) => `<span class="stars" aria-label="별점 ${n}점">${[1, 2, 3, 4, 5].map(i => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${i <= Math.round(n) ? "currentColor" : "#ddd"}"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z"/></svg>`).join("")}</span>`;
  const point = Math.round(p.price * 0.01 / 10) * 10;

  // 갤러리: 실제 상품은 등록한 사진 전부 / 샘플은 전체 컷 1장 + 같은 사진을 확대한 디테일 컷 2장
  const SHOTS = real && p.imgs && p.imgs.length
    ? p.imgs.map((src, i) => ({ label: i ? `사진 ${i + 1}` : "전체", css: "", src }))
    : (() => { const cy = p.fy * 100, dh = p.fh * 22;
      return [{ label: "전체", css: "" }, { label: "디테일 1", css: `transform:scale(2);transform-origin:40% ${Math.round(cy - dh)}%` }, { label: "디테일 2", css: `transform:scale(2);transform-origin:60% ${Math.round(cy + dh)}%` }]; })();
  const img = (css, alt, extra = "", src = p.img) => `<img src="${src}" alt="${alt}" style="${css}" ${extra}>`;
  const shot = (s, alt, extra) => img(s.css, alt, extra, s.src || p.img);
  const mini = x => `<a class="rank-card mini" href="${href(x)}"><div class="thumb">${x.off ? `<span class="flag deal-f">${x.off}%</span>` : ""}<img src="${x.img}" alt="${esc(x.name)}" loading="lazy">${heartHtml(x)}</div>
      <div class="brand">${esc(x.en)}</div><div class="pname">${esc(x.name)}</div>${priceHtml(x)}</a>`;

  main.innerHTML = `
    <nav class="crumb" aria-label="현재 위치"><a href="index.html">홈</a><i>›</i><a href="shop.html?cat=${p.cat}">${p.cat}</a><i>›</i><a href="shop.html?type=${p.type}">${esc(p.typeKr)}</a></nav>

    <section class="gal" aria-label="상품 사진" style="background:${p.bg}">
      <div class="gal-track">${SHOTS.map((s, i) => `<div>${shot(s, i ? "" : esc(p.name), i ? 'loading="lazy"' : 'fetchpriority="high"')}</div>`).join("")}</div>
      <div class="gal-count" aria-hidden="true">1 / ${SHOTS.length}</div>
      <div class="gal-badges">${KL.allSold(p) ? '<span class="sold">품절</span>' : ""}${p.isNew ? '<span class="nw">NEW</span>' : ""}${p.off ? '<span class="hot">HOT DEAL</span>' : ""}${p.rank <= 10 ? `<span>랭킹 ${p.rank}위</span>` : ""}</div>
    </section>
    <div class="gal-thumbs" role="tablist" aria-label="사진 선택">${SHOTS.map((s, i) => `<button role="tab" aria-selected="${!i}" class="${i ? "" : "on"}" data-shot="${i}" aria-label="${s.label}" style="background:${p.bg}">${shot(s, "")}</button>`).join("")}</div>

    <section class="pd">
      <div class="pd-top"><div class="brand">CLEMENT · ${esc(p.en)}</div>
        <button class="share" aria-label="공유하기"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4M8 7.5 12 3.5l4 4M5 12v7h14v-7"/></svg></button></div>
      <h1>${esc(p.name)}</h1>
      ${real ? `<a class="rating" href="#review"><span>아직 리뷰가 없어요 ›</span></a>` : `<a class="rating" href="#review">${star(avg)}<b>${avg.toFixed(1)}</b><span>리뷰 ${p.reviews}건 ›</span></a>`}
      ${priceHtml(p)}
      ${p.off ? `<div class="deal-left">핫딜 진행 중 · 남은 수량 ${p.stock}개</div>` : ""}
    </section>

    <dl class="benefit">
      <div><dt>배송</dt><dd><b>무료배송</b> · 결제 후 2~3영업일 내 출고</dd></div>
      <div><dt>적립</dt><dd>구매 확정 시 <b>${won(point)}</b> 적립 (1%)</dd></div>
      <div><dt>교환</dt><dd>수령 후 7일 이내 · 사이즈 교환 1회 무료</dd></div>
      <div><dt>컬러</dt><dd><i class="sw" style="background:${p.hex}"></i>${esc(p.color)}</dd></div>
    </dl>

    ${sibs.length > 1 ? `<section class="opt"><h3>같은 종류 상품<span>${esc(p.typeKr)} ${sibs.length}개</span></h3>
      <div class="colors">${sibs.map(s => `<a href="product.html?id=${s.id}" class="${s.id === p.id ? "on" : ""}" title="${esc(s.name)}"${s.id === p.id ? ' aria-current="true"' : ""}><div class="thumb"><img src="${s.img}" alt="${esc(s.name)}" loading="lazy"></div></a>`).join("")}</div></section>` : ""}
    <section class="opt"><h3>${OPT ? OPT.label : "옵션"}<span id="sizeLabel">${OPT ? "선택해 주세요" : "FREE"}</span></h3>
      <div class="sizes" role="radiogroup" aria-label="옵션">${sizes.map(s => `<button role="radio" aria-checked="${!OPT}" class="${OPT ? "" : "on"}" data-size="${esc(s)}" ${KL.isSold(p, s) ? "disabled" : ""}>${esc(s)}</button>`).join("")}</div>
      <div class="qtyrow"><span>수량</span><div class="qty"><button data-q="-1" aria-label="수량 줄이기">−</button><span id="qty" aria-live="polite">1</span><button data-q="1" aria-label="수량 늘리기">+</button></div></div>
      <div class="total"><span>총 상품 금액</span><b id="total">${won(p.price)}</b></div>
    </section>
    <div class="band"></div>

    <nav class="ptabs" aria-label="상품 정보 탭"><a href="#detail" class="on">상세정보</a><a href="#review">리뷰 ${p.reviews}</a><a href="#size">사이즈</a><a href="#ship">배송·교환</a></nav>

    <section class="dt" id="detail">
      <div class="lead"><div class="eyebrow">${esc(p.en)}</div><h2>${esc(p.desc)}</h2>
        ${real ? (p.detail ? `<p>${esc(p.detail)}</p>` : "") : `<p>${esc(p.typeKr)} 본연의 형태에 집중해 장식을 덜어냈습니다. 오래 두고 쓸수록 손에 익는 ${esc(p.color)} 컬러입니다.</p>`}</div>
      <div class="shot" style="background:${p.bg}">${img("", esc(p.name), 'loading="lazy"')}</div>
      ${POINTS.length ? `<div class="points">${POINTS.map(([t, s], i) => `<div><em>0${i + 1}</em><b>${esc(t)}</b><span>${esc(s)}</span></div>`).join("")}</div>` : ""}
      ${SHOTS.length > 1 ? `<div class="crops">${SHOTS.slice(1).map(s => `<div style="background:${p.bg}">${shot(s, "", 'loading="lazy"')}</div>`).join("")}</div>` : ""}
      <h3 class="sub">상품 정보</h3>
      <table class="spec"><tr><th>상품명</th><td>${esc(p.name)}</td></tr><tr><th>분류</th><td>${p.cat} · ${esc(p.typeKr)}</td></tr><tr><th>컬러</th><td>${esc(p.color)}</td></tr>
        ${SPEC.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}<tr><th>제조국</th><td>${real ? esc(p.origin) : "상품 등록 시 표기"}</td></tr></table>
      ${real ? "" : '<p class="note">디자인 시안용 가상 상품입니다. 사진은 AI로 생성했고, 설명·치수·소재·리뷰는 모두 샘플 문구입니다.</p>'}
    </section>
    <div class="band"></div>

    <section class="sec" id="review">${real ? `
      <div class="sec-hd"><div><h2>리뷰 0</h2><p>아직 등록된 리뷰가 없어요</p></div></div>` : `
      <div class="sec-hd"><div><h2>리뷰 ${p.reviews}</h2><p>샘플 리뷰 · 실제 구매 후기가 아닙니다</p></div><a class="more" href="#" data-soon="리뷰 전체보기">전체보기</a></div>
      <div class="rv-sum"><div class="rv-avg"><b>${avg.toFixed(1)}</b>${star(avg, 14)}</div>
        <ul class="rv-bars">${dist.map((n, i) => `<li><span>${5 - i}점</span><i><u style="width:${Math.round(n / p.reviews * 100)}%"></u></i><span>${n}</span></li>`).join("")}</ul></div>
      <ul class="rv">${REVIEWS.map((t, i) => `<li><div class="rv-hd">${star(5 - (i === 2 ? 1 : 0))}<b>${["김**", "이**", "박**"][i]}</b><time>2026.11.${28 - i * 6}</time></div>
        <div class="rv-opt">옵션 · ${OPT ? sizes[(i + 2) % sizes.length] : "FREE"} / ${esc(p.color)}</div><p>${t}</p></li>`).join("")}</ul>`}
      <a class="btn-line" href="#" data-soon="리뷰 작성">리뷰 작성하기</a>
    </section>
    <div class="band"></div>

    <section class="sec" id="size">
      <div class="sec-hd"><div><h2>사이즈 가이드</h2>${real ? "" : "<p>참고용 샘플 수치</p>"}</div></div>
      <div class="acc"><div class="body" style="padding:0">${real
        ? `<p>${esc(p.sizeNote || (OPT ? "정확한 치수는 위 상품 정보 표를 참고해 주세요. 사이즈 문의는 1:1 문의로 남겨 주세요." : "단일 사이즈 상품입니다. 치수는 위 상품 정보 표를 참고해 주세요."))}</p>`
        : p.cat === "신발"
        ? `<table><tr><th>mm</th>${sizes.map(s => `<td>${s}</td>`).join("")}</tr><tr><th>EU</th>${sizes.map(s => `<td>${35 + (s - 220) / 10 * 1.5}</td>`).join("")}</tr></table><p style="margin-top:10px">발볼이 넓은 편이면 한 사이즈 업을 권장합니다.</p>`
        : p.cat === "의류"
          ? `<table><tr><th>사이즈</th><td>S</td><td>M</td><td>L</td><td>XL</td></tr><tr><th>가슴단면 cm</th><td>52</td><td>55</td><td>58</td><td>61</td></tr><tr><th>총장 cm</th><td>66</td><td>68</td><td>70</td><td>72</td></tr></table><p style="margin-top:10px">측정 방법에 따라 1~2cm 오차가 있을 수 있습니다.</p>`
          : `<p>단일 사이즈 상품입니다. 치수는 위 상품 정보 표를 참고해 주세요.</p>`}</div></div>
    </section>
    <div class="band"></div>

    <section class="sec" id="ship">
      <div class="sec-hd"><div><h2>배송 · 교환 · 반품</h2></div></div>
      <ul class="ship"><li><b>배송</b>전 상품 무료배송 · 결제 후 2~3영업일 내 출고 · 출고 후 1~2일 소요</li>
        <li><b>교환</b>수령 후 7일 이내 신청 · 사이즈 교환 1회 무료</li>
        <li><b>반품</b>수령 후 7일 이내 신청 · 사용 흔적이 있으면 제한될 수 있습니다</li>
        <li><b>문의</b><a href="#" data-soon="1:1 문의" style="text-decoration:underline">1:1 문의 남기기</a></li></ul>
    </section>

    ${related.length ? `<div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>함께 보면 좋은 상품</h2><p>${p.cat} 카테고리</p></div><a class="more" href="shop.html?cat=${p.cat}">더 보기</a></div><div class="hscroll">${related.map(mini).join("")}</div></section>` : ""}
    ${seen.length ? `<div class="band"></div><section class="sec"><div class="sec-hd"><div><h2>최근 본 상품</h2></div></div><div class="hscroll">${seen.map(mini).join("")}</div></section>` : ""}`;

  $(".wrap").classList.add("has-buybar");
  document.body.insertAdjacentHTML("beforeend", `<div class="buybar">
    <button class="heart${wish.has(p.id) ? " on" : ""}" data-wish="${p.id}" aria-label="찜하기" aria-pressed="${wish.has(p.id)}">${I.heart}</button>
    ${soldAll ? '<button class="b buy" disabled>품절된 상품입니다</button></div>' : '<button class="b cart" id="addCart">장바구니</button><button class="b buy" id="buyNow">바로 구매</button></div>'}`);

  /* ---- 갤러리 ---- */
  const track = $(".gal-track"), thumbs = $$("[data-shot]"), count = $(".gal-count");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  track.addEventListener("scroll", () => {
    const i = Math.round(track.scrollLeft / track.clientWidth);
    count.textContent = `${i + 1} / ${SHOTS.length}`;
    thumbs.forEach((b, n) => { b.classList.toggle("on", n === i); b.setAttribute("aria-selected", n === i); });
  }, { passive: true });
  thumbs.forEach(b => b.addEventListener("click", () => track.scrollTo({ left: +b.dataset.shot * track.clientWidth, behavior: calm ? "auto" : "smooth" })));

  /* ---- 옵션 · 수량 ---- */
  let size = OPT ? null : "FREE", qty = 1;
  $$("[data-size]").forEach(b => b.addEventListener("click", () => {
    size = b.dataset.size; $("#sizeLabel").textContent = size;
    $$("[data-size]").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); });
  }));
  $$(".qtyrow [data-q]").forEach(b => b.addEventListener("click", () => {
    qty = Math.max(1, Math.min(9, qty + +b.dataset.q)); $("#qty").textContent = qty; $("#total").textContent = won(p.price * qty);
  }));
  const need = () => { if (size) return true; toast("사이즈를 선택해 주세요"); $(".sizes").scrollIntoView({ behavior: calm ? "auto" : "smooth", block: "center" }); return false; };
  $("#addCart")?.addEventListener("click", () => { if (!need() || !cart.add(p.id, String(size), qty)) return; toast(`장바구니에 ${qty}개 담았어요`); });
  $("#buyNow")?.addEventListener("click", () => { if (!need() || !cart.add(p.id, String(size), qty)) return; location.href = "cart.html"; });

  /* ---- 공유 ---- */
  $(".share").addEventListener("click", async () => {
    try {
      if (navigator.share) await navigator.share({ title: document.title, url: location.href });
      else { await navigator.clipboard.writeText(location.href); toast("링크를 복사했어요"); }
    } catch { /* 사용자가 공유를 취소한 경우 */ }
  });

  /* ---- 정보 탭: 헤더 아래에 붙고, 보고 있는 구역을 표시 ---- */
  const hd = $(".hd"), tabs = $$(".ptabs a"), secs = tabs.map(a => $(a.getAttribute("href")));
  const setTop = () => document.documentElement.style.setProperty("--hd", hd.offsetHeight + "px");
  setTop(); addEventListener("resize", setTop);
  const mark = () => {
    const line = hd.offsetHeight + $(".ptabs").offsetHeight + 12;
    let cur = 0; secs.forEach((s, i) => { if (s.getBoundingClientRect().top <= line) cur = i; });
    tabs.forEach((a, i) => { a.classList.toggle("on", i === cur); i === cur ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current"); });
  };
  addEventListener("scroll", mark, { passive: true }); mark();
})();
