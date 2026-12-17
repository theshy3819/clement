"""CLEMENT 상품 관리 도구

  python tools/shop.py add inbox/<폴더> [--dry-run]   폴더의 product.json + 사진으로 상품 등록
  python tools/shop.py check                         전체 상품 데이터 규칙 검사
  python tools/shop.py remove <상품ID>                상품 삭제 (등록한 사진 폴더도 삭제)
  python tools/shop.py list [--real]                 상품 목록

등록 규칙과 product.json 형식은 docs/product-rules.md 에 있다.
사진 처리에는 Pillow 가 필요하다:  python -m pip install --user pillow
"""
import io
import json
import os
import re
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "js", "products.js")
APP = os.path.join(ROOT, "js", "app.js")
BANNED = os.path.join(ROOT, "tools", "banned_words.txt")
OUT_DIR = "assets/products"          # 등록한 사진이 저장되는 곳 (사이트 기준 경로)

PHOTO_EXT = (".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif")
MAX_SIDE = 1200                       # 저장 사진의 한 변 (정사각형)
MIN_SIDE = 600                        # 이보다 작은 원본은 경고
QUALITY = 82
MAX_KB = 500                          # 사진 한 장 최대 용량

REQUIRED_NEW = ["name", "en", "cat", "typeKr", "color", "price", "desc", "spec", "origin"]
ALLOWED_NEW = set(REQUIRED_NEW) | {"type", "hex", "orig", "stock", "dealEnd", "detail", "points", "sizes", "sizeLabel",
                                    "soldOut", "sizeNote", "isNew", "photos", "fit"}
TEXT_FIELDS = ["name", "en", "typeKr", "color", "desc", "detail", "sizeNote", "sizeLabel", "origin"]


# ---------------------------------------------------------------- 데이터 읽기/쓰기
def load():
    s = io.open(DATA, encoding="utf-8").read()
    a, b = s.index("["), s.rindex("]")
    return s[:a], json.loads(s[a:b + 1]), s[b + 1:]


def save(prefix, products, suffix):
    body = json.dumps(products, ensure_ascii=False, indent=1)
    tmp = DATA + ".tmp"
    io.open(tmp, "w", encoding="utf-8", newline="").write(prefix + body + suffix)
    os.replace(tmp, DATA)


def cats():
    m = re.search(r"const CATS = \[([^\]]*)\]", io.open(APP, encoding="utf-8").read())
    return re.findall(r'"([^"]+)"', m.group(1))


def site_path_exists(rel):
    """사이트 경로가 실제 파일과 대소문자까지 같은지 (GitHub Pages 는 대소문자를 구분한다)"""
    cur = ROOT
    for part in rel.split("/"):
        if not os.path.isdir(cur) or part not in os.listdir(cur):
            return False
        cur = os.path.join(cur, part)
    return os.path.isfile(cur)


# ---------------------------------------------------------------- 금지어
def banned_terms():
    terms = []
    for line in io.open(BANNED, encoding="utf-8"):
        t = line.split("#", 1)[0].strip()
        if t:
            terms.append(t)
    return terms


def find_banned(text, terms):
    low = text.lower()
    squashed = re.sub(r"\s+", "", low)
    hits = []
    for t in terms:
        tl = t.lower()
        if all(ord(c) < 128 for c in tl):
            pat = r"(?<![a-z0-9])" + re.escape(tl).replace(r"\ ", r"[\s\-]*") + r"(?![a-z0-9])"
            if re.search(pat, low):
                hits.append(t)
        else:
            tk = re.sub(r"\s+", "", tl)
            # 띄어쓰기로 피해 가는 경우(루이 비통)도 잡되, 두 글자 표현은 '발레 플랫'→'레플' 같은 오탐이 나서 원문에서만 찾는다
            if tk in (squashed if len(tk) >= 3 else low):
                hits.append(t)
    return hits


