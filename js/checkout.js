/* 주문 · 결제: 배송지 입력 · 할인 · 결제 수단 · 약관 동의
   LIVE(쇼핑몰 서버 + 토스페이먼츠 연결됨)이면 실제 주문 · 결제, 아니면 시안(실제 결제 · 전송 없음) */
(() => {
  const { $, $$, won, esc, byId, I, cart, toast, href, RULES } = KL;
  const LIVE = !!(window.SHOP && SHOP.on && SHOP.tossClientKey && window.TossPayments);
  const site = location.href.replace(/[^/?#]*([?#].*)?$/, "");
  const qs = new URLSearchParams(location.search);
  if (qs.get("fail")) setTimeout(() => toast(qs.get("message") || "결제가 완료되지 않았어요"), 300);
  const main = $("main");
  const mem = { get: (k, d) => { try { return JSON.parse(sessionStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  const key = i => `${i.id}|${i.size}`;
  const round10 = n => Math.round(n / 10) * 10;
  const steps = n => `<ol class="steps" aria-label="주문 단계">${["장바구니", "주문 · 결제", "주문 완료"].map((t, i) => `<li class="${i === n ? "on" : i < n ? "done" : ""}"${i === n ? ' aria-current="step"' : ""}><b>${i < n ? "✓" : i + 1}</b>${t}</li>`).join("")}</ol>`;

  // 장바구니에서 선택한 상품만 주문한다
  const off = new Set(mem.get("kl_uncheck", []));
  const items = cart.items().filter(i => !off.has(key(i)) && !KL.isSold(byId(i.id), i.size));   // 품절된 옵션은 주문하지 않는다
  if (!items.length) {
    main.innerHTML = `${steps(1)}<div class="ct-empty"><i>${I.bag}</i><b>주문할 상품이 없어요</b><p>장바구니에서 상품을 선택해 주세요.</p>
      <div><a class="btn-dark" href="cart.html">장바구니로 가기</a><a class="btn-line" href="shop.html">상품 보러 가기</a></div></div>`;
    return;
  }

  let HAVE_PT = LIVE ? 0 : 10000;   // 시안: 샘플 보유 적립금 / LIVE: 회원 적립금 (비회원 0)
  let member = null, myCoupons = [];
  const PAYS = [["card", "신용 · 체크카드", "일시불 또는 할부"], ["easy", "간편결제", "등록한 결제 수단으로"], ["bank", "실시간 계좌이체", "은행 앱으로 이체"], ["vbank", "무통장입금", "24시간 이내 입금"]];
  const MEMOS = ["요청사항 없음", "문 앞에 놓아 주세요", "경비실에 맡겨 주세요", "배송 전 연락 주세요", "직접 입력"];
  const AGREES = [["a1", true, "주문 상품과 결제 정보를 확인했습니다"], ["a2", true, "개인정보 수집 · 이용에 동의합니다"], ["a3", false, "혜택 · 이벤트 알림 수신에 동의합니다"]];
  const state = { coupon: LIVE ? false : mem.get("kl_coupon", false), couponId: null, gift: mem.get("kl_gift", false), usePt: 0, pay: "card" };
  // LIVE 쿠폰 할인: 서버(pricing.ts)와 같은 규칙. 최종 금액은 서버가 다시 계산한다
  const couponOf = sub => { const c = myCoupons.find(x => x.id === state.couponId); if (!c || sub < c.min_order) return 0;
    let v = c.rate > 0 ? round10(sub * c.rate) : c.amount; if (c.max_discount) v = Math.min(v, c.max_discount); return Math.min(v, sub - 100); };

  const calc = () => {
    const sum = fn => items.reduce((a, i) => a + fn(byId(i.id)) * i.qty, 0);
    const goods = sum(p => p.orig || p.price), sub = sum(p => p.price), dealOff = goods - sub;
    const couponOff = LIVE ? couponOf(sub) : state.coupon ? round10(sub * RULES.COUPON) : 0;
    const maxPt = Math.max(0, Math.min(HAVE_PT, sub - couponOff - (LIVE ? 100 : 0)));
    const ptOff = Math.max(0, Math.min(maxPt, Math.floor(state.usePt / 10) * 10));
    const total = sub - couponOff - ptOff;
    return { goods, sub, dealOff, couponOff, ptOff, maxPt, total, qty: items.reduce((a, i) => a + i.qty, 0),
      earn: LIVE && !member ? 0 : round10(total * RULES.POINT) + (sub >= RULES.BONUS ? RULES.BONUS_PT : 0) };
  };
  const fld = (id, label, attrs, req = true) => `<div class="fld"><label for="${id}">${label}${req ? '<em aria-hidden="true">*</em>' : ""}</label>
      <input id="${id}" name="${id}" ${attrs} ${req ? 'required aria-required="true"' : ""}><p class="err" id="e-${id}" role="alert"></p></div>`;

  main.innerHTML = `${steps(1)}
    <div class="page-hd"><h1>주문 · 결제</h1>${LIVE ? "" : "<p>시안 화면입니다. 실제로 결제되지 않으며 입력한 정보는 어디에도 전송되지 않습니다.</p>"}</div>
    <form id="order" novalidate>
      <details class="ck-items" open><summary><span>주문 상품</span><b>${items.length}종 · ${calc().qty}개</b></summary>
        <ul>${items.map(i => { const p = byId(i.id); return `<li><a class="thumb" href="${href(p)}"><img src="${p.img}" alt=""></a>
          <div><span class="brand">${esc(p.en)}</span><span class="pname">${esc(p.name)}</span><span class="meta">${esc(String(i.size))} · ${esc(p.color)} · ${i.qty}개</span></div>
          <b>${won(p.price * i.qty)}</b></li>`; }).join("")}</ul></details>
      <div class="band"></div>

      <section class="sec"><div class="sec-hd"><div><h2>배송지</h2><p><em class="req">*</em> 표시는 필수 입력입니다</p></div></div>
        ${fld("name", "받는 분", 'type="text" autocomplete="name" placeholder="이름"')}
        ${fld("tel", "연락처", 'type="tel" inputmode="numeric" autocomplete="tel" placeholder="010-0000-0000"')}
        <div class="fld"><label for="zip">우편번호</label><div class="with-btn"><input id="zip" name="zip" type="text" inputmode="numeric" autocomplete="postal-code" placeholder="우편번호" maxlength="5">
          <button type="button" class="btn-sm" data-soon="주소 검색">주소 검색</button></div></div>
        ${fld("addr1", "주소", 'type="text" autocomplete="address-line1" placeholder="도로명 주소"')}
        ${fld("addr2", "상세 주소", 'type="text" autocomplete="address-line2" placeholder="동 · 호수"', false)}
        <div class="fld"><label for="memo">배송 요청사항</label><select id="memo" name="memo">${MEMOS.map(m => `<option>${m}</option>`).join("")}</select>
          <input id="memoText" name="memoText" type="text" placeholder="요청사항을 입력해 주세요" maxlength="50" aria-label="배송 요청사항 직접 입력" hidden></div>
      </section>
      <div class="band"></div>

      <section class="sec ct-opts"><div class="sec-hd"><div><h2>할인 · 적립금</h2></div></div>
        <p class="help" id="guestHelp" hidden><a href="login.html?next=checkout.html">로그인</a>하면 쿠폰과 적립금을 쓸 수 있어요.</p>
        <div class="opt-row" id="couponRow"><div><b>쿠폰</b><span id="couponTxt">WELCOME 10% · 신규 가입 쿠폰 (샘플)</span></div>
          ${LIVE ? '<select id="couponSel" aria-label="쿠폰 선택"></select>' : '<button type="button" class="tog" data-coupon></button>'}</div>
        <div class="opt-row pt-row" id="ptRow"><div><b><label for="pt">적립금 사용</label></b><span id="ptTxt">보유 ${won(HAVE_PT)} · 10원 단위 (샘플)</span></div>
          <div class="with-btn"><input id="pt" type="text" inputmode="numeric" value="0" aria-describedby="ptHelp"><button type="button" class="btn-sm" data-ptall>전액 사용</button></div></div>
        <p class="help" id="ptHelp"></p>
        <div class="opt-row"><div><b>선물 포장</b><span>요청 시 무료 · 쇼핑백 동봉</span></div>
          <button type="button" class="sw-tog" role="switch" data-gift aria-label="선물 포장"><i></i></button></div>
        <div class="fld" id="giftBox" hidden><label for="giftMsg">카드 메시지</label><textarea id="giftMsg" rows="2" maxlength="80" placeholder="선물 카드에 적을 메시지 (최대 80자)"></textarea></div>
      </section>
      <div class="band"></div>

      ${LIVE ? `<section class="sec"><div class="sec-hd"><div><h2>결제 수단</h2></div></div><div id="payment-method"></div><div id="agreement"></div></section>` : `<section class="sec"><div class="sec-hd"><div><h2>결제 수단</h2><p>시안에서는 수단만 고를 수 있어요</p></div></div>
        <div class="pays" role="radiogroup" aria-label="결제 수단">${PAYS.map(([v, t, s]) => `<label class="pay"><input type="radio" name="pay" value="${v}" ${v === "card" ? "checked" : ""}><span><b>${t}</b><small>${s}</small></span></label>`).join("")}</div>
        <div class="fld" id="instBox"><label for="inst">할부</label><select id="inst">${["일시불", "2개월 무이자", "3개월 무이자", "6개월 무이자"].map(m => `<option>${m}</option>`).join("")}</select></div>
        <p class="help" id="payHelp"></p>
      </section>`}
      <div class="band"></div>

      <section class="sum" aria-label="결제 금액" id="sum"></section>
      <div class="band"></div>

      <section class="sec agree"><label class="all"><input type="checkbox" id="agAll">전체 동의</label>
        <ul>${AGREES.map(([id, req, t]) => `<li><label><input type="checkbox" id="${id}" ${req ? 'data-req aria-required="true"' : ""}><span><em>${req ? "필수" : "선택"}</em>${t}</span></label><a href="#" data-soon="약관 보기">보기</a></li>`).join("")}</ul>
        <p class="err" id="e-agree" role="alert"></p></section>
      ${LIVE ? "" : '<p class="note">디자인 시안입니다. 결제 버튼을 눌러도 결제·전송되지 않고, 주문 완료 화면에 보여줄 내용만 이 탭에 잠시 보관됩니다.</p>'}
    </form>`;

  $(".wrap").classList.add("has-buybar");
  document.body.insertAdjacentHTML("beforeend", `<div class="buybar orderbar"><div class="tt"><small id="barSub"></small><b id="barTot"></b></div>
    <button class="b buy" id="payBtn" type="submit" form="order">결제하기</button></div>`);

  /* ---------- 금액 · 토글 표시 갱신 (입력값은 건드리지 않는다) ---------- */
  const pt = $("#pt");
  function sync() {
    const c = calc();
    if (state.usePt !== c.ptOff) { state.usePt = c.ptOff; pt.value = c.ptOff; }
    const cb = $("[data-coupon]");
    if (cb) { cb.classList.toggle("on", state.coupon); cb.setAttribute("aria-pressed", state.coupon); cb.textContent = state.coupon ? "적용됨" : "적용하기"; }
    if (LIVE && widgets && c.total !== lastAmount) { lastAmount = c.total; widgets.setAmount({ currency: "KRW", value: c.total }).catch(() => {}); }
    $("[data-gift]").classList.toggle("on", state.gift); $("[data-gift]").setAttribute("aria-checked", state.gift);
    $("#giftBox").hidden = !state.gift;
    $("#ptHelp").textContent = c.maxPt < HAVE_PT ? `이번 주문에는 최대 ${won(c.maxPt)}까지 쓸 수 있어요` : "";
    if (!LIVE) $("#instBox").hidden = state.pay !== "card";
    if (!LIVE) $("#payHelp").textContent = { card: "", easy: "결제하기를 누르면 간편결제 화면으로 이동합니다 (시안에서는 생략).", bank: "결제하기를 누르면 은행 선택 화면으로 이동합니다 (시안에서는 생략).", vbank: "주문 후 24시간 안에 입금하면 결제가 완료됩니다 (샘플 안내)." }[state.pay];
    $("#sum").innerHTML = `<h2>결제 금액</h2>
      <div><span>상품 금액 (${c.qty}개)</span><span>${won(c.goods)}</span></div>
      ${c.dealOff ? `<div><span>핫딜 할인</span><span class="minus">−${won(c.dealOff)}</span></div>` : ""}
      ${c.couponOff ? `<div><span>쿠폰 할인</span><span class="minus">−${won(c.couponOff)}</span></div>` : ""}
      ${c.ptOff ? `<div><span>적립금 사용</span><span class="minus">−${won(c.ptOff)}</span></div>` : ""}
      <div><span>배송비</span><span>무료</span></div>${state.gift ? "<div><span>선물 포장</span><span>무료</span></div>" : ""}
      <div class="tot"><span>총 결제 금액</span><span>${won(c.total)}</span></div>
      <div class="pt"><span>적립 예정</span><span>${won(c.earn)}</span></div>`;
    const cut = c.dealOff + c.couponOff + c.ptOff;
    $("#barSub").textContent = `${c.qty}개${cut ? ` · ${won(cut)} 할인` : ""}`;
    $("#barTot").textContent = won(c.total);
    $("#payBtn").textContent = `${won(c.total)} 결제하기`;
    mem.set("kl_coupon", state.coupon); mem.set("kl_gift", state.gift);
  }

  /* ---------- 입력 ---------- */
  const form = $("#order");
  form.addEventListener("click", e => {
    const t = e.target;
    if (t.closest("[data-coupon]")) { state.coupon = !state.coupon; sync(); return toast(state.coupon ? "쿠폰을 적용했어요" : "쿠폰 적용을 해제했어요"); }
    if (t.closest("[data-gift]")) { state.gift = !state.gift; return sync(); }
    if (t.closest("[data-ptall]")) { state.usePt = HAVE_PT; pt.value = HAVE_PT; return sync(); }
  });
  pt.addEventListener("input", () => { pt.value = pt.value.replace(/\D/g, "").slice(0, 6); });
  pt.addEventListener("change", () => { const want = +pt.value || 0; state.usePt = want; sync();   // sync가 쓸 수 있는 한도로 맞춘다
    if (state.usePt < Math.floor(want / 10) * 10) toast("사용할 수 있는 만큼만 적용했어요"); });
  $("#tel").addEventListener("input", e => {                // 숫자만 받아 010-0000-0000 꼴로 맞춘다
    const d = e.target.value.replace(/\D/g, "").slice(0, 11);
    e.target.value = d.length < 4 ? d : d.length < 8 ? `${d.slice(0, 3)}-${d.slice(3)}` : `${d.slice(0, 3)}-${d.slice(3, d.length - 4)}-${d.slice(-4)}`;
  });
  $("#zip").addEventListener("input", e => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 5); });
  $("#memo").addEventListener("change", e => { const on = e.target.value === "직접 입력"; $("#memoText").hidden = !on; if (on) $("#memoText").focus(); });
  $$('input[name="pay"]').forEach(r => r.addEventListener("change", () => { state.pay = r.value; sync(); }));

  /* 약관: 전체 동의와 개별 항목을 서로 맞춘다 */
  const agAll = $("#agAll"), ags = AGREES.map(([id]) => $(`#${id}`));
  agAll.addEventListener("change", () => { ags.forEach(a => a.checked = agAll.checked); setErr("agree", ""); });
  ags.forEach(a => a.addEventListener("change", () => { agAll.checked = ags.every(x => x.checked); if (ags.filter(x => x.dataset.req !== undefined).every(x => x.checked)) setErr("agree", ""); }));

  /* ---------- 검증 · 제출 ---------- */
  function setErr(id, msg) {
    const p = $(`#e-${id}`), el = $(`#${id}`);
    p.textContent = msg;
    if (el) { el.setAttribute("aria-invalid", !!msg); msg ? el.setAttribute("aria-describedby", `e-${id}`) : el.removeAttribute("aria-describedby"); }
  }
  const RULE = {
    name: v => v.trim().length >= 2 ? "" : "받는 분 이름을 2자 이상 입력해 주세요.",
    tel: v => /^01\d-\d{3,4}-\d{4}$/.test(v) ? "" : "연락처를 010-0000-0000 형식으로 입력해 주세요.",
    addr1: v => v.trim().length >= 5 ? "" : "배송받을 주소를 입력해 주세요.",
  };
  Object.keys(RULE).forEach(id => $(`#${id}`).addEventListener("blur", e => { if (e.target.value || e.target.getAttribute("aria-invalid") === "true") setErr(id, RULE[id](e.target.value)); }));

  form.addEventListener("submit", async e => {
    e.preventDefault();
    let firstBad = null;
    Object.keys(RULE).forEach(id => { const msg = RULE[id]($(`#${id}`).value); setErr(id, msg); if (msg && !firstBad) firstBad = $(`#${id}`); });
    const need = ags.filter(a => a.dataset.req !== undefined && !a.checked);
    setErr("agree", need.length ? "필수 항목에 동의해 주세요." : "");
    if (!firstBad && need.length) firstBad = need[0];
    if (firstBad) { firstBad.focus(); return toast("입력 내용을 확인해 주세요"); }

    const c = calc(), d = new Date(), two = n => String(n).padStart(2, "0");
    const memo = $("#memo").value === "직접 입력" ? $("#memoText").value.trim() : $("#memo").value;
    if (LIVE) return payLive(memo);
    mem.set("kl_order", {
      no: `CL${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${String(Math.floor(Math.random() * 9000) + 1000)}`,
      at: d.toISOString(), items, ...c,
      name: $("#name").value.trim(), tel: $("#tel").value.replace(/-(\d{3,4})-/, "-****-"),      // 완료 화면에는 가운데 자리를 가린다
      addr: `${$("#zip").value ? `(${$("#zip").value}) ` : ""}${$("#addr1").value.trim()} ${$("#addr2").value.trim()}`.trim(),
      memo: memo === "요청사항 없음" ? "" : memo, gift: state.gift, giftMsg: state.gift ? $("#giftMsg").value.trim() : "",
      pay: PAYS.find(p => p[0] === state.pay)[1] + (state.pay === "card" ? ` · ${$("#inst").value}` : ""), coupon: state.coupon,
    });
    try {   // MY의 주문 내역용: 상품 · 금액 · 일시만 최근 10건 보관
      const o = mem.get("kl_order", {}), list = JSON.parse(localStorage.getItem("kl_orders")) || [];
      list.unshift({ no: o.no, at: o.at, items: o.items, qty: o.qty, total: o.total, pay: o.pay });
      localStorage.setItem("kl_orders", JSON.stringify(list.slice(0, 10)));
    } catch {}
    cart.save(cart.items().filter(i => off.has(key(i))));     // 주문한 상품만 장바구니에서 뺀다
    mem.set("kl_uncheck", []); mem.set("kl_coupon", false); mem.set("kl_gift", false);
    location.href = "complete.html";
  });

  /* ---------- 실제 결제 (토스페이먼츠 결제위젯) ---------- */
  let widgets = null, lastAmount = 0, paying = false;
  async function payLive(memo) {
    if (paying) return;
    paying = true; const btn = $("#payBtn"); btn.disabled = true;
    try {
      const o = await SHOP.fn("order-create", {
        items: items.map(i => ({ id: i.id, size: String(i.size), qty: i.qty })),
        userCouponId: state.couponId, usePoints: state.usePt, gift: state.gift, giftMsg: $("#giftMsg").value.trim(),
        shipping: { name: $("#name").value.trim(), phone: $("#tel").value, zip: $("#zip").value, addr1: $("#addr1").value.trim(), addr2: $("#addr2").value.trim(),
          memo: memo === "요청사항 없음" ? "" : memo },
      });
      if (o.amount !== calc().total) toast(`결제 금액이 ${won(o.amount)}으로 다시 계산됐어요`);
      await widgets.setAmount({ currency: "KRW", value: o.amount }); lastAmount = o.amount;
      // 결제를 마치고 돌아오면 장바구니에서 이 상품들만 뺀다
      mem.set("kl_paying", { orderId: o.orderId, keys: items.map(key) });
      await widgets.requestPayment({
        orderId: o.orderId, orderName: o.orderName,
        successUrl: site + "complete.html", failUrl: site + "checkout.html?fail=1",
        customerName: $("#name").value.trim(), customerMobilePhone: $("#tel").value.replace(/\D/g, ""),
        ...(member ? { customerEmail: member.email } : {}),
      });
    } catch (err) {
      if (err && err.code !== "USER_CANCEL") toast(err.message || "결제를 시작하지 못했어요");
    } finally { paying = false; btn.disabled = false; }
  }

  async function initLive() {
    member = await SHOP.me();
    if (member) {
      HAVE_PT = member.points;
      myCoupons = await SHOP.coupons();
      if (!$("#name").value) $("#name").value = member.name;
      if (!$("#tel").value && member.phone) $("#tel").value = member.phone;
      $("#ptTxt").textContent = `보유 ${won(HAVE_PT)} · 10원 단위`;
      $("#couponTxt").textContent = myCoupons.length ? `사용 가능 ${myCoupons.length}장` : "사용 가능한 쿠폰이 없어요";
      $("#couponSel").innerHTML = `<option value="">사용 안 함</option>` + myCoupons.map(x => `<option value="${x.id}">${esc(x.name)}${x.min_order ? ` (${won(x.min_order)} 이상)` : ""}</option>`).join("");
      $("#couponSel").disabled = !myCoupons.length;
      $("#couponSel").addEventListener("change", e => { state.couponId = +e.target.value || null; sync();
        if (state.couponId && !calc().couponOff) toast("이 주문에는 쓸 수 없는 쿠폰이에요"); });
    } else {
      $("#guestHelp").hidden = false; $("#couponRow").hidden = true; $("#ptRow").hidden = true; $("#ptHelp").hidden = true;
    }
    const tp = TossPayments(SHOP.tossClientKey);
    widgets = tp.widgets({ customerKey: member ? member.id : TossPayments.ANONYMOUS });
    lastAmount = calc().total;
    await widgets.setAmount({ currency: "KRW", value: lastAmount });
    await Promise.all([widgets.renderPaymentMethods({ selector: "#payment-method", variantKey: "DEFAULT" }), widgets.renderAgreement({ selector: "#agreement", variantKey: "AGREEMENT" })]);
    sync();
  }

  const me = KL.user.get(); if (me) $("#name").value = me.name;
  sync();
  if (LIVE) initLive().catch(err => { console.error(err); toast("결제 화면을 불러오지 못했어요. 새로고침해 주세요"); $("#payBtn").disabled = true; });
})();
