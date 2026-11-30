/* 상품 상세: 옵션(사이즈) · 장바구니 */
(() => {
  const { P, $, $$, esc, byId, I, cart, wish, recent, toast, priceHtml, gridCard } = KL;
  const p = byId(new URLSearchParams(location.search).get("id"));
  const main = $("main");
  if (!p) { main.innerHTML = `<div class="grid"><div class="empty"><b>상품을 찾을 수 없어요</b><a href="shop.html" style="text-decoration:underline">SHOP으로 돌아가기</a></div></div>`; return; }

  document.title = `${p.name} | CLEMENT`;
  recent.push(p.id);
  const sibs = P.filter(x => x.type === p.type);
  const related = P.filter(x => x.cat === p.cat && x.id !== p.id).slice(0, 4);

  // 카테고리별 옵션: 신발은 mm, 의류는 S~XL, 그 외는 단일 옵션
  const OPT = { "신발": { label: "사이즈 (mm)", list: [230, 240, 250, 260, 270, 280] }, "의류": { label: "사이즈", list: ["S", "M", "L", "XL"] } }[p.cat];
  const sizes = OPT ? OPT.list : ["FREE"];
  const soldOut = OPT ? new Set([sizes[p.rank % sizes.length]]) : new Set();   // 샘플 품절
  let size = OPT ? null : "FREE";

  const guide = p.cat === "신발"
    ? `<table><tr><th>mm</th>${sizes.map(s => `<td>${s}</td>`).join("")}</tr><tr><th>EU</th>${sizes.map(s => `<td>${35 + (s - 220) / 10 * 1.5}</td>`).join("")}</tr></table><p style="margin-top:8px">발볼이 넓은 편이면 한 사이즈 업을 권장합니다. (참고용 환산표)</p>`
    : p.cat === "의류"
      ? `<table><tr><th>사이즈</th><td>S</td><td>M</td><td>L</td><td>XL</td></tr><tr><th>가슴단면 cm</th><td>52</td><td>55</td><td>58</td><td>61</td></tr><tr><th>총장 cm</th><td>66</td><td>68</td><td>70</td><td>72</td></tr></table><p style="margin-top:8px">측정 방법에 따라 1~2cm 오차가 있을 수 있습니다. (샘플 수치)</p>`
      : `단일 사이즈 상품입니다. 상세 치수는 상품 정보에 표기됩니다. (샘플 문구)`;

  main.innerHTML = `
    <div class="pd-img" style="background:${p.bg || ""}"><img src="${p.img}" alt="${esc(p.name)}" width="900" height="900" fetchpriority="high"></div>
    <section class="pd">
      <div class="brand">CLEMENT</div><h1>${esc(p.name)}</h1><div class="en">${esc(p.en)} · ${p.cat}</div>
      ${priceHtml(p)}
      <div class="perks"><span>무료배송</span><span>교환 1회 무료</span><span>리뷰 ${p.reviews}건</span>${p.off ? `<span style="color:var(--hot)">핫딜 · 남은 ${p.stock}개</span>` : ""}</div>
    </section>
    ${sibs.length > 1 ? `<section class="opt"><h3>같은 종류 상품<span>${esc(p.typeKr)}</span></h3>
      <div class="colors">${sibs.map(s => `<a href="product.html?id=${s.id}" class="${s.id === p.id ? "on" : ""}" title="${esc(s.name)}"${s.id === p.id ? ' aria-current="true"' : ""}><div class="thumb"><img src="${s.img}" alt="${esc(s.name)}" loading="lazy"></div></a>`).join("")}</div></section>` : ""}
    <section class="opt"><h3>${OPT ? OPT.label : "옵션"}<span id="sizeLabel">${OPT ? "선택해 주세요" : "FREE"}</span></h3>
      <div class="sizes" role="radiogroup" aria-label="옵션">${sizes.map(s => `<button role="radio" aria-checked="${!OPT}" class="${OPT ? "" : "on"}" data-size="${s}" ${soldOut.has(s) ? "disabled" : ""}>${s}</button>`).join("")}</div></section>
    <section class="acc">
      <details open><summary>상품 정보</summary><div class="body">${esc(p.typeKr)} · ${esc(p.color)} 컬러. ${esc(p.desc || "")}<br>※ 디자인 시안용 가상 상품이며, 설명은 샘플 문구입니다.</div></details>
      <details><summary>사이즈 가이드</summary><div class="body">${guide}</div></details>
      <details><summary>배송 · 교환 · 반품</summary><div class="body">전 상품 무료배송 · 결제 후 2~3영업일 내 출고됩니다.<br>수령 후 7일 이내 교환·반품 신청이 가능합니다. (샘플 문구)</div></details>
    </section>
    ${related.length ? `<div class="band"></div><section class="sec" style="padding-bottom:0"><div class="sec-hd"><div><h2>함께 보면 좋은 상품</h2></div><a class="more" href="shop.html?cat=${p.cat}">더 보기</a></div></section><div class="grid">${related.map(gridCard).join("")}</div>` : ""}`;

  $(".wrap").classList.add("has-buybar");
  document.body.insertAdjacentHTML("beforeend", `<div class="buybar">
    <button class="heart${wish.has(p.id) ? " on" : ""}" data-wish="${p.id}" aria-label="찜하기" aria-pressed="${wish.has(p.id)}">${I.heart}</button>
    <button class="b cart" id="addCart">장바구니</button><button class="b buy" id="buyNow">바로 구매</button></div>`);

  $$("[data-size]").forEach(b => b.addEventListener("click", () => {
    size = b.dataset.size; $("#sizeLabel").textContent = size;
    $$("[data-size]").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", x === b); });
  }));
  const need = () => { if (size) return true; toast("사이즈를 선택해 주세요"); $(".sizes").scrollIntoView({ behavior: "smooth", block: "center" }); return false; };
  $("#addCart").addEventListener("click", () => { if (!need()) return; cart.add(p.id, String(size)); toast("장바구니에 담았어요"); });
  $("#buyNow").addEventListener("click", () => { if (!need()) return; cart.add(p.id, String(size)); location.href = "cart.html"; });
})();
