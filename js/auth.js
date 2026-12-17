/* 로그인 · 회원가입
   SHOP.on(쇼핑몰 서버 연결됨)이면 실제 회원(Supabase Auth). 아니면 시안 — 비밀번호는 어디에도 저장·전송하지 않는다 */
(() => {
  const { $, $$, esc, MONO, toast, user } = KL;
  const LIVE = !!(window.SHOP && SHOP.on);
  const AUTH_ERR = m => /Invalid login/i.test(m) ? "이메일 또는 비밀번호가 맞지 않아요." : /not confirmed/i.test(m) ? "가입 확인 메일의 링크를 먼저 눌러 주세요."
    : /already registered|already exists/i.test(m) ? "이미 가입된 이메일이에요. 로그인해 주세요." : /rate limit|too many/i.test(m) ? "잠시 뒤 다시 시도해 주세요." : "처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
  const site = location.href.replace(/[^/]*$/, "");
  const page = document.body.dataset.page;            // "login" | "signup"
  const main = $("main");
  const q = new URLSearchParams(location.search);
  // 로그인 후 돌아갈 곳: 이 사이트 안의 페이지 이름만 허용한다
  const next = /^[a-z]+\.html(\?[^#\s]*)?$/.test(q.get("next") || "") ? q.get("next") : "index.html";

  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const mask = e => { const [a, b] = e.split("@"); return `${a.slice(0, 2)}${"*".repeat(Math.max(2, a.length - 2))}@${b}`; };
  const eye = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg>';
  const fld = (id, label, attrs, extra = "") => `<div class="fld"><label for="${id}">${label}</label>${extra ? `<div class="pw-wrap"><input id="${id}" name="${id}" ${attrs} required aria-required="true">${extra}</div>` : `<input id="${id}" name="${id}" ${attrs} required aria-required="true">`}<p class="err" id="e-${id}" role="alert"></p></div>`;
  const pwBtn = id => `<button type="button" class="eye" data-eye="${id}" aria-label="비밀번호 표시" aria-pressed="false">${eye}</button>`;
  const head = (title, sub) => `<div class="auth-top"><a class="mark" href="index.html" aria-label="CLEMENT 홈">${MONO}</a><h1>${title}</h1><p>${sub}</p></div>
    <nav class="seg" aria-label="로그인 · 회원가입"><a href="login.html${q.get("next") ? `?next=${encodeURIComponent(next)}` : ""}" class="${page === "login" ? "on" : ""}"${page === "login" ? ' aria-current="page"' : ""}>로그인</a><a href="signup.html" class="${page === "signup" ? "on" : ""}"${page === "signup" ? ' aria-current="page"' : ""}>회원가입</a></nav>`;
  const social = `<div class="or"><span>또는</span></div>
    <div class="social"><button type="button" class="k" data-soon="카카오 로그인"><i>K</i>카카오로 계속하기</button>
      <button type="button" class="n" data-soon="네이버 로그인"><i>N</i>네이버로 계속하기</button>
      <button type="button" class="g" data-soon="이메일 인증 로그인"><i>@</i>이메일 인증으로 계속하기</button></div>`;
  const note = LIVE ? "" : '<p class="note">디자인 시안입니다. 입력한 이메일과 비밀번호는 어디에도 전송되지 않고 비밀번호는 저장하지 않습니다. 화면 표시용으로 이름과 가려진 이메일만 이 브라우저에 남습니다.</p>';

  function setErr(id, msg) {
    const p = $(`#e-${id}`), el = $(`#${id}`);
    if (p) p.textContent = msg;
    if (el) { el.setAttribute("aria-invalid", !!msg); msg ? el.setAttribute("aria-describedby", `e-${id}`) : el.removeAttribute("aria-describedby"); }
  }
  function validate(rules) {
    let bad = null;
    Object.keys(rules).forEach(id => { const msg = rules[id]($(`#${id}`).value); setErr(id, msg); if (msg && !bad) bad = $(`#${id}`); });
    return bad;
  }
  const liveCheck = rules => Object.keys(rules).forEach(id => $(`#${id}`).addEventListener("blur", e => { if (e.target.value || e.target.getAttribute("aria-invalid") === "true") setErr(id, rules[id](e.target.value)); }));
  const bindEyes = () => $$("[data-eye]").forEach(b => b.addEventListener("click", () => { const el = $(`#${b.dataset.eye}`), show = el.type === "password";
    el.type = show ? "text" : "password"; b.setAttribute("aria-pressed", show); b.setAttribute("aria-label", show ? "비밀번호 숨기기" : "비밀번호 표시"); b.classList.toggle("on", show); }));

  /* ---------- 로그인 ---------- */
  function login() {
    main.innerHTML = `<div class="auth">${head("로그인", "다시 오신 것을 환영합니다")}
      <form id="f" novalidate>
        ${fld("email", "이메일", 'type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="example@email.com"')}
        ${fld("pw", "비밀번호", 'type="password" autocomplete="current-password" placeholder="비밀번호"', pwBtn("pw"))}
        <div class="auth-row"><label><input type="checkbox" id="keep" checked>로그인 상태 유지</label>
          <span>${LIVE ? '<a href="#" id="forgot">비밀번호 찾기</a>' : '<a href="#" data-soon="아이디 찾기">아이디 찾기</a> · <a href="#" data-soon="비밀번호 찾기">비밀번호 찾기</a>'}</span></div>
        <button class="btn-dark big" type="submit">로그인</button>
        ${LIVE ? "" : `<button class="btn-line demo" type="button" id="demo">데모 계정으로 둘러보기</button>
        <p class="help demo-help">입력 없이 바로 로그인된 화면을 볼 수 있어요.</p>`}
      </form>
      ${LIVE ? "" : social}
      <p class="auth-foot">아직 회원이 아니신가요? <a href="signup.html">회원가입</a></p>
      <p class="auth-foot"><a href="order.html">비회원 주문 조회</a></p>
      ${note}</div>`;
    const rules = { email: v => EMAIL.test(v.trim()) ? "" : "이메일 주소를 정확히 입력해 주세요.", pw: v => v.length >= 8 ? "" : "비밀번호는 8자 이상입니다." };
    liveCheck(rules); bindEyes();
    // 데모 계정: 고정된 표시용 정보로 로그인 상태만 만든다 (실제 계정 · 비밀번호 없음)
    $("#demo")?.addEventListener("click", () => { user.set({ name: "데모 회원", email: mask("demo@example.com") }); location.href = next; });
    $("#forgot")?.addEventListener("click", async e => {
      e.preventDefault();
      const email = $("#email").value.trim();
      if (!EMAIL.test(email)) { setErr("email", "비밀번호를 재설정할 이메일을 먼저 입력해 주세요."); return $("#email").focus(); }
      const { error } = await SHOP.sb.auth.resetPasswordForEmail(email, { redirectTo: site + "login.html?reset=1" });
      toast(error ? AUTH_ERR(error.message) : "비밀번호 재설정 메일을 보냈어요");
    });
    $("#f").addEventListener("submit", async e => {
      e.preventDefault();
      const bad = validate(rules);
      if (bad) { bad.focus(); return toast("입력 내용을 확인해 주세요"); }
      if (LIVE) {
        const btn = $("#f [type=submit]"); btn.disabled = true;
        const { error } = await SHOP.sb.auth.signInWithPassword({ email: $("#email").value.trim(), password: $("#pw").value });
        btn.disabled = false;
        if (error) { setErr("pw", AUTH_ERR(error.message)); return toast(AUTH_ERR(error.message)); }
        await SHOP.me(); location.href = next; return;
      }
      const email = $("#email").value.trim(), masked = mask(email), old = user.get();
      // 시안: 형식만 맞으면 로그인된 것으로 본다. 비밀번호는 읽기만 하고 버린다.
      user.set({ name: old && old.email === masked ? old.name : email.split("@")[0].slice(0, 12), email: masked });
      location.href = next;
    });
  }

  /* ---------- 회원가입 ---------- */
  function signup() {
    const AG = [["g1", true, "만 14세 이상입니다"], ["g2", true, "이용약관에 동의합니다"], ["g3", true, "개인정보 수집 · 이용에 동의합니다"], ["g4", false, "혜택 · 이벤트 알림 수신에 동의합니다"]];
    main.innerHTML = `<div class="auth">${head("회원가입", "가입하고 첫 구매 혜택을 받아보세요")}
      <a class="coupon" href="#f" style="margin:0 0 20px"><span class="l"><small>WELCOME BENEFIT</small><b>첫 구매 10% + 1만원 적립금</b><em>가입 즉시 지급${LIVE ? "" : " (샘플 혜택)"}</em></span><span class="r">가입<br>혜택</span></a>
      <form id="f" novalidate>
        ${fld("email", "이메일", 'type="email" inputmode="email" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="example@email.com"')}
        ${fld("pw", "비밀번호", 'type="password" autocomplete="new-password" placeholder="영문 · 숫자 포함 8자 이상" aria-describedby="pwHelp"', pwBtn("pw"))}
        <div class="meter" id="pwHelp" aria-live="polite"><div><i></i><i></i><i></i></div><span></span></div>
        ${fld("pw2", "비밀번호 확인", 'type="password" autocomplete="new-password" placeholder="비밀번호를 한 번 더 입력"', pwBtn("pw2"))}
        ${fld("name", "이름", 'type="text" autocomplete="name" placeholder="이름"')}
        ${fld("tel", "휴대폰 번호", 'type="tel" inputmode="numeric" autocomplete="tel" placeholder="010-0000-0000"')}
        <section class="agree" style="margin:6px 0 4px"><label class="all"><input type="checkbox" id="agAll">전체 동의</label>
          <ul>${AG.map(([id, req, t]) => `<li><label><input type="checkbox" id="${id}" ${req ? 'data-req aria-required="true"' : ""}><span><em>${req ? "필수" : "선택"}</em>${t}</span></label>${id === "g1" ? "" : '<a href="#" data-soon="약관 보기">보기</a>'}</li>`).join("")}</ul>
          <p class="err" id="e-agree" role="alert"></p></section>
        <button class="btn-dark big" type="submit">가입하기</button>
      </form>
      ${LIVE ? "" : social}
      <p class="auth-foot">이미 회원이신가요? <a href="login.html">로그인</a></p>
      ${note}</div>`;

    const score = v => (v.length >= 8) + (/[a-zA-Z]/.test(v) && /\d/.test(v)) + (/[^a-zA-Z0-9]/.test(v) && v.length >= 10);
    const rules = {
      email: v => EMAIL.test(v.trim()) ? "" : "이메일 주소를 정확히 입력해 주세요.",
      pw: v => v.length >= 8 && /[a-zA-Z]/.test(v) && /\d/.test(v) ? "" : "영문과 숫자를 포함해 8자 이상으로 입력해 주세요.",
      pw2: v => v && v === $("#pw").value ? "" : "비밀번호가 일치하지 않습니다.",
      name: v => v.trim().length >= 2 ? "" : "이름을 2자 이상 입력해 주세요.",
      tel: v => /^01\d-\d{3,4}-\d{4}$/.test(v) ? "" : "휴대폰 번호를 010-0000-0000 형식으로 입력해 주세요.",
    };
    liveCheck(rules); bindEyes();
    const meter = $(".meter");
    $("#pw").addEventListener("input", e => { const v = e.target.value;
      const level = !v ? 0 : rules.pw(v) ? 1 : Math.max(2, score(v));          // 0 없음 · 1 약함 · 2 보통 · 3 안전
      meter.dataset.s = level; $("span", meter).textContent = ["", "약함 · 영문과 숫자를 포함해 8자 이상", "보통", "안전"][level];
      if ($("#pw2").value) setErr("pw2", rules.pw2($("#pw2").value)); });
    $("#tel").addEventListener("input", e => { const d = e.target.value.replace(/\D/g, "").slice(0, 11);
      e.target.value = d.length < 4 ? d : d.length < 8 ? `${d.slice(0, 3)}-${d.slice(3)}` : `${d.slice(0, 3)}-${d.slice(3, d.length - 4)}-${d.slice(-4)}`; });
    const agAll = $("#agAll"), ags = AG.map(([id]) => $(`#${id}`)), reqs = () => ags.filter(a => a.dataset.req !== undefined);
    agAll.addEventListener("change", () => { ags.forEach(a => a.checked = agAll.checked); setErr("agree", ""); });
    ags.forEach(a => a.addEventListener("change", () => { agAll.checked = ags.every(x => x.checked); if (reqs().every(x => x.checked)) setErr("agree", ""); }));

    $("#f").addEventListener("submit", async e => {
      e.preventDefault();
      let bad = validate(rules);
      const need = reqs().filter(a => !a.checked);
      setErr("agree", need.length ? "필수 항목에 동의해 주세요." : "");
      if (!bad && need.length) bad = need[0];
      if (bad) { bad.focus(); return toast("입력 내용을 확인해 주세요"); }
      const name = $("#name").value.trim();
      if (LIVE) {
        const btn = $("#f [type=submit]"); btn.disabled = true;
        const { data, error } = await SHOP.sb.auth.signUp({ email: $("#email").value.trim(), password: $("#pw").value,
          options: { data: { name, phone: $("#tel").value, marketing: $("#g4").checked }, emailRedirectTo: site + "login.html" } });
        btn.disabled = false;
        if (error) { setErr("email", AUTH_ERR(error.message)); return toast(AUTH_ERR(error.message)); }
        if (!data.session) {      // 이메일 확인을 켜 둔 경우: 메일의 링크를 눌러야 로그인할 수 있다
          main.innerHTML = `<section class="order-done"><h1 tabindex="-1">메일을 확인해 주세요</h1><p>${esc(SHOP.mask($("#email")?.value || ""))}로 가입 확인 메일을 보냈어요.<br>메일의 링크를 누르면 가입이 끝나고 첫 구매 혜택이 지급됩니다.</p></section>
            <div class="done-acts"><a class="btn-dark" href="login.html">로그인하러 가기</a></div>`;
          return;
        }
        await SHOP.me();
      } else user.set({ name, email: mask($("#email").value.trim()) });      // 시안: 비밀번호 · 휴대폰 번호는 저장하지 않는다
      document.title = "가입 완료 | CLEMENT";
      main.innerHTML = `<section class="order-done"><svg class="tick" width="72" height="72" viewBox="0 0 72 72" fill="none" aria-hidden="true"><circle cx="36" cy="36" r="33" stroke="currentColor" stroke-width="3"/><path d="M22 37.5 32 47l19-21" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <h1 tabindex="-1">${esc(name)}님, 환영합니다</h1><p>가입이 완료되었습니다. 첫 구매 혜택을 넣어 드렸어요.</p></section>
        <a class="coupon" href="shop.html"><span class="l"><small>WELCOME COUPON</small><b>첫 구매 10% + 1만원 적립금</b><em>주문할 때 바로 적용할 수 있어요${LIVE ? "" : " (샘플)"}</em></span><span class="r">쿠폰<br>도착</span></a>
        <div class="done-acts"><a class="btn-dark" href="shop.html">쇼핑 시작하기</a><a class="btn-line" href="my.html">MY로 가기</a></div>${note.replace('class="note"', 'class="note" style="margin-top:8px"')}`;
      KL.syncUser && KL.syncUser();
      scrollTo(0, 0); $("h1", main).focus();
    });
  }

  // 비밀번호 재설정 메일의 링크로 들어온 경우: 새 비밀번호만 받는다
  function resetPw() {
    main.innerHTML = `<div class="auth">${head("비밀번호 재설정", "새 비밀번호를 입력해 주세요")}
      <form id="f" novalidate>${fld("pw", "새 비밀번호", 'type="password" autocomplete="new-password" placeholder="영문 · 숫자 포함 8자 이상"', pwBtn("pw"))}
        <button class="btn-dark big" type="submit">비밀번호 바꾸기</button></form></div>`;
    bindEyes();
    $("#f").addEventListener("submit", async e => {
      e.preventDefault();
      const v = $("#pw").value;
      if (!(v.length >= 8 && /[a-zA-Z]/.test(v) && /\d/.test(v))) { setErr("pw", "영문과 숫자를 포함해 8자 이상으로 입력해 주세요."); return; }
      const { error } = await SHOP.sb.auth.updateUser({ password: v });
      if (error) return toast(AUTH_ERR(error.message));
      await SHOP.me(); toast("비밀번호를 바꿨어요"); setTimeout(() => location.href = "my.html", 800);
    });
  }

  if (LIVE) {
    (async () => {
      const s = await SHOP.session();
      if (page === "login" && q.get("reset") && s) return resetPw();
      if (s) { await SHOP.me(); return location.replace(page === "login" ? next : "my.html"); }   // 이미 로그인(가입 확인 링크로 들어온 경우 포함)
      if (user.get()) { user.clear(); KL.syncUser && KL.syncUser(); }
      page === "signup" ? signup() : login();
    })();
    return;
  }
  const u = user.get();
  if (page === "login" && u) return location.replace("my.html");     // 이미 로그인했다면 MY로
  page === "signup" ? signup() : login();
})();
