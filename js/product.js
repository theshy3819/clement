/* 상품 상세: 컬러 · 사이즈 · 장바구니 */
(() => {
  const { P, $, $$, won, esc, byId, I, cart, wish, recent, toast, priceHtml, gridCard } = KL;
  const p = byId(new URLSearchParams(location.search).get("id"));
  const main = $("main");
  if (!p) { main.innerHTML = `<div class="grid"><div class="empty"><b>상품을 찾을 수 없어요</b><a href="shop.html" style="text-decoration:underline">SHOP으로 돌아가기</a></div></div>`; return; }

  document.title = `${p.name} | KLEMAN`;
  recent.push(p.id);
  const sibs = P.filter(x => x.model === p.model);
  const related = P.filter(x => x.cat === p.cat && x.model !== p.model).slice(0, 4);
  const SIZES = [39, 40, 41, 42, 43, 44, 45, 46];
  const soldOut = new Set([SIZES[p.rank % 8], SIZES[(p.rank * 3) % 8]].filter((_, i) => i < 1 + (p.rank % 2)));  // 샘플 품절
  let size = null;

  main.innerHTML = `
    <div class="pd-img"><img src="${p.img}" alt="${esc(p.name)}" width="800" height="800" fetchpriority="high"></div>
    <section class="pd">
      <div class="brand">KLEMAN</div><h1>${esc(p.name)}</h1><div class="en">${esc(p.en)} · ${p.cat}</div>
      ${priceHtml(p)}
      <div class="perks"><span>무료배송</span><span>사이즈 교환 1회 무료</span><span>리뷰 ${p.reviews}건</span>${p.off ? `<span style="color:var(--hot)">핫딜 · 남은 ${p.stock}개</span>` : ""}</div>
    </section>
    ${sibs.length > 1 ? `<section class="opt"><h3>컬러 · 소재<span>${esc(p.color || p.name)}</span></h3>
      <div class="colors">${sibs.map(s => `<a href="product.html?id=${s.id}" class="${s.id === p.id ? "on" : ""}" title="${esc(s.name)}"${s.id === p.id ? ' aria-current="true"' : ""}><div class="thumb"><img src="${s.img}" alt="${esc(s.name)}" loading="lazy"></div></a>`).join("")}</div></section>` : ""}
    <section class="opt"><h3>사이즈 (EU)<span id="sizeLabel">선택해 주세요</span></h3>
      <div class="sizes" role="radiogroup" aria-label="사이즈">${SIZES.map(s => `<button role="radio" aria-checked="false" data-size="${s}" ${soldOut.has(s) ? "disabled" : ""}>${s}</button>`).join("")}</div></section>
    <section class="acc">
      <details open><summary>상품 정보</summary><div class="body">${esc(p.modelKr)}(${esc(p.model)}) 라인의 ${p.cat}${p.color ? ` · ${esc(p.color)} 컬러` : ""}입니다. 통가죽 어퍼와 두툼한 러버 아웃솔 구성으로, 워크웨어부터 슬랙스까지 폭넓게 어울립니다.<br>※ 데모 사이트의 샘플 설명입니다.</div></details>
      <details><summary>사이즈 가이드</summary><div class="body"><table><tr><th>EU</th>${SIZES.map(s => `<td>${s}</td>`).join("")}</tr><tr><th>mm</th>${SIZES.map(s => `<td>${245 + (s - 39) * 5}</td>`).join("")}</tr></table><p style="margin-top:8px">발볼이 넓은 편이면 반 사이즈 업을 권장합니다. (참고용 환산표)</p></div></details>
      <details><summary>배송 · 교환 · 반품</summary><div class="body">전 상품 무료배송 · 결제 후 2~3영업일 내 출고됩니다.<br>수령 후 7일 이내 교환·반품 신청이 가능하며, 착용 흔적이 있는 경우 제한될 수 있습니다.</div></details>
    </section>
    ${related.length ? `<div class="band"></div><section class="sec" style="padding-bottom:0"><div class="sec-hd"><div><h2>함께 보면 좋은 상품</h2></div><a class="more" href="shop.html?cat=${p.cat}">더 보기</a></div></section><div class="grid">${related.map(gridCard).join("")}</div>` : ""}`;

  $(".wrap").classList.add("has-buybar");
  document.body.insertAdjacentHTML("beforeend", `<div class="buybar">
    <button class="heart${wish.has(p.id) ? " on" : ""}" data-wish="${p.id}" aria-label="찜하기" aria-pressed="${wish.has(p.id)}">${I.heart}</button>
    <button class="b cart" id="addCart">장바구니</button><button class="b buy" id="buyNow">바로 구매</button></div>`);

  $$("[data-size]").forEach(b => b.addEventListener("click", () => {
    size = +b.dataset.size; $("#sizeLabel").textContent = `EU ${size}`;
    $$("[data-size]").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); });
  }));
  const need = () => { if (size) return true; toast("사이즈를 선택해 주세요"); $(".sizes").scrollIntoView({ behavior: "smooth", block: "center" }); return false; };
  $("#addCart").addEventListener("click", () => { if (!need()) return; cart.add(p.id, size); toast("장바구니에 담았어요"); });
  $("#buyNow").addEventListener("click", () => { if (!need()) return; cart.add(p.id, size); location.href = "cart.html"; });
})();
