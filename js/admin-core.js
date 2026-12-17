/* 관리자 핵심: 상품 데이터 읽기/쓰기 · 규칙 검사 · GitHub 커밋
   화면 코드(admin.js)와 분리해 두어 브라우저와 Node 양쪽에서 쓸 수 있다.
   규칙은 tools/shop.py 와 같다 — 한쪽을 고치면 다른 쪽도 맞춘다. */
(function (root) {
  "use strict";

  const PRODUCTS_PATH = "js/products.js";
  const APP_PATH = "js/app.js";
  const BANNED_PATH = "tools/banned_words.txt";
  const OUT_DIR = "assets/products";
  const MAX_KB = 500;
  const FLOAT_KEYS = ["ar", "fy", "fh"];   // 파이썬이 1.0 처럼 쓰는 소수 항목 (JS 는 1 로 써서 변경분이 생기지 않게 맞춘다)

  /* ---------------------------------------------------------------- products.js */
  function parseProducts(text) {
    const a = text.indexOf("["), b = text.lastIndexOf("]");
    if (a < 0 || b < a) throw new Error("상품 데이터 파일 형식을 읽을 수 없습니다");
    return { prefix: text.slice(0, a), list: JSON.parse(text.slice(a, b + 1)), suffix: text.slice(b + 1) };
  }
  function serializeProducts({ prefix, list, suffix }) {
    let body = JSON.stringify(list, null, 1);
    body = body.replace(new RegExp(`("(?:${FLOAT_KEYS.join("|")})": )(-?\\d+)(,?\\n)`, "g"), "$1$2.0$3");
    return prefix + body + suffix;
  }
  function parseCats(appText) {
    const m = appText.match(/const CATS = \[([^\]]*)\]/);
    if (!m) throw new Error("카테고리 목록을 찾을 수 없습니다 (js/app.js)");
    return [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]);
  }

  /* ---------------------------------------------------------------- 금지어 */
  function parseBanned(text) {
    return text.split(/\r?\n/).map(l => l.split("#")[0].trim()).filter(Boolean);
  }
  const isAscii = s => /^[\x00-\x7f]*$/.test(s);
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  function findBanned(text, terms) {
    const low = String(text).toLowerCase(), squashed = low.replace(/\s+/g, "");
    const hits = [];
    for (const t of terms) {
      const tl = t.toLowerCase();
      if (isAscii(tl)) {
        const pat = "(?<![a-z0-9])" + reEsc(tl).replace(/ /g, "[\\s\\-]*") + "(?![a-z0-9])";
        if (new RegExp(pat).test(low)) hits.push(t);
      } else {
        const tk = tl.replace(/\s+/g, "");
        // 두 글자 표현은 '발레 플랫'→'레플' 같은 오탐을 막으려고 띄어쓰기를 지우지 않은 원문에서만 찾는다
        if ((tk.length >= 3 ? squashed : low).includes(tk)) hits.push(t);
      }
    }
    return hits;
  }
  const TEXT_FIELDS = ["name", "en", "typeKr", "color", "desc", "detail", "sizeNote", "sizeLabel", "origin"];
  function textsOf(p) {
    const out = TEXT_FIELDS.map(k => String(p[k] ?? ""));
    for (const pair of [...(p.points || []), ...(p.spec || [])]) out.push(...pair.map(String));
    out.push(...(p.sizes || []).map(String));
    return out;
  }

  /* ---------------------------------------------------------------- 검사 */
  const HEX = /^#[0-9a-fA-F]{6}$/;
  const isInt = v => Number.isInteger(v) && typeof v === "number";
  const validDate = v => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v + "T00:00:00Z")) && new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v;
  const offOf = (price, orig) => (isInt(orig) && isInt(price) && orig > 0 ? Math.round((orig - price) / orig * 100) : 0);

  // ctx: { terms, cats, typeMap, paths(Set) | null }
  function checkProduct(p, ctx) {
    const e = [], id = p.id || "?";
    for (const k of ["id", "name", "en", "cat", "type", "typeKr", "color", "hex", "price", "img", "bg", "rank", "desc"])
      if (p[k] == null || p[k] === "") e.push(`${id}: '${k}' 값이 없습니다`);
    if (!ctx.cats.includes(p.cat)) e.push(`${id}: 카테고리 '${p.cat}' 는 없는 카테고리입니다 (${ctx.cats.join(", ")})`);
    if (!HEX.test(String(p.hex ?? ""))) e.push(`${id}: 컬러 hex '${p.hex}' 형식이 틀렸습니다 (예: #1b1b1b)`);
    if (!HEX.test(String(p.bg ?? ""))) e.push(`${id}: 배경색 bg '${p.bg}' 형식이 틀렸습니다`);
    if (!isInt(p.price) || p.price <= 0) e.push(`${id}: 가격은 0보다 큰 정수(원)여야 합니다`);
    if (p.orig != null) {
      if (!isInt(p.orig) || !isInt(p.price) || p.orig <= p.price) e.push(`${id}: 정가(orig)는 판매가보다 큰 정수여야 합니다`);
      else if (p.off !== offOf(p.price, p.orig)) e.push(`${id}: 할인율(off)이 정가·판매가와 맞지 않습니다`);
    } else if (p.off) e.push(`${id}: 정가(orig) 없이 할인율(off)이 있습니다`);
    if (p.dealEnd != null) {   // 행사 종료일: 홈 핫딜 카운트다운은 이 날짜가 있을 때만 나온다
      if (p.orig == null) e.push(`${id}: 행사 종료일(dealEnd)은 할인 상품(orig 있음)에만 넣을 수 있습니다`);
      if (!validDate(p.dealEnd)) e.push(`${id}: 행사 종료일(dealEnd) '${p.dealEnd}' 형식이 틀렸습니다 (예: 2026-12-31)`);
    }
    const t = ctx.typeMap[p.type];
    if (t && (t[0] !== p.cat || t[1] !== p.typeKr)) e.push(`${id}: 종류 '${p.type}' 는 이미 '${t[0]} · ${t[1]}' 로 쓰이고 있습니다`);
    if (ctx.paths && p.img && !ctx.paths.has(p.img)) e.push(`${id}: 대표 사진 '${p.img}' 파일이 없습니다 (대소문자 포함)`);

    if (p.real) {
      const imgs = p.imgs || [];
      if (!imgs.length) e.push(`${id}: 실제 상품은 사진(imgs)이 1장 이상 있어야 합니다`);
      else if (p.img !== imgs[0]) e.push(`${id}: 대표 사진(img)은 사진 목록의 첫 장이어야 합니다`);
      if (ctx.paths) for (const src of imgs) if (!ctx.paths.has(src)) e.push(`${id}: 사진 '${src}' 파일이 없습니다`);
      if (p.reviews) e.push(`${id}: 실제 상품에 리뷰 수를 임의로 넣을 수 없습니다 (reviews 는 0)`);
      if (!String(p.origin ?? "").trim()) e.push(`${id}: 제조국(origin)이 없습니다`);
      for (const k of ["spec", "points"]) {
        const v = p[k];
        if (v == null && k === "points") continue;
        if (!Array.isArray(v) || !v.every(x => Array.isArray(x) && x.length === 2 && x.every(y => String(y).trim())))
          e.push(`${id}: '${k}' 는 ["항목", "내용"] 쌍의 목록이어야 합니다`);
      }
      if (!p.spec || !p.spec.length) e.push(`${id}: 상품 정보(spec)가 1줄 이상 있어야 합니다 (소재·크기·구성 등)`);
      if ((p.points || []).length > 3) e.push(`${id}: 특징(points)은 3개까지입니다`);
      if ([...String(p.desc ?? "")].length > 40) e.push(`${id}: 한 줄 소개(desc)는 40자 이내로 써 주세요`);
      if (p.orig != null && !isInt(p.stock)) e.push(`${id}: 할인 상품은 남은 수량(stock)이 필요합니다 (핫딜에 표시됨)`);
      const sizes = (p.sizes || []).map(String);
      for (const s of p.soldOut || []) if (!sizes.includes(String(s)) && !(sizes.length === 0 && String(s) === "FREE")) e.push(`${id}: 품절 사이즈 '${s}' 가 사이즈 목록에 없습니다`);
      if (!/^[A-Z0-9 &'\-.]+$/.test(String(p.en ?? ""))) e.push(`${id}: 영문명(en)은 영어 대문자로 써 주세요 (예: LEATHER TOTE BAG)`);
    }
    const hits = [...new Set(textsOf(p).flatMap(x => findBanned(x, ctx.terms)))].sort();
    if (hits.length) e.push(`${id}: 쓸 수 없는 표현이 있습니다 → ${hits.join(", ")}  (다른 브랜드 이름·모델명·복제품 표현 금지)`);
    return e;
  }
  function typeMapOf(list) {
    const m = {};
    for (const p of list) if (!(p.type in m)) m[p.type] = [p.cat, p.typeKr];
    return m;
  }
  function checkAll(list, { terms, cats, paths }) {
    const errors = [], ids = new Set();
    for (const p of list) { if (ids.has(p.id)) errors.push(`${p.id}: 상품 ID 가 중복됩니다`); ids.add(p.id); }
    const ctx = { terms, cats, paths, typeMap: typeMapOf(list) };
    for (const p of list) errors.push(...checkProduct(p, ctx));
    return errors;
  }
  function nextId(list) {
    const nums = list.map(p => /^c(\d+)$/.exec(p.id)).filter(Boolean).map(m => +m[1]);
    return "c" + String((nums.length ? Math.max(...nums) : 0) + 1).padStart(2, "0");
  }

  /* ---------------------------------------------------------------- 메인 배너 (js/banners.js) */
  const BANNERS_PATH = "js/banners.js";
  const BANNER_LINK = /^[a-z0-9-]+\.html(\?[^\s"'<>]*)?(#[\w-]*)?$/;
  const BANNERS_HEAD = `/* 메인 배너 — 관리자 페이지 '배너' 탭에서 고친다. 규칙 검사: tools/shop.py check · js/admin-core.js checkBanners
   img: 배너 사진(정사각형) / id: 상품 사진을 그대로 쓸 때 상품 ID / eye: 작은 제목 / h: 큰 제목 / p: 설명 / to: 누르면 갈 페이지 / hidden: 숨김 */
window.BANNERS = `;
  function parseBanners(text) {
    const a = text.indexOf("["), b = text.lastIndexOf("]");
    if (a < 0 || b < a) throw new Error("배너 파일 형식을 읽을 수 없습니다");
    return JSON.parse(text.slice(a, b + 1));
  }
  const serializeBanners = list => BANNERS_HEAD + JSON.stringify(list, null, 2) + ";\n";
  // tools/shop.py 의 check_banners 와 같은 규칙
  function checkBanners(list, { products, paths, terms }) {
    const e = [], ids = new Set(products.map(p => p.id));
    if (list.length > 8) e.push("배너: 8개까지 넣을 수 있습니다");
    list.forEach((x, i) => {
      const tag = `배너 ${i + 1}`;
      if (!String(x.h || "").trim()) e.push(`${tag}: 큰 제목(h)이 없습니다`);
      for (const [k, mx] of [["eye", 20], ["h", 30], ["p", 40]]) if (String(x[k] || "").length > mx) e.push(`${tag}: '${k}' 는 ${mx}자까지입니다`);
      if (x.id) { if (!ids.has(x.id)) e.push(`${tag}: 상품 '${x.id}' 이(가) 없습니다`); }
      else if (!x.img || !paths.has(x.img)) e.push(`${tag}: 배너 사진 '${x.img}' 파일이 없습니다`);
      if (x.to && !BANNER_LINK.test(x.to)) e.push(`${tag}: 링크는 사이트 안 페이지만 쓸 수 있습니다 (예: shop.html?cat=가방)`);
      const hits = findBanned(["eye", "h", "p"].map(k => x[k] || "").join(" "), terms);
      if (hits.length) e.push(`${tag}: 쓸 수 없는 표현 — ${hits.join(", ")}`);
    });
    return e;
  }

  /* ---------------------------------------------------------------- base64 · 글자 */
  function b64ToText(b64) {
    const bin = atob(b64.replace(/\s/g, ""));
    return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0)));
  }
  function bytesToB64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /* ---------------------------------------------------------------- GitHub */
  class GitHubError extends Error { constructor(msg, status) { super(msg); this.status = status; } }

  class Repo {
    constructor({ token, owner, repo, branch = "master", fetchFn }) {
      this.token = token; this.owner = owner; this.repo = repo; this.branch = branch;
      this.fetch = fetchFn || ((...a) => fetch(...a));
    }
    get base() { return `/repos/${this.owner}/${this.repo}`; }
    async api(path, { method = "GET", body } = {}) {
      let res;
      try {
        res = await this.fetch("https://api.github.com" + path, {
          method, cache: "no-store",
          headers: { Authorization: `Bearer ${this.token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", ...(body ? { "Content-Type": "application/json" } : {}) },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch { throw new GitHubError("GitHub 에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.", 0); }
      if (res.status === 204) return null;
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = { 401: "토큰이 맞지 않거나 만료됐습니다. 다시 로그인해 주세요.", 403: "이 토큰으로는 권한이 없습니다 (저장소 쓰기 권한 확인).", 404: "저장소나 파일을 찾을 수 없습니다 (토큰의 저장소 접근 범위 확인)." }[res.status];
        throw new GitHubError(msg || `GitHub 오류 ${res.status}: ${data.message || ""}`, res.status);
      }
      return data;
    }
    async whoami() {
      const r = await this.api(this.base);
      if (!r.permissions || !r.permissions.push) throw new GitHubError("이 토큰에는 저장소 쓰기(Contents: Read and write) 권한이 없습니다.", 403);
      return r;
    }
    async head() { return (await this.api(`${this.base}/git/ref/heads/${this.branch}`)).object.sha; }
    async snapshot(sha) {
      const commit = await this.api(`${this.base}/git/commits/${sha}`);
      const tree = await this.api(`${this.base}/git/trees/${commit.tree.sha}?recursive=1`);
      if (tree.truncated) throw new GitHubError("저장소 파일이 너무 많아 목록을 다 읽지 못했습니다.", 0);
      const files = new Map(tree.tree.filter(x => x.type === "blob").map(x => [x.path, x.sha]));
      return { sha, treeSha: commit.tree.sha, files };
    }
    async readText(snap, path) {
      const sha = snap.files.get(path);
      if (!sha) throw new GitHubError(`'${path}' 파일이 저장소에 없습니다.`, 404);
      return b64ToText((await this.api(`${this.base}/git/blobs/${sha}`)).content);
    }
    async createBlob(base64) {
      return (await this.api(`${this.base}/git/blobs`, { method: "POST", body: { content: base64, encoding: "base64" } })).sha;
    }
    async latestBuild() { return this.api(`${this.base}/pages/builds/latest`); }

    // 저장소의 최신 상태를 읽어 규칙 검사에 필요한 것을 모은다
    async load() {
      const sha = await this.head(), snap = await this.snapshot(sha);
      const [pText, aText, bText] = await Promise.all([this.readText(snap, PRODUCTS_PATH), this.readText(snap, APP_PATH), this.readText(snap, BANNED_PATH)]);
      const data = parseProducts(pText);
      return { snap, data, cats: parseCats(aText), terms: parseBanned(bText) };
    }

    /* 배너 저장: 커밋 하나. mutate(banners, ctx) → { list, add: [{path, sha}], remove: [path], message } */
    async commitBanners(mutate, { retries = 3, onStep } = {}) {
      for (let attempt = 1; ; attempt++) {
        onStep && onStep(attempt > 1 ? "최신 내용으로 다시 맞추는 중" : "저장소 확인 중");
        const { snap, data, terms } = await this.load();
        const cur = snap.files.has(BANNERS_PATH) ? parseBanners(await this.readText(snap, BANNERS_PATH)) : [];
        const out = await mutate(cur, { snap });
        const add = out.add || [], remove = (out.remove || []).filter(p => snap.files.has(p));
        const paths = new Set(snap.files.keys());
        remove.forEach(p => paths.delete(p)); add.forEach(f => paths.add(f.path));
        const errors = checkBanners(out.list, { products: data.list, paths, terms });
        if (errors.length) { const err = new GitHubError("규칙 검사를 통과하지 못했습니다", 0); err.errors = errors; throw err; }
        onStep && onStep("저장하는 중");
        const tree = await this.api(`${this.base}/git/trees`, { method: "POST", body: { base_tree: snap.treeSha, tree: [
          { path: BANNERS_PATH, mode: "100644", type: "blob", content: serializeBanners(out.list) },
          ...add.map(f => ({ path: f.path, mode: "100644", type: "blob", sha: f.sha })),
          ...remove.map(p => ({ path: p, mode: "100644", type: "blob", sha: null })),
        ] } });
        const commit = await this.api(`${this.base}/git/commits`, { method: "POST", body: { message: out.message, tree: tree.sha, parents: [snap.sha] } });
        try {
          await this.api(`${this.base}/git/refs/heads/${this.branch}`, { method: "PATCH", body: { sha: commit.sha, force: false } });
          return { sha: commit.sha, list: out.list, paths };
        } catch (e) {
          if (e.status === 422 && attempt < retries) continue;
          throw e.status === 422 ? new GitHubError("다른 곳에서 동시에 저장하고 있어 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 422) : e;
        }
      }
    }
    async loadBanners() {
      const { snap, data } = await this.load();
      return { banners: snap.files.has(BANNERS_PATH) ? parseBanners(await this.readText(snap, BANNERS_PATH)) : [], products: data.list, paths: new Set(snap.files.keys()) };
    }

    /* 한 번의 저장 = 커밋 하나.
       mutate(list, ctx) 는 저장 시점의 최신 상품 목록을 받아 { list, add: [{path, sha}], remove: [path], message } 를 돌려준다.
       그 사이 다른 곳(Claude, 다른 관리자 창)에서 저장했으면 최신 상태로 다시 적용한다. */
    async commit(mutate, { retries = 3, onStep } = {}) {
      for (let attempt = 1; ; attempt++) {
        onStep && onStep(attempt > 1 ? "최신 내용으로 다시 맞추는 중" : "저장소 확인 중");
        const { snap, data, cats, terms } = await this.load();
        const out = await mutate(data.list.map(p => JSON.parse(JSON.stringify(p))), { snap, cats, terms });
        const add = out.add || [], remove = (out.remove || []).filter(p => snap.files.has(p));
        const paths = new Set(snap.files.keys());
        remove.forEach(p => paths.delete(p)); add.forEach(f => paths.add(f.path));
        const errors = checkAll(out.list, { terms, cats, paths });
        if (errors.length) { const err = new GitHubError("규칙 검사를 통과하지 못했습니다", 0); err.errors = errors; throw err; }
        const text = serializeProducts({ prefix: data.prefix, list: out.list, suffix: data.suffix });
        onStep && onStep("저장하는 중");
        const tree = await this.api(`${this.base}/git/trees`, { method: "POST", body: { base_tree: snap.treeSha, tree: [
          { path: PRODUCTS_PATH, mode: "100644", type: "blob", content: text },
          ...add.map(f => ({ path: f.path, mode: "100644", type: "blob", sha: f.sha })),
          ...remove.map(p => ({ path: p, mode: "100644", type: "blob", sha: null })),
        ] } });
        const commit = await this.api(`${this.base}/git/commits`, { method: "POST", body: { message: out.message, tree: tree.sha, parents: [snap.sha] } });
        try {
          await this.api(`${this.base}/git/refs/heads/${this.branch}`, { method: "PATCH", body: { sha: commit.sha, force: false } });
          return { sha: commit.sha, list: out.list, paths };
        } catch (e) {
          if (e.status === 422 && attempt < retries) continue;   // 그 사이 다른 저장이 있었다 → 최신 상태에서 다시
          throw e.status === 422 ? new GitHubError("다른 곳에서 동시에 저장하고 있어 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.", 422) : e;
        }
      }
    }
  }

  const api = { PRODUCTS_PATH, BANNERS_PATH, parseBanners, serializeBanners, checkBanners, OUT_DIR, MAX_KB, parseProducts, serializeProducts, parseCats, parseBanned, findBanned, checkProduct, checkAll, typeMapOf, nextId, offOf, b64ToText, bytesToB64, Repo, GitHubError };
  root.AdminCore = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
