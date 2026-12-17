/* CLEMENT 관리자 화면 — 상품 등록·수정·품절·숨김·삭제, 샘플 정리
   저장은 GitHub 저장소에 바로 커밋되고(js/admin-core.js), GitHub Pages 가 1~2분 뒤 사이트에 반영한다. */
(function () {
  "use strict";
  const C = window.AdminCore;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const won = n => Number(n).toLocaleString("ko-KR") + "원";
  // 행사 종료일 "YYYY-MM-DD" (그날 밤 12시, 한국 시간에 끝남)
  const ended = d => new Date(`${d}T23:59:59+09:00`) <= new Date();
  const md = d => d.split("-").slice(1).map(Number).join("/");
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const clone = o => JSON.parse(JSON.stringify(o));
  const app = $("#app");

  const TOKEN_KEY = "kl_admin_token";
  const MAX_PHOTOS = 8, MAX_SIDE = 1200, MIN_SIDE = 600, QUALITIES = [0.82, 0.72, 0.6, 0.5];
  const OPTIONAL = ["dealEnd", "detail", "points", "sizes", "sizeLabel", "soldOut", "sizeNote"];

  /* ---------------------------------------------------------------- 저장소 */
  const TARGET = (() => {
    const q = new URLSearchParams(location.search);
    let owner = "theshy3819", repo = "clement";
    if (location.hostname.endsWith(".github.io")) {
      owner = location.hostname.split(".")[0];
      const seg = location.pathname.split("/").filter(Boolean)[0];
      repo = seg && !seg.includes(".") ? seg : `${owner}.github.io`;
    }
    const m = /^([\w.-]+)\/([\w.-]+)$/.exec(q.get("repo") || "");
    if (m) [owner, repo] = [m[1], m[2]];
    return { owner, repo, branch: q.get("branch") || "master" };
  })();
  const rawUrl = path => `https://raw.githubusercontent.com/${TARGET.owner}/${TARGET.repo}/${TARGET.branch}/${path.split("/").map(encodeURIComponent).join("/")}`;
  // 방금 올린 사진은 사이트 반영 전이라 404 → GitHub 원본 주소로 다시 시도
  document.addEventListener("error", e => {
    const t = e.target;
    if (t.tagName === "IMG" && t.dataset.raw && t.src !== t.dataset.raw) t.src = t.dataset.raw;
  }, true);
  const img = (path, alt = "") => `<img src="${esc(path)}" data-raw="${esc(rawUrl(path))}" alt="${esc(alt)}" loading="lazy" decoding="async">`;

  const S = { repo: null, list: [], cats: [], terms: [], paths: new Set(), warn: [], filter: "all", q: "", busy: 0, ed: null, deploy: null, view: "products" };
  const VIEWS = [["products", "상품"], ["banners", "배너"], ["orders", "주문 · 배송"], ["sales", "매출"]];

  /* ---------------------------------------------------------------- 진행 · 알림 */
  function busy(msg) {
    S.busy++;
    const el = document.createElement("div");
    el.className = "busy"; el.setAttribute("role", "status");
    el.innerHTML = `<div><i aria-hidden="true"></i><span></span></div>`;
    document.body.append(el);
    const set = m => { el.querySelector("span").textContent = m; };
    set(msg);
    set.close = () => { if (el.isConnected) { el.remove(); S.busy--; } };
    return set;
  }
  let toastTimer;
  function toast(msg, ms = 2600) {
    let el = $(".toast");
    if (!el) { el = document.createElement("div"); el.className = "toast"; el.setAttribute("role", "status"); document.body.append(el); }
    el.textContent = msg;
    requestAnimationFrame(() => el.classList.add("show"));
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), ms);
  }
  function fail(e) {
    if (e && e.status === 401) { logout(e.message); return; }
    const more = e && e.errors ? "\n\n" + e.errors.slice(0, 5).map(x => "• " + x).join("\n") : "";
    alert((e && e.message || String(e)) + more);
  }
  document.addEventListener("click", e => { const m = $("#sampleMenu"); if (m && m.open && !m.contains(e.target)) m.open = false; });
  window.addEventListener("beforeunload", e => {
    if (S.busy || (S.ed && S.ed.dirty)) { e.preventDefault(); e.returnValue = ""; }
  });

  /* ---------------------------------------------------------------- 로그인 */
  function savedToken() { return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY); }
  function clearToken() { localStorage.removeItem(TOKEN_KEY); sessionStorage.removeItem(TOKEN_KEY); }

  function renderLogin(err) {
    S.repo = null;
    app.innerHTML = `
      <div class="login">
        <div class="brand">CLEMENT <small style="font-weight:600;color:var(--sub)">관리자</small></div>
        <div class="card">
          <h1>관리자 로그인</h1>
          <p class="lead">GitHub 토큰으로 로그인합니다. 저장하면 사이트에 바로 반영돼요.</p>
          <form id="login" autocomplete="off">
            ${err ? `<div class="err" role="alert">${esc(err)}</div>` : ""}
            <label class="field"><span>GitHub 토큰</span>
              <input type="password" name="token" required placeholder="github_pat_로 시작하는 값" spellcheck="false" autocomplete="off"></label>
            <label class="check"><input type="checkbox" name="remember" checked> 이 PC에서 로그인 유지 <small style="color:var(--sub)">(공용 PC에서는 끄세요)</small></label>
            <button class="btn pri" type="submit">로그인</button>
          </form>
          <details>
            <summary>토큰 만드는 법 (처음 한 번)</summary>
            <ol>
              <li>저장소 주인 계정으로 <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub 토큰 만들기</a> 열기</li>
              <li>Token name: <code>CLEMENT 관리자</code>, Expiration: 최대 1년</li>
              <li>Repository access: <b>Only select repositories</b> → <code>${esc(TARGET.repo)}</code></li>
              <li>Permissions → Repository permissions: <b>Contents: Read and write</b>, <b>Pages: Read-only</b></li>
              <li>Generate token → 나온 값을 복사해 위 칸에 붙여넣기 (다시 볼 수 없으니 안전한 곳에 보관)</li>
            </ol>
          </details>
        </div>
      </div>`;
    $("#login").addEventListener("submit", e => {
      e.preventDefault();
      const f = e.target;
      login(f.token.value.trim(), f.remember.checked);
    });
    $("#login input[name=token]").focus();
  }

  async function login(token, remember) {
    if (!token) return renderLogin();
    const b = busy("GitHub 연결 중");
    try {
      const repo = new C.Repo({ token, ...TARGET, fetchFn: window.ADMIN_FETCH });
      await repo.whoami();
      b("상품 목록 불러오는 중");
      await loadAll(repo);
      clearToken();
      (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
      S.repo = repo;
      renderMain();
    } catch (e) {
      if (e.status === 401 || e.status === 403) clearToken();
      renderLogin(e.message);
    } finally { b.close(); }
  }
  function logout(msg) {
    if (S.ed && S.ed.dirty && !confirm("편집 중인 내용이 사라집니다. 로그아웃할까요?")) return;
    clearToken(); S.deploy = null; closeEditor(true); renderLogin(msg);
  }
  async function loadAll(repo) {
    const { snap, data, cats, terms } = await repo.load();
    S.list = data.list; S.cats = cats; S.terms = terms; S.paths = new Set(snap.files.keys());
    S.warn = C.checkAll(S.list, { terms, cats, paths: S.paths });
  }

  /* ---------------------------------------------------------------- 목록 */
  const isReal = p => !!p.real;
  const sizesOf = p => (p.sizes && p.sizes.length ? p.sizes : ["FREE"]).map(String);
  const soldState = p => {
    if (!p.real) return "";
    const sold = (p.soldOut || []).map(String), sz = sizesOf(p);
    const n = sz.filter(s => sold.includes(s)).length;
    return n === 0 ? "" : n === sz.length ? "all" : "some";
  };
  const counts = () => ({
    all: S.list.length, real: S.list.filter(isReal).length,
    sample: S.list.filter(p => !p.real).length, hidden: S.list.filter(p => p.hidden).length,
  });

  function renderMain() {
    app.innerHTML = `
      <header class="top">
        <div class="brand">CLEMENT <small>관리자</small></div>
        <nav class="views" id="views">${VIEWS.map(([k, t]) => `<button type="button" data-view="${k}" class="${S.view === k ? "on" : ""}">${t}</button>`).join("")}</nav>
        <span class="pill" id="deploy" aria-live="polite"><i></i><span></span></span>
        <span class="sp"></span>
        <a class="link" href="index.html" target="_blank" rel="noopener">사이트 보기 ↗</a>
        <button class="btn sm" id="reload" type="button">새로고침</button>
        <button class="btn sm" id="logout" type="button">로그아웃</button>
      </header>
      <main class="main">
        <div class="head">
          <h1>상품 관리</h1>
          <details class="menu" id="sampleMenu">
            <summary class="btn">샘플 정리 ▾</summary>
            <div class="pop">
              <button type="button" data-bulk="hide">샘플 모두 숨기기<small>사이트에서 안 보이게 (언제든 다시 보이기)</small></button>
              <button type="button" data-bulk="show">샘플 모두 보이기<small>숨긴 샘플을 다시 사이트에 표시</small></button>
              <hr>
              <button type="button" data-bulk="delete" class="danger" style="color:var(--err)">샘플 모두 삭제<small>목록에서 완전히 지움</small></button>
            </div>
          </details>
          <button class="btn pri" id="add" type="button">+ 상품 등록</button>
        </div>
        <div id="warn"></div>
        <div class="bar">
          <div class="tabs" role="tablist" id="tabs"></div>
          <input type="search" id="q" placeholder="상품명 · ID 검색" value="${esc(S.q)}" aria-label="상품 검색">
        </div>
        <div id="tbl"></div>
      </main>`;
    setPill(TARGET.branch === "master" ? "" : "err",
      TARGET.branch === "master" ? `${TARGET.owner}/${TARGET.repo} 연결됨` : `테스트 브랜치 '${TARGET.branch}' — 사이트에는 반영되지 않아요`);
    $("#reload").onclick = reload;
    $("#logout").onclick = () => logout();
    $("#views").addEventListener("click", e => {
      const b = e.target.closest("button[data-view]");
      if (!b || b.dataset.view === S.view) return;
      if (S.ed && S.ed.dirty && !confirm("편집 중인 내용이 사라집니다. 이동할까요?")) return;
      closeEditor(true); S.view = b.dataset.view; renderMain();
    });
    if (S.view !== "products") {
      $("#reload").onclick = () => window.AdminShop.render(S.view, $("main.main"));
      return window.AdminShop.render(S.view, $("main.main"));
    }
    $("#add").onclick = () => openEditor(null);
    $("#q").addEventListener("input", e => { S.q = e.target.value.trim(); renderTable(); });
    $("#tabs").addEventListener("click", e => {
      const b = e.target.closest("button[data-f]");
      if (b) { S.filter = b.dataset.f; renderTable(); }
    });
    $("#sampleMenu").addEventListener("click", e => {
      const b = e.target.closest("button[data-bulk]");
      if (b) { $("#sampleMenu").open = false; bulk(b.dataset.bulk); }
    });
    $("#tbl").addEventListener("click", onRowAction);
    renderTable();
  }

  function renderTable() {
    const c = counts();
    const tabs = [["all", "전체", c.all], ["real", "실제 상품", c.real], ["sample", "샘플", c.sample], ["hidden", "숨김", c.hidden]];
    $("#tabs").innerHTML = tabs.map(([k, l, n]) =>
      `<button type="button" role="tab" data-f="${k}" class="${S.filter === k ? "on" : ""}" aria-selected="${S.filter === k}">${l}<b>${n}</b></button>`).join("");
    $("#warn").innerHTML = S.warn.length ? `
      <div class="err-box" role="alert" style="margin-bottom:14px;padding:12px 14px;border-radius:10px;background:var(--err-soft);color:var(--err);font-size:13px">
        <b>저장소의 상품 데이터에 확인할 점이 ${S.warn.length}개 있어요.</b> 이대로는 저장이 거부됩니다. Claude에게 고쳐 달라고 요청하세요.
        <ul style="margin:6px 0 0 18px">${S.warn.slice(0, 5).map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "";

    const q = S.q.toLowerCase();
    const rows = [...S.list.filter(isReal).reverse(), ...S.list.filter(p => !p.real)]
      .filter(p => S.filter === "all" || (S.filter === "real" ? p.real : S.filter === "sample" ? !p.real : p.hidden))
      .filter(p => !q || [p.id, p.name, p.en, p.typeKr, p.color].some(v => String(v || "").toLowerCase().includes(q)));
    if (!rows.length) {
      $("#tbl").innerHTML = `<div class="empty">${S.list.length ? "조건에 맞는 상품이 없어요" : "아직 상품이 없어요. ‘+ 상품 등록’으로 첫 상품을 올려 보세요."}</div>`;
      return;
    }
    $("#tbl").innerHTML = `
      <table class="tbl">
        <thead><tr><th>사진</th><th>상품</th><th>분류</th><th>가격</th><th>상태</th><th></th></tr></thead>
        <tbody>${rows.map(row).join("")}</tbody>
      </table>`;
  }

  function row(p) {
    const sold = soldState(p);
    const tags = [
      p.real ? `<span class="chip real">실제</span>` : `<span class="chip">샘플</span>`,
      p.hidden ? `<span class="chip hid">숨김</span>` : "",
      p.orig ? `<span class="chip off">할인 ${p.off}%</span>` : "",
      p.orig && p.dealEnd ? (ended(p.dealEnd) ? `<span class="chip sold" title="할인가는 그대로예요. 할인을 끝내려면 수정에서 정가를 지우세요">행사 종료일 지남</span>` : `<span class="chip off">${md(p.dealEnd)}까지</span>`) : "",
      sold === "all" ? `<span class="chip sold">품절</span>` : sold === "some" ? `<span class="chip sold">일부 품절</span>` : "",
      p.isNew ? `<span class="chip new">NEW</span>` : "",
    ].join("");
    return `
      <tr class="${p.hidden ? "hid" : ""}" data-id="${esc(p.id)}">
        <td class="c-th"><div class="th" style="background:${esc(p.bg || "#f1f0ec")}">${img(p.img, p.name)}</div></td>
        <td class="nm"><b>${esc(p.name)}</b><small>${esc(p.id)} · ${esc(p.en)}</small></td>
        <td>${esc(p.cat)} · ${esc(p.typeKr)}</td>
        <td class="pr">${p.orig ? `<s>${won(p.orig)}</s>` : ""}${won(p.price)}</td>
        <td><div class="tags">${tags}</div></td>
        <td><div class="acts">
          ${p.real ? `<button class="btn sm" type="button" data-act="edit">수정</button>` : ""}
          <button class="btn sm" type="button" data-act="hide">${p.hidden ? "보이기" : "숨기기"}</button>
          <button class="btn sm danger" type="button" data-act="del">삭제</button>
        </div></td>
      </tr>`;
  }

  function onRowAction(e) {
    const b = e.target.closest("button[data-act]");
    if (!b || S.busy) return;
    const p = S.list.find(x => x.id === b.closest("tr").dataset.id);
    if (!p) return;
    if (b.dataset.act === "edit") openEditor(p);
    else if (b.dataset.act === "hide") toggleHidden(p);
    else if (b.dataset.act === "del") remove(p);
  }

  /* ---------------------------------------------------------------- 저장 공통 */
  async function save(mutate, steps = "저장하는 중") {
    const b = busy(steps);
    try {
      const res = await S.repo.commit(mutate, { onStep: b });
      S.list = res.list; S.paths = res.paths; S.warn = [];
      if ($("#tbl")) renderTable();
      watchDeploy(res.sha);
      return res;
    } finally { b.close(); }
  }
  const mustFind = (list, id) => {
    const p = list.find(x => x.id === id);
    if (!p) throw new Error("이 상품은 그 사이 다른 곳에서 삭제됐습니다. 새로고침해 주세요.");
    return p;
  };

  async function reload() {
    const b = busy("최신 내용 불러오는 중");
    try { await loadAll(S.repo); renderTable(); toast("최신 내용으로 새로고침했어요"); }
    catch (e) { fail(e); } finally { b.close(); }
  }

  async function toggleHidden(p) {
    const hide = !p.hidden;
    try {
      await save(list => {
        const x = mustFind(list, p.id);
        if (hide) x.hidden = true; else delete x.hidden;
        return { list, message: `상품 ${hide ? "숨김" : "다시 보이기"}: ${x.name} (${x.id})` };
      });
      toast(hide ? `‘${p.name}’ 숨겼어요` : `‘${p.name}’ 다시 보여요`);
    } catch (e) { fail(e); }
  }

  async function remove(p) {
    if (!confirm(`‘${p.name}’ (${p.id}) 상품을 삭제할까요?\n${p.real ? "사진 파일도 함께 지워집니다.\n" : ""}되돌리려면 Claude에게 복구를 요청해야 해요.\n\n잠시 내리기만 하려면 ‘숨기기’를 쓰세요.`)) return;
    try {
      await save((list, { snap }) => {
        const x = mustFind(list, p.id);
        const dir = `${C.OUT_DIR}/${x.id}/`;
        const files = x.real ? [...snap.files.keys()].filter(k => k.startsWith(dir)) : [];
        return { list: list.filter(y => y.id !== x.id), remove: files, message: `상품 삭제: ${x.name} (${x.id})` };
      });
      toast(`‘${p.name}’ 삭제했어요`);
    } catch (e) { fail(e); }
  }

  async function bulk(kind) {
    const samples = S.list.filter(p => !p.real);
    if (!samples.length) return toast("샘플 상품이 없어요");
    const target = kind === "hide" ? samples.filter(p => !p.hidden) : kind === "show" ? samples.filter(p => p.hidden) : samples;
    if (!target.length) return toast(kind === "hide" ? "샘플이 이미 모두 숨겨져 있어요" : "숨긴 샘플이 없어요");
    const msg = {
      hide: `샘플 ${target.length}개를 사이트에서 숨길까요?\n실제 상품만 보이게 됩니다. 언제든 다시 보이게 할 수 있어요.`,
      show: `숨긴 샘플 ${target.length}개를 다시 보이게 할까요?`,
      delete: `샘플 ${target.length}개를 모두 삭제할까요?\n되돌리려면 Claude에게 복구를 요청해야 해요. (샘플 사진 파일은 남겨 둡니다)\n\n잠시 안 보이게만 하려면 ‘모두 숨기기’를 쓰세요.`,
    }[kind];
    if (!confirm(msg)) return;
    try {
      await save(list => {
        if (kind === "delete") list = list.filter(p => p.real);
        else list.forEach(p => { if (!p.real) { if (kind === "hide") p.hidden = true; else delete p.hidden; } });
        return { list, message: { hide: "샘플 상품 모두 숨김", show: "샘플 상품 모두 보이기", delete: "샘플 상품 모두 삭제" }[kind] };
      });
      toast({ hide: "샘플을 모두 숨겼어요", show: "샘플을 다시 보이게 했어요", delete: "샘플을 모두 삭제했어요" }[kind]);
    } catch (e) { fail(e); }
  }

  /* ---------------------------------------------------------------- 사이트 반영 확인 */
  function setPill(state, text) {
    const el = $("#deploy");
    if (!el) return;
    el.className = "pill" + (state ? " " + state : "");
    el.querySelector("span").textContent = text;
  }
  async function watchDeploy(sha) {
    if (TARGET.branch !== "master") return setPill("err", `테스트 브랜치 '${TARGET.branch}'에 저장됨 — 사이트에는 반영되지 않아요`);
    const me = S.deploy = { sha };
    setPill("run", "사이트에 반영하는 중… (1~2분)");
    const t0 = Date.now();
    while (S.deploy === me && Date.now() - t0 < 6 * 60e3) {
      await sleep(5000);
      if (S.deploy !== me || !S.repo) return;
      try {
        const b = await S.repo.latestBuild();
        if (b.commit === sha && b.status === "built") return setPill("ok", "사이트 반영 완료");
        if (b.commit === sha && b.status === "errored") return setPill("err", "사이트 반영 실패 — Claude에게 확인을 요청하세요");
      } catch (e) {
        if (e.status === 403 || e.status === 404) return setPill("", "저장 완료 — 1~2분 뒤 사이트에 반영돼요");
      }
    }
    if (S.deploy === me) setPill("", "저장 완료 — 반영 확인이 늦어지고 있어요. 잠시 뒤 사이트를 확인해 주세요");
  }

  /* ---------------------------------------------------------------- 사진 처리 */
  // 사진 테두리 색의 중앙값 → 상품 배경색 (tools/shop.py 의 edge_color 와 같은 방식)
  function edgeColor(src, w, h) {
    const k = 100 / Math.max(w, h), sw = Math.max(1, Math.round(w * k)), sh = Math.max(1, Math.round(h * k));
    const cv = document.createElement("canvas"); cv.width = sw; cv.height = sh;
    const g = cv.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, sw, sh);
    g.drawImage(src, 0, 0, sw, sh);
    const d = g.getImageData(0, 0, sw, sh).data, px = [];
    const at = (x, y) => { const i = (y * sw + x) * 4; px.push([d[i], d[i + 1], d[i + 2]]); };
    for (let x = 0; x < sw; x++) for (const y of [0, 1, sh - 2, sh - 1]) if (y >= 0 && y < sh) at(x, y);
    for (let y = 0; y < sh; y++) for (const x of [0, 1, sw - 2, sw - 1]) if (x >= 0 && x < sw) at(x, y);
    const mid = i => px.map(c => c[i]).sort((a, b) => a - b)[px.length >> 1];
    return "#" + [0, 1, 2].map(i => mid(i).toString(16).padStart(2, "0")).join("");
  }
  const toBlob = (cv, q) => new Promise(r => cv.toBlob(r, "image/webp", q));

  async function processPhoto(file, fit) {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); }
    catch {
      throw new Error(/\.(heic|heif)$/i.test(file.name) || /hei[cf]/i.test(file.type)
        ? `‘${file.name}’: 아이폰 HEIC 사진은 이 브라우저에서 열 수 없어요. JPG로 보내거나, 아이폰 설정 → 카메라 → 포맷 → ‘높은 호환성’으로 찍어 주세요.`
        : `‘${file.name}’ 사진을 열 수 없어요 (jpg · png · webp 가능)`);
    }
    const w = bmp.width, h = bmp.height, bg = edgeColor(bmp, w, h);
    const crop = fit === "crop", s0 = crop ? Math.min(w, h) : Math.max(w, h), S2 = Math.min(s0, MAX_SIDE), k = S2 / s0;
    const cv = document.createElement("canvas"); cv.width = cv.height = S2;
    const g = cv.getContext("2d");
    g.imageSmoothingQuality = "high";
    g.fillStyle = crop ? "#fff" : bg; g.fillRect(0, 0, S2, S2);
    if (crop) g.drawImage(bmp, (w - s0) / 2, (h - s0) / 2, s0, s0, 0, 0, S2, S2);
    else {
      const dx = (s0 - w) / 2 * k, dy = (s0 - h) / 2 * k;
      g.fillStyle = "#fff"; g.fillRect(dx, dy, w * k, h * k);   // 투명 배경 png 는 흰색 위에
      g.drawImage(bmp, dx, dy, w * k, h * k);
    }
    bmp.close && bmp.close();
    let blob;
    for (const q of QUALITIES) {
      blob = await toBlob(cv, q);
      if (!blob || blob.type !== "image/webp") throw new Error("이 브라우저는 사진 변환(webp)을 지원하지 않아요. 크롬이나 엣지에서 열어 주세요.");
      if (blob.size <= C.MAX_KB * 1024) break;
    }
    if (blob.size > C.MAX_KB * 1024) throw new Error(`‘${file.name}’ 사진 용량을 ${C.MAX_KB}KB 아래로 줄이지 못했어요. 다른 사진을 써 주세요.`);
    return { kind: "new", file, blob, url: URL.createObjectURL(blob), bg, small: Math.min(w, h) < MIN_SIDE, sha: null };
  }

  /* ---------------------------------------------------------------- 편집기 */
  // 다른 상품들이 이미 쓰는 종류·컬러 (편집 중인 상품 자신은 빼고 본다)
  const known = () => {
    const types = {}, colors = {}, others = S.list.filter(p => !S.ed || p.id !== S.ed.id);
    for (const p of [...others].reverse()) types[p.typeKr] = { type: p.type, cat: p.cat };   // 앞쪽 상품 우선 (shop.py 와 같음)
    for (const p of others) colors[p.color] = p.hex;                                          // 뒤쪽 상품 우선
    return { types, colors };
  };

  function openEditor(p) {
    if (S.ed) return;
    const blank = { name: "", en: "", cat: S.cats[0] || "", typeKr: "", type: "", color: "", hex: "#1b1b1b", price: "", orig: null, stock: null,
      desc: "", detail: "", points: [], spec: [["소재", ""], ["크기", ""], ["구성", ""]], origin: "", sizes: [], soldOut: [], sizeLabel: "", sizeNote: "", isNew: true, hidden: false };
    const src = p ? { ...blank, ...clone(p) } : blank;
    S.ed = {
      id: p ? p.id : null, src,
      photos: p ? (p.imgs || [p.img]).map(path => ({ kind: "old", path })) : [],
      fit: "pad", tried: false, dirty: false, hexTouched: !!p, processing: 0,
    };
    renderEditor();
  }

  function closeEditor(force) {
    const ed = S.ed;
    if (!ed) return;
    if (!force && ed.dirty && !confirm("저장하지 않은 내용이 사라집니다. 닫을까요?")) return;
    ed.photos.forEach(ph => ph.url && URL.revokeObjectURL(ph.url));
    S.ed = null;
    $(".ed") && $(".ed").remove();
    $(".ed-dim") && $(".ed-dim").remove();
    document.body.style.overflow = "";
  }

  const pairRows = (name, rows, ph) => rows.map(([a, b]) => `
    <div class="pair" data-pair="${name}">
      <input type="text" value="${esc(a)}" placeholder="${esc(ph[0])}" aria-label="${esc(ph[0])}">
      <input type="text" value="${esc(b)}" placeholder="${esc(ph[1])}" aria-label="${esc(ph[1])}">
      <button type="button" data-rm-pair aria-label="이 줄 지우기">×</button>
    </div>`).join("");

  function renderEditor() {
    const ed = S.ed, s = ed.src, { types, colors } = known();
    const typeOpts = cat => [...new Set(S.list.filter(p => p.cat === cat).map(p => p.typeKr))];
    document.body.style.overflow = "hidden";
    const dim = document.createElement("div"); dim.className = "ed-dim";
    const el = document.createElement("aside"); el.className = "ed"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", ed.id ? "상품 수정" : "상품 등록");
    el.innerHTML = `
      <header><h2>${ed.id ? `상품 수정 <small style="font-weight:500;color:var(--sub)">${esc(ed.id)}</small>` : "상품 등록"}</h2>
        <button class="btn sm" type="button" data-close>닫기</button></header>
      <form class="body" id="edf" novalidate>
        <section>
          <h3>사진 <small>첫 장이 대표 사진 · 최대 ${MAX_PHOTOS}장 · 직접 찍은 사진만 (다른 브랜드 로고·태그가 보이면 안 돼요)</small></h3>
          <div class="photos" id="photos"></div>
          <div class="fitrow">
            <span>정사각형 만들기</span>
            <label class="check"><input type="radio" name="fit" value="pad" ${ed.fit === "pad" ? "checked" : ""}> 잘라내지 않고 여백 채우기</label>
            <label class="check"><input type="radio" name="fit" value="crop" ${ed.fit === "crop" ? "checked" : ""}> 가운데를 잘라 쓰기</label>
          </div>
          <input type="file" id="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" multiple hidden>
        </section>

        <section>
          <h3>기본 정보</h3>
          <div class="row2">
            <label class="field"><span>상품명<em>*</em></span><input type="text" name="name" value="${esc(s.name)}" placeholder="레더 토트백 블랙"><small>[특징] [종류] [컬러] 순서로</small></label>
            <label class="field"><span>영문명<em>*</em></span><input type="text" name="en" value="${esc(s.en)}" placeholder="LEATHER TOTE BAG" autocapitalize="characters"><small>영어 대문자, 컬러는 빼고</small></label>
          </div>
          <div class="row3">
            <label class="field"><span>카테고리<em>*</em></span><select name="cat">${S.cats.map(c => `<option ${c === s.cat ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
            <label class="field"><span>종류<em>*</em></span><input type="text" name="typeKr" value="${esc(s.typeKr)}" list="dl-type" placeholder="토트백"><datalist id="dl-type">${typeOpts(s.cat).map(t => `<option value="${esc(t)}">`).join("")}</datalist></label>
            <label class="field" id="typeCode" hidden><span>새 종류 영문 코드<em>*</em></span><input type="text" name="type" value="${esc(types[s.typeKr] ? "" : s.type)}" placeholder="Tote"><small>영문 한 단어 (예: Tote)</small></label>
          </div>
          <div class="row2">
            <label class="field"><span>컬러<em>*</em></span><input type="text" name="color" value="${esc(s.color)}" list="dl-color" placeholder="블랙">
              <datalist id="dl-color">${Object.keys(colors).map(c => `<option value="${esc(c)}">`).join("")}</datalist></label>
            <label class="field"><span>컬러 색상</span><div class="hexrow"><input type="color" name="hex" value="${esc(s.hex)}" aria-label="컬러 색상"><small id="hexNote" style="align-self:center"></small></div></label>
          </div>
        </section>

        <section>
          <h3>가격 · 재고</h3>
          <div class="row3">
            <label class="field"><span>판매가 (원)<em>*</em></span><input type="text" inputmode="numeric" name="price" value="${esc(s.price)}" placeholder="298000"></label>
            <label class="field"><span>정가 (할인할 때만)</span><input type="text" inputmode="numeric" name="orig" value="${esc(s.orig ?? "")}" placeholder="비워 두면 할인 없음"></label>
            <label class="field"><span>남은 수량</span><input type="text" inputmode="numeric" name="stock" value="${esc(s.stock ?? "")}" placeholder="할인 상품은 필수"></label>
          </div>
          <div class="row3">
            <label class="field"><span>행사 종료일 (할인할 때만 · 선택)</span><input type="date" name="dealEnd" value="${esc(s.dealEnd || "")}">
              <small>넣으면 홈 핫딜에 종료까지 남은 시간이 표시돼요. 비워 두면 표시 안 함</small></label>
          </div>
          <small id="priceNote" style="color:var(--sub);font-size:12px"></small>
        </section>

        <section>
          <h3>소개</h3>
          <label class="field"><span>한 줄 소개<em>*</em></span><input type="text" name="desc" value="${esc(s.desc)}" placeholder="각 잡힌 실루엣의 데일리 토트백입니다."><div class="count" id="descCount"></div></label>
          <label class="field"><span>상세 설명</span><textarea name="detail" rows="3" placeholder="상세페이지 첫 문단 (선택)">${esc(s.detail)}</textarea></label>
          <div class="field"><span>특징 <small>3개까지 · 선택</small></span>
            <div class="pairs" id="points">${pairRows("points", s.points, ["제목 (예: 소재)", "설명 (예: 부드러운 소가죽)"])}</div>
            <button type="button" class="add-line" data-add-pair="points">+ 특징 추가</button></div>
        </section>

        <section>
          <h3>상품 정보 <small>실제로 확인한 내용만 적어 주세요</small></h3>
          <div class="pairs" id="spec">${pairRows("spec", s.spec, ["항목", "내용"])}</div>
          <button type="button" class="add-line" data-add-pair="spec">+ 줄 추가</button>
          <label class="field"><span>제조국<em>*</em></span><input type="text" name="origin" value="${esc(s.origin)}" placeholder="대한민국"></label>
        </section>

        <section>
          <h3>사이즈 · 품절</h3>
          <label class="field"><span>사이즈 목록</span><input type="text" name="sizes" value="${esc((s.sizes || []).join(", "))}" placeholder="S, M, L  (쉼표로 구분 · 비워 두면 단일 사이즈)"></label>
          <div class="field"><span>품절 표시 <small>체크한 사이즈는 구매할 수 없어요</small></span><div class="sizes-ck" id="soldOut"></div></div>
          <div class="row2">
            <label class="field"><span>옵션 이름</span><input type="text" name="sizeLabel" value="${esc(s.sizeLabel)}" placeholder="사이즈 (선택)"></label>
            <label class="field"><span>사이즈 안내</span><input type="text" name="sizeNote" value="${esc(s.sizeNote)}" placeholder="평소 사이즈로 고르세요 (선택)"></label>
          </div>
        </section>

        <section>
          <h3>표시</h3>
          <label class="check"><input type="checkbox" name="isNew" ${s.isNew ? "checked" : ""}> NEW 표시</label>
          <label class="check"><input type="checkbox" name="hidden" ${s.hidden ? "checked" : ""}> 사이트에서 숨기기 (저장만 하고 아직 공개 안 함)</label>
        </section>
      </form>
      <footer>
        <ul class="errs" id="errs" hidden></ul>
        <div class="acts"><span class="note">저장하면 1~2분 뒤 사이트에 반영돼요</span>
          <button class="btn" type="button" data-close>취소</button>
          <button class="btn pri" type="button" id="save">${ed.id ? "저장" : "등록"}</button></div>
      </footer>`;
    document.body.append(dim, el);
    ed.soldOut = (s.soldOut || []).map(String);

    const f = $("#edf");
    dim.onclick = () => closeEditor();
    $$("[data-close]", el).forEach(b => b.onclick = () => closeEditor());
    el.addEventListener("keydown", e => { if (e.key === "Escape") closeEditor(); });
    $("#save").onclick = submit;

    // 사진
    const photos = $("#photos"), file = $("#file");
    file.onchange = () => { addFiles([...file.files]); file.value = ""; };
    photos.addEventListener("click", e => {
      const b = e.target.closest("button[data-ph]");
      if (b) {
        const i = +b.closest(".ph").dataset.i, arr = ed.photos;
        if (b.dataset.ph === "rm") { const [x] = arr.splice(i, 1); x.url && URL.revokeObjectURL(x.url); }
        else { const j = b.dataset.ph === "l" ? i - 1 : i + 1; if (j >= 0 && j < arr.length) [arr[i], arr[j]] = [arr[j], arr[i]]; }
        ed.dirty = true; drawPhotos(); validate();
      } else if (e.target.closest(".drop")) file.click();
    });
    photos.addEventListener("keydown", e => { if ((e.key === "Enter" || e.key === " ") && e.target.closest(".drop")) { e.preventDefault(); file.click(); } });
    photos.addEventListener("dragover", e => { e.preventDefault(); $(".drop", photos)?.classList.add("over"); });
    photos.addEventListener("dragleave", () => $(".drop", photos)?.classList.remove("over"));
    photos.addEventListener("drop", e => { e.preventDefault(); $(".drop", photos)?.classList.remove("over"); addFiles([...e.dataTransfer.files]); });
    $$("input[name=fit]", f).forEach(r => r.onchange = () => { ed.fit = r.value; reprocess(); });

    // 쌍 입력 (특징 · 상품 정보)
    f.addEventListener("click", e => {
      const add = e.target.closest("[data-add-pair]");
      if (add) {
        const box = $("#" + add.dataset.addPair);
        if (add.dataset.addPair === "points" && $$(".pair", box).length >= 3) return toast("특징은 3개까지예요");
        box.insertAdjacentHTML("beforeend", pairRows(add.dataset.addPair, [["", ""]], add.dataset.addPair === "points" ? ["제목", "설명"] : ["항목", "내용"]));
        $$(".pair", box).pop().querySelector("input").focus();
        syncPairs(); ed.dirty = true;
      }
      const rm = e.target.closest("[data-rm-pair]");
      if (rm) { rm.closest(".pair").remove(); syncPairs(); ed.dirty = true; validate(); }
    });

    f.addEventListener("input", e => {
      ed.dirty = true;
      const n = e.target.name;
      if (n === "cat") $("#dl-type").innerHTML = typeOpts(f.cat.value).map(t => `<option value="${esc(t)}">`).join("");
      if (n === "color" && colors[f.color.value.trim()]) f.hex.value = colors[f.color.value.trim()];
      if (n === "hex") ed.hexTouched = true;
      if (n === "sizes") drawSold();
      if (n === "en") { const p = e.target.selectionStart; e.target.value = e.target.value.toUpperCase(); e.target.setSelectionRange(p, p); }
      if (n === "soldOut") ed.soldOut = $$("#soldOut input:checked").map(x => x.value);
      refresh();
    });
    f.addEventListener("change", e => { if (e.target.name === "cat") refresh(); });
    f.addEventListener("submit", e => e.preventDefault());

    drawPhotos(); drawSold(); syncPairs(); refresh();
    $("[name=name]", f).focus({ preventScroll: true });
  }

  function syncPairs() {
    const add = $("[data-add-pair=points]");
    if (add) add.hidden = $$("#points .pair").length >= 3;
  }

  function drawPhotos() {
    const ed = S.ed, box = $("#photos");
    if (!box) return;
    box.innerHTML = ed.photos.map((ph, i) => `
      <div class="ph" data-i="${i}">
        ${ph.kind === "old" ? img(ph.path, `사진 ${i + 1}`) : `<img src="${ph.url}" alt="사진 ${i + 1}">`}
        ${i === 0 ? `<span class="lead">대표</span>` : ""}
        ${ph.small ? `<span class="warn">작은 사진 · 흐릴 수 있음</span>` : ""}
        <div class="ctl">
          <span><button type="button" data-ph="l" aria-label="앞으로" ${i === 0 ? "disabled" : ""}>◀</button>
          <button type="button" data-ph="r" aria-label="뒤로" ${i === ed.photos.length - 1 ? "disabled" : ""}>▶</button></span>
          <button type="button" data-ph="rm" aria-label="사진 지우기">✕</button>
        </div>
      </div>`).join("") +
      (ed.processing ? `<div class="drop" aria-busy="true"><b>…</b>사진 변환 중</div>` : "") +
      (ed.photos.length + ed.processing < MAX_PHOTOS ? `<div class="drop" role="button" tabindex="0"><b>+</b>사진 추가<br>(끌어다 놓아도 돼요)</div>` : "");
  }

  async function addFiles(files) {
    const ed = S.ed;
    files = files.filter(f => /^image\//.test(f.type) || /\.(heic|heif)$/i.test(f.name));
    const room = MAX_PHOTOS - ed.photos.length - ed.processing;
    if (files.length > room) toast(`사진은 ${MAX_PHOTOS}장까지예요. ${Math.max(0, room)}장만 추가했어요`);
    files = files.slice(0, Math.max(0, room));
    if (!files.length) return;
    ed.processing += files.length; ed.dirty = true; drawPhotos();
    const errs = [];
    for (const f of files) {
      try { const ph = await processPhoto(f, ed.fit); if (S.ed === ed) ed.photos.push(ph); else URL.revokeObjectURL(ph.url); }
      catch (e) { errs.push(e.message); }
      finally { ed.processing--; if (S.ed === ed) drawPhotos(); }
    }
    if (S.ed !== ed) return;
    if (errs.length) alert(errs.join("\n\n"));
    validate();
  }

  // 정사각형 방식을 바꾸면 새로 올린 사진만 다시 변환 (이미 저장된 사진은 그대로)
  async function reprocess() {
    const ed = S.ed, news = ed.photos.filter(p => p.kind === "new");
    if (!news.length) return;
    const b = busy("사진 다시 변환 중");
    try {
      for (const ph of news) {
        const nx = await processPhoto(ph.file, ed.fit);
        URL.revokeObjectURL(ph.url);
        Object.assign(ph, nx);
      }
      drawPhotos();
    } catch (e) { fail(e); } finally { b.close(); }
  }

  function drawSold() {
    const ed = S.ed, f = $("#edf");
    const sizes = parseSizes(f.sizes.value).map(String);
    const opts = sizes.length ? sizes : ["FREE"];
    $("#soldOut").innerHTML = opts.map(s => `<label><input type="checkbox" name="soldOut" value="${esc(s)}" ${ed.soldOut.includes(s) ? "checked" : ""}>${sizes.length ? esc(s) : "단일 사이즈 품절"}</label>`).join("");
  }
  function parseSizes(v) {
    const parts = v.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
    const uniq = [...new Set(parts)];
    return uniq.every(x => /^\d+$/.test(x)) ? uniq.map(Number) : uniq;
  }
  const num = v => { const t = String(v ?? "").replace(/[,\s원]/g, ""); return t === "" ? null : /^\d+$/.test(t) ? Number(t) : NaN; };

  // 폼 → 필드 값
  function fields() {
    const f = $("#edf"), ed = S.ed, { types } = known();
    const pairs = name => $$(`#${name} .pair`).map(r => $$("input", r).map(i => i.value.trim())).filter(([a, b]) => a || b);
    const typeKr = f.typeKr.value.trim();
    const kt = types[typeKr];
    const sizes = parseSizes(f.sizes.value);
    return {
      name: f.name.value.trim(), en: f.en.value.trim().toUpperCase(), cat: f.cat.value,
      typeKr, type: kt ? kt.type : f.type.value.trim(), typeCat: kt ? kt.cat : null, newType: !kt,
      color: f.color.value.trim(), hex: f.hex.value.toLowerCase(),
      price: num(f.price.value), orig: num(f.orig.value), stock: num(f.stock.value), dealEnd: num(f.orig.value) != null ? f.dealEnd.value : "",
      desc: f.desc.value.trim(), detail: f.detail.value.trim(), points: pairs("points"), spec: pairs("spec"), origin: f.origin.value.trim(),
      sizes, soldOut: sizes.length ? sizes.filter(s => ed.soldOut.includes(String(s))) : (ed.soldOut.includes("FREE") ? ["FREE"] : []),
      sizeLabel: f.sizeLabel.value.trim(), sizeNote: f.sizeNote.value.trim(),
      isNew: f.isNew.checked, hidden: f.hidden.checked,
    };
  }

  // 필드 값을 상품 객체에 반영. 수정이면 기존 항목 순서를 지키고, 새 상품은 shop.py 와 같은 순서로 만든다
  function apply(target, F, { imgs, bg, rank }) {
    const isNewEntry = !("id" in target) || target._new;
    const core = {
      name: F.name, en: F.en, cat: F.cat, type: F.type, typeKr: F.typeKr, color: F.color, hex: F.hex,
      price: F.price, orig: F.orig, off: F.orig != null ? C.offOf(F.price, F.orig) : 0,
      img: imgs[0], bg,
    };
    if (isNewEntry) {
      const id = target.id;
      for (const k of Object.keys(target)) delete target[k];
      Object.assign(target, { id, ...core, rank, delta: 0, isNew: F.isNew, reviews: 0, stock: F.stock ?? 0, desc: F.desc,
        real: true, imgs, origin: F.origin, spec: F.spec });
    } else {
      Object.assign(target, core, { isNew: F.isNew, desc: F.desc, imgs, origin: F.origin, spec: F.spec });
      if (F.stock != null) target.stock = F.stock;
    }
    for (const k of OPTIONAL) {
      const v = F[k];
      if (v == null || v === "" || (Array.isArray(v) && !v.length)) delete target[k]; else target[k] = v;
    }
    if (F.hidden) target.hidden = true; else delete target.hidden;
    return target;
  }

  function localErrors(F) {
    const ed = S.ed, e = [];
    if (ed.processing) e.push("사진을 변환하고 있어요. 잠시만 기다려 주세요");
    if (!ed.photos.length) e.push("사진을 1장 이상 올려 주세요");
    if (!F.typeKr) e.push("종류를 적어 주세요 (예: 토트백)");
    else if (F.typeCat && F.typeCat !== F.cat) e.push(`‘${F.typeKr}’는 ‘${F.typeCat}’ 카테고리의 종류예요. 카테고리를 확인해 주세요`);
    else if (F.newType && !/^[A-Z][A-Za-z]+$/.test(F.type)) e.push(`‘${F.typeKr}’는 처음 쓰는 종류예요. 영문 코드를 영어 한 단어로 적어 주세요 (예: Tote)`);
    if (F.color && !known().colors[F.color] && !ed.hexTouched) e.push(`‘${F.color}’는 처음 쓰는 컬러예요. 옆 ‘컬러 색상’ 칸에서 색을 골라 주세요`);
    for (const k of ["price", "orig", "stock"]) if (Number.isNaN(F[k])) e.push(`${{ price: "판매가", orig: "정가", stock: "남은 수량" }[k]}는 숫자만 적어 주세요`);
    if (F.orig != null && F.stock == null) e.push("할인 상품은 남은 수량이 필요해요 (핫딜에 ‘남은 n개’로 표시)");
    for (const [label, rows] of [["상품 정보", F.spec], ["특징", F.points]])
      for (const [a, b] of rows) {
        if (!b) e.push(`${label} ‘${a}’의 내용을 적어 주세요 (모르면 그 줄을 지워 주세요)`);
        else if (!a) e.push(`${label} ‘${b}’ 앞 칸에 항목 이름을 적어 주세요`);
      }
    return e;
  }

  function validate() {
    const ed = S.ed;
    if (!ed) return [];
    const F = fields();
    const others = S.list.filter(p => p.id !== ed.id);
    const base = ed.id ? clone(S.list.find(p => p.id === ed.id) || { id: ed.id, real: true }) : { id: "새상품", _new: true };
    const draft = apply(base, F, {
      imgs: ed.photos.map((ph, i) => ph.kind === "old" ? ph.path : `new/${i}`), bg: "#ffffff", rank: 1,
    });
    if (!ed.photos.length) { draft.img = "new/0"; draft.imgs = []; }
    const rule = C.checkProduct(draft, { terms: S.terms, cats: S.cats, typeMap: C.typeMapOf(others), paths: null })
      .map(x => x.replace(/^[^:]+: /, ""))
      .filter(x => !/사진\(imgs\)|대표 사진\(img\)|'img' 값|'type' 값|'hex' 값|'(name|en|desc|price|typeKr|color)' 값|남은 수량\(stock\)|'(spec|points)' 는|상품 정보\(spec\)가/.test(x));
    const errs = [...localErrors(F), ...emptyErrors(F), ...rule];
    const banned = rule.some(x => x.includes("쓸 수 없는 표현"));
    const box = $("#errs");
    if (box) {
      const show = ed.tried || banned;
      const list = show ? (ed.tried ? errs : errs.filter(x => x.includes("쓸 수 없는 표현"))) : [];
      box.hidden = !list.length;
      box.innerHTML = list.map(x => `<li>${esc(x)}</li>`).join("");
    }
    return errs;
  }
  function emptyErrors(F) {
    const need = { name: "상품명을", en: "영문명을", color: "컬러를", desc: "한 줄 소개를" };
    const e = Object.entries(need).filter(([k]) => !F[k]).map(([, l]) => `${l} 적어 주세요`);
    if (F.price == null) e.push("판매가를 적어 주세요");
    if (!F.spec.length) e.push("상품 정보를 1줄 이상 적어 주세요 (소재·크기·구성)");
    return e;
  }

  // 화면 안내 문구(글자 수, 할인율, 새 종류 칸) 갱신 + 검사
  function refresh() {
    const f = $("#edf"), ed = S.ed;
    if (!f) return;
    const F = fields();
    $("#typeCode").hidden = !(F.typeKr && F.newType);
    const n = [...F.desc].length, cnt = $("#descCount");
    cnt.textContent = `${n} / 40`; cnt.classList.toggle("over", n > 40);
    const kc = known().colors[F.color];
    $("#hexNote").textContent = !F.color ? "" : kc ? "기존 컬러 색상을 썼어요" : ed.hexTouched ? "새 컬러" : "처음 쓰는 컬러예요 — 색을 골라 주세요";
    $("#priceNote").textContent = Number.isInteger(F.price) && Number.isInteger(F.orig) && F.orig > F.price
      ? `할인율 ${C.offOf(F.price, F.orig)}% — 핫딜에 표시돼요` : F.orig != null && Number.isInteger(F.price) && F.orig <= F.price ? "정가는 판매가보다 커야 해요" : "";
    if (F.dealEnd && ended(F.dealEnd)) $("#priceNote").textContent += (F.orig != null ? " · " : "") + "행사 종료일이 이미 지났어요 — 카운트다운이 표시되지 않아요";
    validate();
  }

  async function submit() {
    const ed = S.ed;
    if (!ed || S.busy) return;
    ed.tried = true;
    const errs = validate();
    if (errs.length) { $("#errs").scrollIntoView({ block: "nearest" }); return; }
    const F = fields();
    const b = busy("사진 올리는 중");
    try {
      const news = ed.photos.filter(p => p.kind === "new");
      for (let i = 0; i < news.length; i++) {
        b(`사진 올리는 중 (${i + 1}/${news.length})`);
        if (!news[i].sha) news[i].sha = await S.repo.createBlob(C.bytesToB64(new Uint8Array(await news[i].blob.arrayBuffer())));
      }
      let savedId;
      const res = await S.repo.commit((list, { snap }) => {
        const p = ed.id ? mustFind(list, ed.id) : null;
        const id = p ? p.id : C.nextId(list), dir = `${C.OUT_DIR}/${id}`;
        const taken = new Set([...snap.files.keys()].filter(k => k.startsWith(dir + "/")));
        let n = Math.max(0, ...[...taken, ...(p && p.imgs || [])].map(k => +((/(\d+)\.webp$/.exec(k) || [])[1] || 0)));
        const imgs = [], add = [];
        for (const ph of ed.photos) {
          if (ph.kind === "old") { imgs.push(ph.path); continue; }
          let path;
          do { n++; path = `${dir}/${String(n).padStart(2, "0")}.webp`; } while (taken.has(path));
          imgs.push(path); add.push({ path, sha: ph.sha });
        }
        const removeOld = p ? (p.imgs || []).filter(x => !imgs.includes(x) && x.startsWith(dir + "/")) : [];
        const first = ed.photos[0];
        const bg = first.kind === "new" ? first.bg : p && p.img === first.path ? p.bg : (p && p.bg) || "#f4f3f0";
        if (p) apply(p, F, { imgs, bg });
        else list.push(apply({ id, _new: true }, F, { imgs, bg, rank: Math.max(0, ...list.map(x => x.rank || 0)) + 1 }));
        savedId = id;
        return { list, add, remove: removeOld, message: `상품 ${p ? "수정" : "등록"}: ${F.name} (${id})` };
      }, { onStep: b });
      S.list = res.list; S.paths = res.paths; S.warn = [];
      const wasNew = !ed.id;
      closeEditor(true);
      renderTable();
      watchDeploy(res.sha);
      toast(`${wasNew ? "등록" : "저장"}했어요 — ${F.name} (${savedId})`, 3500);
    } catch (e) {
      if (e.errors) {
        const box = $("#errs");
        box.hidden = false;
        box.innerHTML = e.errors.map(x => `<li>${esc(x)}</li>`).join("");
      } else fail(e);
    } finally { b.close(); }
  }

  // 배너 · 주문 · 매출 화면(js/admin-shop.js)이 같이 쓰는 것
  window.AdminApp = { S, TARGET, $, $$, esc, won, img, busy, toast, fail, watchDeploy, processPhoto, sleep };

  /* ---------------------------------------------------------------- 시작 */
  const t = savedToken();
  if (t) login(t, !!localStorage.getItem(TOKEN_KEY)); else renderLogin();
})();
