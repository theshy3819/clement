/* CLEMENT 관리자 — 배너(GitHub에 저장) · 주문/배송 · 매출(쇼핑몰 서버 Supabase)
   상품 화면(js/admin.js)이 window.AdminApp 으로 넘겨준 도구를 같이 쓴다. */
(() => {
  const A = window.AdminApp, C = window.AdminCore;
  const { S, $, $$, esc, won, img, busy, toast } = A;
  const CFG = window.SHOP_CONFIG || {};
  const CARRIERS = ["CJ대한통운", "한진택배", "롯데택배", "우체국택배", "로젠택배", "경동택배", "기타"];
  const STATUS = { pending: "결제 대기", paid: "결제 완료", preparing: "상품 준비중", shipped: "배송중", delivered: "배송 완료", cancelled: "취소", failed: "결제 실패" };
  const two = n => String(n).padStart(2, "0");
  const ymd = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const when = iso => { const d = new Date(iso); return `${two(d.getMonth() + 1)}/${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };
  const oops = e => alert((e && e.message) || String(e)) ;   // 쇼핑몰 서버 오류: GitHub 로그인은 건드리지 않는다

  /* ================================================================ 배너 */
  const B = { list: [], products: [], paths: new Set(), ed: null };
  const LINKS = () => [["", "링크 고르기"], ["shop.html", "전체 상품"], ["shop.html?deal=1", "핫딜"], ["shop.html?sort=new", "신상품"], ["shop.html?sort=rank", "추천 상품"],
    ...S.cats.map(c => [`shop.html?cat=${c}`, `카테고리: ${c}`]), ["@product", "상품 하나 (아래에서 선택)"]];

  async function banners(el) {
    const b = busy("배너 불러오는 중");
    try { const r = await S.repo.loadBanners(); B.list = r.banners; B.products = r.products; B.paths = r.paths; } catch (e) { b.close(); return A.fail(e); }
    b.close(); B.ed = null; drawBanners(el);
  }
  const bannerImg = x => x.id ? (B.products.find(p => p.id === x.id) || {}).img : x.img;

  function drawBanners(el) {
    el.innerHTML = `
      <div class="head"><h1>메인 배너</h1><button class="btn pri" id="bAdd" type="button">+ 배너 추가</button></div>
      <p class="hint">홈 맨 위에서 넘겨 보는 배너예요. 순서대로 보이고, 저장하면 1~2분 뒤 사이트에 반영돼요. 사진은 정사각형으로 잘려요.</p>
      <div id="bEd"></div>
      ${B.list.length ? `<table class="tbl"><thead><tr><th></th><th>내용</th><th>링크</th><th></th></tr></thead><tbody>
        ${B.list.map((x, i) => `<tr class="${x.hidden ? "hid" : ""}"><td class="c-th"><div class="th">${bannerImg(x) ? img(bannerImg(x)) : ""}</div></td>
          <td class="nm"><small>${esc(x.eye || "")}</small><b>${esc(x.h)}</b><small>${esc(x.p || "")}</small>${x.hidden ? ' <span class="chip hid">숨김</span>' : ""}</td>
          <td><small>${esc(x.to || "")}</small></td>
          <td><div class="acts"><button class="btn sm" data-b="up" data-i="${i}" ${i ? "" : "disabled"} aria-label="위로">↑</button><button class="btn sm" data-b="down" data-i="${i}" ${i < B.list.length - 1 ? "" : "disabled"} aria-label="아래로">↓</button>
            <button class="btn sm" data-b="edit" data-i="${i}">수정</button><button class="btn sm" data-b="hide" data-i="${i}">${x.hidden ? "보이기" : "숨기기"}</button><button class="btn sm danger" data-b="del" data-i="${i}">삭제</button></div></td></tr>`).join("")}
      </tbody></table>` : '<div class="empty">배너가 없어요. 배너가 하나도 없으면 홈에 기본 배너가 보여요.</div>'}`;
    $("#bAdd").onclick = () => editBanner(el, -1);
    el.querySelector("tbody")?.addEventListener("click", e => {
      const t = e.target.closest("button[data-b]"); if (!t) return;
      const i = +t.dataset.i, x = B.list[i];
      if (t.dataset.b === "edit") return editBanner(el, i);
      if (t.dataset.b === "up" || t.dataset.b === "down") {
        const j = t.dataset.b === "up" ? i - 1 : i + 1;
        return saveBanners(el, list => { const k = list.findIndex(y => same(y, x)); if (k < 0) gone(); const [m] = list.splice(k, 1); list.splice(j, 0, m); return { list, message: `메인 배너 순서 변경: ${x.h}` }; });
      }
      if (t.dataset.b === "hide") return saveBanners(el, list => { const y = list.find(y => same(y, x)) || gone(); if (y.hidden) delete y.hidden; else y.hidden = true; return { list, message: `메인 배너 ${y.hidden ? "숨김" : "다시 보이기"}: ${x.h}` }; });
      if (t.dataset.b === "del" && confirm(`‘${x.h}’ 배너를 삭제할까요?\n잠시 내리기만 하려면 ‘숨기기’를 쓰세요.`))
        return saveBanners(el, list => { const k = list.findIndex(y => same(y, x)); if (k < 0) gone(); list.splice(k, 1);
          const orphan = x.img && x.img.startsWith("assets/banners/") && !list.some(y => y.img === x.img);
          return { list, remove: orphan ? [x.img] : [], message: `메인 배너 삭제: ${x.h}` }; });
    });
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const gone = () => { throw new Error("이 배너가 그 사이 다른 곳에서 바뀌었어요. 새로고침해 주세요."); };

  async function saveBanners(el, mutate) {
    const b = busy("저장하는 중");
    try {
      const res = await S.repo.commitBanners(mutate, { onStep: b });
      B.list = res.list; B.paths = res.paths; B.ed = null;
      drawBanners(el); A.watchDeploy(res.sha); toast("저장했어요");
      return true;
    } catch (e) { A.fail(e); return false; } finally { b.close(); }
  }

  function editBanner(el, i) {
    const x = i >= 0 ? JSON.parse(JSON.stringify(B.list[i])) : { eye: "", h: "", p: "", to: "shop.html" };
    const orig = i >= 0 ? B.list[i] : null;
    const links = LINKS(), prodLink = /^product\.html\?id=/.test(x.to || "");
    const preset = prodLink ? "@product" : links.some(([v]) => v === x.to) ? x.to : "";
    const real = B.products.filter(p => !p.hidden);
    const box = $("#bEd");
    B.ed = { photo: null };
    box.innerHTML = `<section class="bcard"><h2>${i >= 0 ? "배너 수정" : "새 배너"}</h2>
      <div class="bgrid">
        <div class="bpic"><div class="th" id="bPrev">${bannerImg(x) ? img(bannerImg(x)) : "<span>사진 없음</span>"}</div>
          <label class="btn sm">사진 고르기<input type="file" accept="image/*" id="bFile" hidden></label>
          <label class="field"><span>또는 상품 사진 쓰기</span><select id="bPid"><option value="">사용 안 함</option>${real.map(p => `<option value="${esc(p.id)}" ${x.id === p.id ? "selected" : ""}>${esc(p.id)} · ${esc(p.name)}</option>`).join("")}</select></label></div>
        <div class="bform">
          <label class="field"><span>작은 제목 <small>(20자, 영문 추천 · 예: NEW SEASON)</small></span><input type="text" id="bEye" maxlength="20" value="${esc(x.eye || "")}"></label>
          <label class="field"><span>큰 제목<em>*</em> <small>(30자)</small></span><input type="text" id="bH" maxlength="30" value="${esc(x.h || "")}"></label>
          <label class="field"><span>설명 <small>(40자)</small></span><input type="text" id="bP" maxlength="40" value="${esc(x.p || "")}"></label>
          <label class="field"><span>누르면 갈 곳</span><select id="bTo">${links.map(([v, t]) => `<option value="${esc(v)}" ${v === preset ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
          <label class="field" id="bProdWrap" ${preset === "@product" ? "" : "hidden"}><span>상품</span><select id="bToPid">${real.map(p => `<option value="${esc(p.id)}" ${x.to === `product.html?id=${p.id}` ? "selected" : ""}>${esc(p.id)} · ${esc(p.name)}</option>`).join("")}</select></label>
          <div class="acts"><button class="btn" type="button" id="bCancel">취소</button><button class="btn pri" type="button" id="bSave">저장</button></div>
        </div></div></section>`;
    box.scrollIntoView({ behavior: "smooth", block: "start" });
    $("#bTo").onchange = () => { $("#bProdWrap").hidden = $("#bTo").value !== "@product"; };
    $("#bCancel").onclick = () => { box.innerHTML = ""; B.ed = null; };
    $("#bPid").onchange = () => { const p = B.products.find(q => q.id === $("#bPid").value); if (p) { B.ed.photo = null; $("#bPrev").innerHTML = img(p.img); } };
    $("#bFile").onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      try { const ph = await A.processPhoto(f, "crop"); B.ed.photo = ph; $("#bPid").value = ""; $("#bPrev").innerHTML = `<img src="${ph.url}" alt="">`; if (ph.small) toast("사진이 작아 흐릿하게 보일 수 있어요"); }
      catch (err) { oops(err); }
    };
    $("#bSave").onclick = async () => {
      const to = $("#bTo").value === "@product" ? `product.html?id=${$("#bToPid").value}` : $("#bTo").value;
      const next = { eye: $("#bEye").value.trim(), h: $("#bH").value.trim(), p: $("#bP").value.trim(), to: to || "shop.html" };
      if (!next.h) { $("#bH").classList.add("bad"); return $("#bH").focus(); }
      const pid = $("#bPid").value, ph = B.ed.photo;
      if (!pid && !ph && !(x.img && !x.id)) return toast("사진을 고르거나 상품 사진을 선택해 주세요");
      let add = [];
      if (pid) next.id = pid;
      else if (ph) {
        const b = busy("사진 올리는 중");
        try { const path = `assets/banners/b${Date.now()}.webp`; const sha = await S.repo.createBlob(C.bytesToB64(new Uint8Array(await ph.blob.arrayBuffer()))); next.img = path; add = [{ path, sha }]; }
        catch (err) { b.close(); return A.fail(err); }
        b.close();
      } else next.img = x.img;
      if (orig && orig.hidden) next.hidden = true;
      const old = orig && orig.img && orig.img !== next.img && orig.img.startsWith("assets/banners/") ? orig.img : null;
      await saveBanners(el, list => {
        if (orig) { const k = list.findIndex(y => same(y, orig)); if (k < 0) gone(); list[k] = next; } else list.push(next);
        return { list, add, remove: old && !list.some(y => y.img === old) ? [old] : [], message: `메인 배너 ${orig ? "수정" : "추가"}: ${next.h}` };
      });
    };
  }

  /* ================================================================ 쇼핑몰 서버 (주문 · 매출) */
  const sb = CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase
    ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { storageKey: "kl-admin-auth" } }) : null;
  let adminOk = false;

  async function needShop(el, then) {
    if (!sb) {
      el.innerHTML = `<div class="head"><h1>${S.view === "sales" ? "매출" : "주문 · 배송"}</h1></div>
        <div class="empty">쇼핑몰 서버가 아직 연결되지 않았어요.<br><small>js/config.js 에 Supabase 정보를 넣으면 주문 · 배송 · 매출 화면이 열려요 (docs/shop-setup.md).</small></div>`;
      return;
    }
    if (!adminOk) {
      const { data } = await sb.auth.getSession();
      if (data.session) {
        const { data: p } = await sb.from("profiles").select("is_admin").eq("id", data.session.user.id).maybeSingle();
        adminOk = !!(p && p.is_admin);
        if (!adminOk) await sb.auth.signOut();
      }
    }
    if (adminOk) return then(el);
    el.innerHTML = `<div class="login" style="margin:4vh auto"><div class="card">
        <h1>쇼핑몰 관리자 로그인</h1><p class="lead">사이트에 가입한 관리자 계정(이메일)으로 로그인해요.</p>
        <form id="sLogin" autocomplete="on"><div class="err" role="alert" hidden></div>
          <label class="field"><span>이메일</span><input type="text" name="email" autocomplete="username" required></label>
          <label class="field"><span>비밀번호</span><input type="password" name="pw" autocomplete="current-password" required></label>
          <button class="btn pri" type="submit">로그인</button></form></div></div>`;
    $("#sLogin").addEventListener("submit", async e => {
      e.preventDefault();
      const f = e.target, err = f.querySelector(".err");
      const { error } = await sb.auth.signInWithPassword({ email: f.email.value.trim(), password: f.pw.value });
      if (error) { err.hidden = false; err.textContent = "이메일 또는 비밀번호가 맞지 않아요."; return; }
      const { data: s } = await sb.auth.getSession();
      const { data: p } = await sb.from("profiles").select("is_admin").eq("id", s.session.user.id).maybeSingle();
      if (!p || !p.is_admin) { await sb.auth.signOut(); err.hidden = false; err.textContent = "관리자 권한이 없는 계정이에요."; return; }
      adminOk = true; then(el);
    });
  }
  async function shopFn(name, body) {
    const { data } = await sb.auth.getSession();
    const res = await fetch(`${CFG.supabaseUrl}/functions/v1/${name}`, { method: "POST",
      headers: { "Content-Type": "application/json", apikey: CFG.supabaseAnonKey, Authorization: `Bearer ${data.session ? data.session.access_token : ""}` }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || "처리하지 못했어요");
    return out;
  }
  const rpc = async (fn, args) => { const { data, error } = await sb.rpc(fn, args); if (error) throw new Error(error.message); return data; };

  /* ---------------------------------------------------------------- 주문 · 배송 */
  const O = { tab: "todo", q: "", list: [] };
  const TABS = [["todo", "보낼 주문", ["paid", "preparing"]], ["shipped", "배송중", ["shipped"]], ["delivered", "배송 완료", ["delivered"]], ["cancelled", "취소", ["cancelled"]], ["all", "전체", ["paid", "preparing", "shipped", "delivered", "cancelled"]]];

  async function orders(el) {
    el.innerHTML = `<div class="head"><h1>주문 · 배송</h1><button class="btn" id="oCsv" type="button">보낼 주문 엑셀(CSV)</button></div>
      <div class="bar"><div class="tabs" id="oTabs"></div><input type="search" id="oQ" placeholder="주문번호 · 이름 · 연락처" value="${esc(O.q)}"></div>
      <div id="oList"><div class="empty">불러오는 중…</div></div>`;
    $("#oTabs").onclick = e => { const b = e.target.closest("button[data-t]"); if (b) { O.tab = b.dataset.t; loadOrders(); } };
    let t; $("#oQ").oninput = e => { clearTimeout(t); t = setTimeout(() => { O.q = e.target.value.trim(); loadOrders(); }, 300); };
    $("#oCsv").onclick = csv;
    $("#oList").addEventListener("click", onOrderAction);
    loadOrders();
  }
  async function loadOrders() {
    $("#oTabs").innerHTML = TABS.map(([k, t]) => `<button type="button" data-t="${k}" class="${O.tab === k ? "on" : ""}">${t}</button>`).join("");
    let q = sb.from("orders").select("*").in("status", TABS.find(x => x[0] === O.tab)[2]).order("created_at", { ascending: O.tab === "todo" }).limit(200);
    if (O.q) { const s = O.q.replace(/[%,()]/g, ""); q = q.or(`id.ilike.%${s}%,name.ilike.%${s}%,phone.ilike.%${s}%`); }
    const { data, error } = await q;
    if (error) return oops(error);
    O.list = data;
    $("#oList").innerHTML = data.length ? `<table class="tbl ord"><thead><tr><th>주문</th><th>받는 분</th><th>상품</th><th>금액</th><th>상태</th><th></th></tr></thead><tbody>${data.map(orderRow).join("")}</tbody></table>`
      : `<div class="empty">${O.tab === "todo" ? "보낼 주문이 없어요" : "주문이 없어요"}</div>`;
  }
  function orderRow(o) {
    const items = o.items.map(i => `${esc(i.name)} <small>${esc(String(i.size))} × ${i.qty}</small>`).join("<br>");
    const acts = {
      paid: `<button class="btn sm" data-o="prep">상품 준비</button><button class="btn sm pri" data-o="ship">송장 입력</button>`,
      preparing: `<button class="btn sm pri" data-o="ship">송장 입력</button>`,
      shipped: `<button class="btn sm" data-o="ship">송장 수정</button><button class="btn sm pri" data-o="done">배송 완료</button>`,
    }[o.status] || "";
    const cancel = ["paid", "preparing", "shipped", "delivered"].includes(o.status) ? `<button class="btn sm danger" data-o="cancel">취소 · 환불</button>` : "";
    return `<tr data-id="${esc(o.id)}"><td class="nm"><b>${esc(o.id)}</b><small>${when(o.paid_at || o.created_at)}${o.user_id ? "" : " · 비회원"}</small></td>
      <td class="nm"><b>${esc(o.name)}</b><small>${esc(o.phone)}</small><small>${esc(`${o.zip ? `(${o.zip}) ` : ""}${o.addr1} ${o.addr2}`)}</small>${o.memo ? `<small>요청: ${esc(o.memo)}</small>` : ""}${o.gift ? `<small>🎁 선물 포장${o.gift_msg ? ` · "${esc(o.gift_msg)}"` : ""}</small>` : ""}</td>
      <td>${items}</td><td class="pr"><b>${won(o.total)}</b>${o.coupon_off || o.point_used ? `<s>${won(o.total + o.coupon_off + o.point_used)}</s>` : ""}<small>${esc(o.pay_method || "")}</small></td>
      <td><span class="chip st-${o.status}">${STATUS[o.status]}</span>${o.tracking_no ? `<small class="trk">${esc(o.carrier)} ${esc(o.tracking_no)}</small>` : ""}${o.cancel_reason ? `<small class="trk">${esc(o.cancel_reason)}</small>` : ""}</td>
      <td><div class="acts">${acts}${cancel}</div><div class="shipbox" hidden></div></td></tr>`;
  }
  async function onOrderAction(e) {
    const t = e.target.closest("button[data-o]"); if (!t) return;
    const tr = t.closest("tr"), o = O.list.find(x => x.id === tr.dataset.id);
    try {
      if (t.dataset.o === "prep") { await rpc("admin_set_status", { p_order: o.id, p_status: "preparing" }); toast("상품 준비중으로 바꿨어요"); return loadOrders(); }
      if (t.dataset.o === "done") { if (!confirm(`${o.id} 배송 완료로 바꿀까요?${o.earn && o.user_id ? `\n회원에게 적립금 ${won(o.earn)}이 지급돼요.` : ""}`)) return;
        await rpc("admin_set_status", { p_order: o.id, p_status: "delivered" }); toast("배송 완료로 바꿨어요"); return loadOrders(); }
      if (t.dataset.o === "ship") {
        const box = tr.querySelector(".shipbox"); box.hidden = false;
        box.innerHTML = `<select aria-label="택배사">${CARRIERS.map(c => `<option ${c === (o.carrier || "CJ대한통운") ? "selected" : ""}>${c}</option>`).join("")}</select>
          <input type="text" inputmode="numeric" placeholder="송장번호" value="${esc(o.tracking_no || "")}" aria-label="송장번호"><button class="btn sm pri" type="button">배송 시작</button>`;
        box.querySelector("input").focus();
        box.querySelector("button").onclick = async () => {
          const no = box.querySelector("input").value.replace(/[^\dA-Za-z-]/g, "");
          if (no.length < 6) return toast("송장번호를 확인해 주세요");
          try { await rpc("admin_set_status", { p_order: o.id, p_status: "shipped", p_carrier: box.querySelector("select").value, p_tracking: no }); toast("배송중으로 바꿨어요"); loadOrders(); }
          catch (err) { oops(err); }
        };
        return;
      }
      if (t.dataset.o === "cancel") {
        const reason = prompt(`${o.id} (${o.name}, ${won(o.total)})\n결제를 취소하고 전액 환불할까요? 되돌릴 수 없어요.\n\n취소 사유:`, "고객 요청");
        if (reason === null) return;
        const b = busy("결제 취소하는 중");
        try { await shopFn("payment-cancel", { orderId: o.id, reason }); toast("취소 · 환불했어요"); } finally { b.close(); }
        return loadOrders();
      }
    } catch (err) { oops(err); }
  }
  // 택배사 일괄 접수용: 보낼 주문(결제 완료 · 상품 준비중)
  async function csv() {
    const { data, error } = await sb.from("orders").select("*").in("status", ["paid", "preparing"]).order("created_at");
    if (error) return oops(error);
    if (!data.length) return toast("보낼 주문이 없어요");
    const cell = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["주문번호", "받는분", "연락처", "우편번호", "주소", "상세주소", "상품", "수량", "배송요청", "선물포장"],
      ...data.map(o => [o.id, o.name, o.phone, o.zip, o.addr1, o.addr2, o.items.map(i => `${i.name}(${i.size})x${i.qty}`).join(" / "), o.items.reduce((a, i) => a + i.qty, 0), o.memo, o.gift ? `예 ${o.gift_msg}` : ""])];
    const blob = new Blob(["﻿" + rows.map(r => r.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `보낼주문_${ymd(new Date())}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  /* ---------------------------------------------------------------- 매출 */
  const R = { range: "7d" };
  const RANGES = [["today", "오늘"], ["7d", "최근 7일"], ["month", "이번 달"], ["last", "지난 달"], ["year", "올해"]];
  function rangeOf(k) {
    const now = new Date(), d = n => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n);
    return { today: [d(0), d(0)], "7d": [d(6), d(0)], month: [new Date(now.getFullYear(), now.getMonth(), 1), d(0)],
      last: [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 0)], year: [new Date(now.getFullYear(), 0, 1), d(0)] }[k];
  }
  async function sales(el) {
    const [from, to] = rangeOf(R.range);
    el.innerHTML = `<div class="head"><h1>매출</h1></div>
      <div class="bar"><div class="tabs" id="rTabs">${RANGES.map(([k, t]) => `<button type="button" data-r="${k}" class="${R.range === k ? "on" : ""}">${t}</button>`).join("")}</div>
        <span class="hint" style="margin:0">${ymd(from)} ~ ${ymd(to)} · 결제 완료 기준, 취소 제외</span></div>
      <div id="rBody"><div class="empty">불러오는 중…</div></div>`;
    $("#rTabs").onclick = e => { const b = e.target.closest("button[data-r]"); if (b) { R.range = b.dataset.r; sales(el); } };
    try {
      const rows = await rpc("admin_sales", { p_from: ymd(from), p_to: ymd(to) });
      const { data: ords, error } = await sb.from("orders").select("items, total, status, paid_at").not("paid_at", "is", null)
        .gte("paid_at", new Date(`${ymd(from)}T00:00:00+09:00`).toISOString()).lt("paid_at", new Date(new Date(`${ymd(to)}T00:00:00+09:00`).getTime() + 864e5).toISOString()).limit(5000);
      if (error) throw new Error(error.message);
      const sum = rows.reduce((a, r) => ({ n: a.n + +r.orders, rev: a.rev + +r.revenue, items: a.items + +r.items }), { n: 0, rev: 0, items: 0 });
      const cancelled = ords.filter(o => o.status === "cancelled");
      // 기간이 길면 월별로 묶는다
      const monthly = (to - from) / 864e5 > 62;
      const groups = new Map();
      for (const r of rows) { const k = monthly ? String(r.day).slice(0, 7) : String(r.day); const g = groups.get(k) || { n: 0, rev: 0, items: 0 }; g.n += +r.orders; g.rev += +r.revenue; g.items += +r.items; groups.set(k, g); }
      const best = new Map();
      for (const o of ords) if (o.status !== "cancelled") for (const i of o.items) { const b = best.get(i.id) || { name: i.name, qty: 0, rev: 0 }; b.qty += i.qty; b.rev += i.price * i.qty; best.set(i.id, b); }
      const top = [...best.values()].sort((a, b) => b.rev - a.rev).slice(0, 10);
      const max = Math.max(1, ...[...groups.values()].map(g => g.rev));
      $("#rBody").innerHTML = `
        <div class="kpis"><div><small>매출</small><b>${won(sum.rev)}</b></div><div><small>주문</small><b>${sum.n}건</b></div><div><small>판매 수량</small><b>${sum.items}개</b></div>
          <div><small>평균 주문 금액</small><b>${sum.n ? won(Math.round(sum.rev / sum.n)) : "-"}</b></div><div><small>취소 · 환불</small><b>${cancelled.length}건 · ${won(cancelled.reduce((a, o) => a + o.total, 0))}</b></div></div>
        <div class="two">
          <section class="bcard"><h2>${monthly ? "월별" : "일별"} 매출</h2>${groups.size ? `<table class="tbl mini"><tbody>${[...groups].reverse().map(([k, g]) =>
            `<tr><td>${k}</td><td class="barcell"><i style="width:${Math.round(g.rev / max * 100)}%"></i></td><td class="r"><b>${won(g.rev)}</b><small>${g.n}건</small></td></tr>`).join("")}</tbody></table>` : '<div class="empty">이 기간 매출이 없어요</div>'}</section>
          <section class="bcard"><h2>많이 팔린 상품</h2>${top.length ? `<table class="tbl mini"><tbody>${top.map((t, i) =>
            `<tr><td>${i + 1}</td><td>${esc(t.name)}</td><td class="r"><b>${won(t.rev)}</b><small>${t.qty}개</small></td></tr>`).join("")}</tbody></table>` : '<div class="empty">-</div>'}</section>
        </div>
        <p class="hint">결제 수수료 · 배송비 · 원가는 빠지지 않은 금액이에요. 정산 금액은 토스페이먼츠 상점관리자에서 확인하세요.</p>`;
    } catch (e) { oops(e); }
  }

  window.AdminShop = {
    render(view, el) {
      if (view === "banners") return banners(el);
      if (view === "orders") return needShop(el, orders);
      if (view === "sales") return needShop(el, sales);
    },
  };
})();