def texts_of(p):
    out = [str(p.get(k) or "") for k in TEXT_FIELDS]
    for pair in (p.get("points") or []) + (p.get("spec") or []):
        out += [str(x) for x in pair]
    out += [str(x) for x in (p.get("sizes") or [])]
    return out


# ---------------------------------------------------------------- 검사
def valid_date(v):
    import datetime
    if not isinstance(v, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
        return False
    try:
        datetime.date.fromisoformat(v)
        return True
    except ValueError:
        return False


def check_product(p, terms, cat_list, type_map, real_rules=True):
    """상품 하나를 검사해 오류 목록을 돌려준다"""
    e = []
    pid = p.get("id", "?")
    need = ["id", "name", "en", "cat", "type", "typeKr", "color", "hex", "price", "img", "bg", "rank", "desc"]
    for k in need:
        if p.get(k) in (None, ""):
            e.append(f"{pid}: '{k}' 값이 없습니다")
    if p.get("cat") not in cat_list:
        e.append(f"{pid}: 카테고리 '{p.get('cat')}' 는 없는 카테고리입니다 ({', '.join(cat_list)})")
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", str(p.get("hex", ""))):
        e.append(f"{pid}: 컬러 hex '{p.get('hex')}' 형식이 틀렸습니다 (예: #1b1b1b)")
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", str(p.get("bg", ""))):
        e.append(f"{pid}: 배경색 bg '{p.get('bg')}' 형식이 틀렸습니다")
    price, orig = p.get("price"), p.get("orig")
    if not isinstance(price, int) or price <= 0:
        e.append(f"{pid}: 가격은 0보다 큰 정수(원)여야 합니다")
    if orig is not None:
        if not isinstance(orig, int) or not isinstance(price, int) or orig <= price:
            e.append(f"{pid}: 정가(orig)는 판매가보다 큰 정수여야 합니다")
        elif p.get("off") != round((orig - price) / orig * 100):
            e.append(f"{pid}: 할인율(off)이 정가·판매가와 맞지 않습니다")
    elif p.get("off"):
        e.append(f"{pid}: 정가(orig) 없이 할인율(off)이 있습니다")
    t = (p.get("type"), p.get("cat"), p.get("typeKr"))
    if t[0] in type_map and type_map[t[0]] != t[1:]:
        e.append(f"{pid}: 종류 '{t[0]}' 는 이미 '{type_map[t[0]][0]} · {type_map[t[0]][1]}' 로 쓰이고 있습니다")
    if p.get("img") and not site_path_exists(p["img"]):
        e.append(f"{pid}: 대표 사진 '{p['img']}' 파일이 없습니다 (대소문자 포함)")

    if p.get("dealEnd") is not None:   # 행사 종료일: 홈 핫딜 카운트다운은 이 날짜가 있을 때만 나온다
        if p.get("orig") is None:
            e.append(f"{pid}: 행사 종료일(dealEnd)은 할인 상품(orig 있음)에만 넣을 수 있습니다")
        if not valid_date(p["dealEnd"]):
            e.append(f"{pid}: 행사 종료일(dealEnd) '{p['dealEnd']}' 형식이 틀렸습니다 (예: 2026-12-31)")

    if p.get("real") and real_rules:
        imgs = p.get("imgs") or []
        if not imgs:
            e.append(f"{pid}: 실제 상품은 사진(imgs)이 1장 이상 있어야 합니다")
        elif p.get("img") != imgs[0]:
            e.append(f"{pid}: 대표 사진(img)은 사진 목록의 첫 장이어야 합니다")
        for src in imgs:
            if not site_path_exists(src):
                e.append(f"{pid}: 사진 '{src}' 파일이 없습니다")
            elif os.path.getsize(os.path.join(ROOT, src)) > MAX_KB * 1024:
                e.append(f"{pid}: 사진 '{src}' 가 {MAX_KB}KB 보다 큽니다")
        if p.get("reviews"):
            e.append(f"{pid}: 실제 상품에 리뷰 수를 임의로 넣을 수 없습니다 (reviews 는 0)")
        if not str(p.get("origin") or "").strip():
            e.append(f"{pid}: 제조국(origin)이 없습니다")
        for k in ("spec", "points"):
            v = p.get(k)
            if v is None and k == "points":
                continue
            if not isinstance(v, list) or not all(isinstance(x, list) and len(x) == 2 and all(str(y).strip() for y in x) for x in v):
                e.append(f"{pid}: '{k}' 는 [\"항목\", \"내용\"] 쌍의 목록이어야 합니다")
        if not p.get("spec"):
            e.append(f"{pid}: 상품 정보(spec)가 1줄 이상 있어야 합니다 (소재·크기·구성 등)")
        if len(p.get("points") or []) > 3:
            e.append(f"{pid}: 특징(points)은 3개까지입니다")
        if len(str(p.get("desc", ""))) > 40:
            e.append(f"{pid}: 한 줄 소개(desc)는 40자 이내로 써 주세요")
        if p.get("orig") is not None and not isinstance(p.get("stock"), int):
            e.append(f"{pid}: 할인 상품은 남은 수량(stock)이 필요합니다 (핫딜에 표시됨)")
        sizes = [str(x) for x in (p.get("sizes") or [])]
        for s in p.get("soldOut") or []:
            if str(s) not in sizes and not (not sizes and str(s) == "FREE"):   # 단일 사이즈 상품의 전체 품절은 "FREE"
                e.append(f"{pid}: 품절 사이즈 '{s}' 가 사이즈 목록에 없습니다")
        if not re.fullmatch(r"[A-Z0-9 &'\-.]+", str(p.get("en", ""))):
            e.append(f"{pid}: 영문명(en)은 영어 대문자로 써 주세요 (예: LEATHER TOTE BAG)")

    hits = sorted({h for txt in texts_of(p) for h in find_banned(txt, terms)})
    if hits:
        e.append(f"{pid}: 쓸 수 없는 표현이 있습니다 → {', '.join(hits)}  (다른 브랜드 이름·모델명·복제품 표현 금지)")
    return e


def check_all(products=None, quiet=False):
    if products is None:
        _, products, _ = load()
    terms, cat_list = banned_terms(), cats()
    errors, ids, type_map = [], set(), {}
    for p in products:
        if p.get("id") in ids:
            errors.append(f"{p.get('id')}: 상품 ID 가 중복됩니다")
        ids.add(p.get("id"))
    for p in products:   # 종류 → (카테고리, 한글명) 은 먼저 나온 상품 기준
        type_map.setdefault(p.get("type"), (p.get("cat"), p.get("typeKr")))
    for p in products:
        errors += check_product(p, terms, cat_list, type_map)
    errors += check_banners(products, terms)
    if not quiet:
        real = sum(1 for p in products if p.get("real"))
        if errors:
            print(f"검사 실패: {len(errors)}건")
            for x in errors:
                print("  -", x)
        else:
            print(f"검사 통과: 상품 {len(products)}개 (실제 상품 {real}개, 샘플 {len(products) - real}개)")
    return errors


# ---------------------------------------------------------------- 메인 배너 (js/banners.js)
BANNERS = os.path.join(ROOT, "js", "banners.js")
BANNER_LINK = re.compile(r"[a-z0-9-]+\.html(\?[^\s\"'<>]*)?(#[\w-]*)?")


def check_banners(products, terms):
    """배너 파일 검사 — js/admin-core.js 의 checkBanners 와 같은 규칙"""
    if not os.path.exists(BANNERS):
        return []
    s = io.open(BANNERS, encoding="utf-8").read()
    try:
        banners = json.loads(s[s.index("["):s.rindex("]") + 1])
    except ValueError:
        return ["배너: js/banners.js 형식을 읽을 수 없습니다"]
    e, ids = [], {p.get("id") for p in products}
    if len(banners) > 8:
        e.append("배너: 8개까지 넣을 수 있습니다")
    for n, x in enumerate(banners, 1):
        tag = f"배너 {n}"
        if not str(x.get("h", "")).strip():
            e.append(f"{tag}: 큰 제목(h)이 없습니다")
        for k, mx in (("eye", 20), ("h", 30), ("p", 40)):
            if len(str(x.get(k, ""))) > mx:
                e.append(f"{tag}: '{k}' 는 {mx}자까지입니다")
        if x.get("id"):
            if x["id"] not in ids:
                e.append(f"{tag}: 상품 '{x['id']}' 이(가) 없습니다")
        elif not x.get("img") or not site_path_exists(x["img"]):
            e.append(f"{tag}: 배너 사진 '{x.get('img')}' 파일이 없습니다")
        if x.get("to") and not BANNER_LINK.fullmatch(x["to"]):
            e.append(f"{tag}: 링크는 사이트 안 페이지만 쓸 수 있습니다 (예: shop.html?cat=가방)")
        hits = find_banned(" ".join(str(x.get(k, "")) for k in ("eye", "h", "p")), terms)
        if hits:
            e.append(f"{tag}: 쓸 수 없는 표현 — {', '.join(hits)}")
    return e


# ---------------------------------------------------------------- 사진 처리
def open_image(path):
    from PIL import Image, ImageOps
    if path.lower().endswith((".heic", ".heif")):
        try:
            import pillow_heif
            pillow_heif.register_heif_opener()
        except ImportError:
            sys.exit(f"HEIC 사진을 열려면 먼저 설치하세요:  python -m pip install --user pillow-heif\n  ({path})")
    im = ImageOps.exif_transpose(Image.open(path))     # 휴대폰 사진의 회전 정보 반영
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        bgim = Image.new("RGBA", im.size, (255, 255, 255, 255))
        bgim.alpha_composite(im)
        im = bgim
    return im.convert("RGB")


def edge_color(im):
    """사진 테두리 색의 중앙값 → 상품 배경색"""
    w, h = im.size
    small = im.resize((max(1, w * 100 // max(w, h)), max(1, h * 100 // max(w, h))))
    sw, sh = small.size
    px = small.load()
    edge = [px[x, y] for x in range(sw) for y in (0, 1, sh - 2, sh - 1)] + [px[x, y] for y in range(sh) for x in (0, 1, sw - 2, sw - 1)]
    mid = lambda i: sorted(c[i] for c in edge)[len(edge) // 2]
    return tuple(mid(i) for i in range(3))


def square(im, fit, bg):
    from PIL import Image
    w, h = im.size
    if fit == "crop":
        s = min(w, h)
        im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s))
    else:   # pad: 잘라내지 않고 배경색으로 채워 정사각형으로
        s = max(w, h)
        canvas = Image.new("RGB", (s, s), bg)
        canvas.paste(im, ((s - w) // 2, (s - h) // 2))
        im = canvas
    if im.size[0] > MAX_SIDE:
        im = im.resize((MAX_SIDE, MAX_SIDE), Image.LANCZOS)
    return im


def hexc(rgb):
    return "#%02x%02x%02x" % rgb


# ---------------------------------------------------------------- 명령
def cmd_add(folder, dry):
    folder = os.path.abspath(folder)
    spec_path = os.path.join(folder, "product.json")
    if not os.path.isfile(spec_path):
        sys.exit(f"{spec_path} 가 없습니다. 등록 규칙 문서의 product.json 형식을 참고하세요.")
    try:
        spec = json.load(io.open(spec_path, encoding="utf-8"))
    except json.JSONDecodeError as ex:
        sys.exit(f"product.json 형식 오류: {ex}")

    errs = [f"'{k}' 항목이 없습니다" for k in REQUIRED_NEW if spec.get(k) in (None, "", [])]
    errs += [f"'{k}' 는 쓸 수 없는 항목입니다" for k in spec if k not in ALLOWED_NEW]
    for k in ("price", "orig", "stock"):
        if spec.get(k) is not None and (not isinstance(spec[k], int) or isinstance(spec[k], bool)):
            errs.append(f"'{k}' 는 숫자(원 단위 정수)로 써 주세요 (예: 298000)")
    if spec.get("orig") is not None and spec.get("stock") is None:
        errs.append("할인 상품(orig 있음)은 남은 수량 'stock' 이 필요합니다 (핫딜에 '남은 n개'로 표시)")
    if errs:
        sys.exit("product.json 확인 필요:\n  - " + "\n  - ".join(errs))

    prefix, products, suffix = load()
    # 종류: 같은 한글 이름이 있으면 그 코드를 쓰고, 새 종류면 영문 코드(type)를 받는다
    known = {p["typeKr"]: (p["type"], p["cat"]) for p in reversed(products)}
    if spec["typeKr"] in known:
        ptype, tcat = known[spec["typeKr"]]
        if tcat != spec["cat"]:
            sys.exit(f"'{spec['typeKr']}' 는 '{tcat}' 카테고리의 종류입니다. cat 을 확인하세요.")
    elif spec.get("type"):
        ptype = spec["type"]
        if not re.fullmatch(r"[A-Z][A-Za-z]+", ptype):
            sys.exit("새 종류의 영문 코드(type)는 영문 한 단어로 써 주세요 (예: Tote)")
    else:
        sys.exit(f"'{spec['typeKr']}' 는 처음 쓰는 종류입니다. 영문 코드 type 을 함께 넣어 주세요. 기존 종류: "
                 + ", ".join(sorted(known)))
    hexv = spec.get("hex")
    if not hexv:
        known_hex = {p["color"]: p["hex"] for p in products}
        if spec["color"] not in known_hex:
            sys.exit(f"'{spec['color']}' 는 처음 쓰는 컬러입니다. hex 색상값을 넣어 주세요 (예: #1b1b1b)")
        hexv = known_hex[spec["color"]]

    # 사진
    names = spec.get("photos") or sorted(f for f in os.listdir(folder) if f.lower().endswith(PHOTO_EXT))
    if not names:
        sys.exit("폴더에 사진이 없습니다 (jpg · png · webp · heic)")
    for n in names:
        if not os.path.isfile(os.path.join(folder, n)):
            sys.exit(f"사진 '{n}' 이 폴더에 없습니다")
    fit = spec.get("fit", "pad")
    if fit not in ("pad", "crop"):
        sys.exit("fit 은 pad(잘라내지 않음) 또는 crop(정사각형으로 자름) 입니다")

    num = max(int(p["id"][1:]) for p in products if re.fullmatch(r"c\d+", p["id"])) + 1
    pid = "c%02d" % num
    rel_dir = f"{OUT_DIR}/{pid}"
    out_dir = os.path.join(ROOT, *rel_dir.split("/"))

    warnings, imgs, bg = [], [], None
    try:
        from PIL import Image  # noqa: F401
    except ImportError:
        sys.exit("사진 처리에 Pillow 가 필요합니다:  python -m pip install --user pillow")
    processed = []
    for i, n in enumerate(names, 1):
        im = open_image(os.path.join(folder, n))
        if min(im.size) < MIN_SIDE:
            warnings.append(f"사진 '{n}' 이 작습니다 ({im.size[0]}×{im.size[1]}). 흐리게 보일 수 있어요.")
        c = edge_color(im)
        if bg is None:
            bg = c
        processed.append((f"{i:02d}.webp", square(im, fit, c)))
        imgs.append(f"{rel_dir}/{i:02d}.webp")

    entry = {
        "id": pid, "name": spec["name"].strip(), "en": spec["en"].strip(), "cat": spec["cat"], "type": ptype,
        "typeKr": spec["typeKr"], "color": spec["color"], "hex": hexv, "price": spec["price"],
        "orig": spec.get("orig"), "off": round((spec["orig"] - spec["price"]) / spec["orig"] * 100) if isinstance(spec.get("orig"), int) and spec["orig"] > 0 else 0,
        "img": imgs[0], "bg": hexc(bg), "rank": max(p["rank"] for p in products) + 1, "delta": 0,
        "isNew": spec.get("isNew", True), "reviews": 0, "stock": spec.get("stock", 0), "desc": spec["desc"].strip(),
        "real": True, "imgs": imgs, "origin": spec["origin"].strip(), "spec": spec["spec"],
    }
    for k in ("dealEnd", "detail", "points", "sizes", "sizeLabel", "soldOut", "sizeNote"):
        if spec.get(k) not in (None, "", []):
            entry[k] = spec[k]

    # 사진 저장 전에 데이터 규칙부터 검사 (사진 파일 존재 검사는 저장 후에)
    terms, cat_list = banned_terms(), cats()
    type_map = {}
    for p in products:
        type_map.setdefault(p["type"], (p["cat"], p["typeKr"]))
    pre = [x for x in check_product(entry, terms, cat_list, type_map) if "파일이 없습니다" not in x]
    if pre:
        sys.exit("등록할 수 없습니다:\n  - " + "\n  - ".join(pre))

    if dry:
        print(json.dumps(entry, ensure_ascii=False, indent=1))
        print(f"\n(미리보기) 사진 {len(imgs)}장 → {rel_dir}/  배경색 {entry['bg']}")
        for w in warnings:
            print("경고:", w)
        return

    os.makedirs(out_dir, exist_ok=False)
    try:
        for fname, im in processed:
            im.save(os.path.join(out_dir, fname), "WEBP", quality=QUALITY, method=6)   # 위치정보 등 메타데이터는 저장하지 않음
        errors = check_all(products + [entry], quiet=True)
        if errors:
            raise ValueError("\n  - ".join(errors))
        save(prefix, products + [entry], suffix)
    except Exception as ex:
        shutil.rmtree(out_dir, ignore_errors=True)
        sys.exit(f"등록을 취소했습니다:\n  - {ex}")

    kb = sum(os.path.getsize(os.path.join(out_dir, f)) for f, _ in processed) // 1024
    print(f"등록 완료: {pid} {entry['name']}  ({entry['price']:,}원)")
    print(f"  사진 {len(imgs)}장 → {rel_dir}/ (합계 {kb}KB), 배경색 {entry['bg']}")
    print(f"  확인: product.html?id={pid}")
    for w in warnings:
        print("경고:", w)


def cmd_remove(pid):
    prefix, products, suffix = load()
    hit = [p for p in products if p["id"] == pid]
    if not hit:
        sys.exit(f"상품 '{pid}' 가 없습니다")
    save(prefix, [p for p in products if p["id"] != pid], suffix)
    d = os.path.join(ROOT, *OUT_DIR.split("/"), pid)
    if hit[0].get("real") and os.path.isdir(d):
        shutil.rmtree(d)
    print(f"삭제 완료: {pid} {hit[0]['name']}")


def cmd_list(real_only):
    _, products, _ = load()
    for p in products:
        if real_only and not p.get("real"):
            continue
        tag = ("실제" if p.get("real") else "샘플") + (" · 숨김" if p.get("hidden") else "")
        print(f"{p['id']}  [{tag}] {p['cat']}/{p['typeKr']}  {p['name']}  {p['price']:,}원" + (f"  (정가 {p['orig']:,}, {p['off']}%)" if p.get("orig") else ""))


def main(argv):
    if len(argv) < 2 or argv[1] in ("-h", "--help"):
        print(__doc__)
        return
    cmd, args = argv[1], argv[2:]
    if cmd == "add" and args:
        cmd_add(args[0], "--dry-run" in args)
    elif cmd == "check":
        sys.exit(1 if check_all() else 0)
    elif cmd == "remove" and args:
        cmd_remove(args[0])
    elif cmd == "list":
        cmd_list("--real" in args)
    else:
        print(__doc__)
        sys.exit(2)


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    main(sys.argv)
