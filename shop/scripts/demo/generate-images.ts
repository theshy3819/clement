// 사용법: npm run demo:images
// 데모 그림(public/demo)을 다시 만든다. 결과 파일은 저장소에 들어 있으므로 그림을 고칠 때만 실행한다.
// 사진이 아니라 이 파일의 SVG 로 그린 단순한 그림이다 (상표·글자 없음). 인터넷에서 받아 오는 것은 없다.
// - 상품: pNN-main.webp (은은한 배경 가운데에 상품 그림), pNN-alt.webp (같은 그림을 크게, 살짝 기울여서. 상세 페이지 추가 사진)
//   상품 순서는 src/lib/commerce/mock.ts 의 seeds 와 같다.
// - 큰 배너: banner-<이름>-pc.webp (1920×600, 그림은 오른쪽), banner-<이름>-mobile.webp (720×767, 그림은 위쪽).
//   제목 글자는 화면이 겹쳐 그리므로 그림에는 넣지 않는다. 배너 문구는 src/lib/commerce/home.ts
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const outDir = path.resolve("public/demo");
const SIZE = 1000;

/** 상품 색: m 기본, d 어두운 부분, l 밝은 부분 */
interface C {
  m: string;
  d: string;
  l: string;
}

const METAL = "#C3C8CF";
const INK = "#2A2C30";

const P = (d: string, fill: string, extra = "") => `<path d="${d}" fill="${fill}" ${extra}/>`;
const S = (d: string, stroke: string, width: number, extra = "") =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const R = (x: number, y: number, w: number, h: number, rx: number, fill: string, extra = "") =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`;
const O = (cx: number, cy: number, rx: number, ry: number, fill: string, extra = "") =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" ${extra}/>`;
const shadow = (rx: number, cy: number) => O(200, cy, rx, 11, "#000", 'opacity=".1"');
const turn = (deg: number, cx: number, cy: number, inner: string) => `<g transform="rotate(${deg} ${cx} ${cy})">${inner}</g>`;

/* ---------- 생활·주방 ---------- */

function tumbler(c: C) {
  return [
    shadow(70, 340),
    P("M148 128 H252 L242 326 Q241 338 229 338 H171 Q159 338 158 326 Z", c.m),
    P("M148 128 H178 L182 338 H171 Q159 338 158 326 Z", c.l, 'opacity=".35"'),
    P("M150 168 H250 L249 186 H151 Z", c.d, 'opacity=".35"'),
    R(140, 96, 120, 36, 10, c.d),
    R(184, 82, 32, 20, 6, c.d),
    R(152, 104, 96, 6, 3, c.l, 'opacity=".4"'),
  ].join("");
}

function containers(lid: C) {
  const glass = "#DCEBEE";
  const box = (x: number, y: number, w: number, h: number) =>
    R(x, y, w, h, 10, glass) + R(x + 10, y + 12, 12, h - 24, 6, "#fff", 'opacity=".7"') + R(x - 6, y - 14, w + 12, 20, 7, lid.m) + R(x + w / 2 - 16, y - 20, 32, 9, 4, lid.d);
  return [shadow(120, 340), box(96, 256, 208, 80), box(118, 176, 164, 62), box(140, 108, 120, 50)].join("");
}

function mug(c: C) {
  return [
    shadow(86, 338),
    S("M262 196 C318 196 318 286 258 288", c.m, 20),
    R(118, 150, 152, 184, 22, c.m),
    O(194, 152, 76, 15, c.d),
    O(194, 154, 64, 10, "#5B4636"),
    R(132, 176, 16, 130, 8, c.l, 'opacity=".4"'),
  ].join("");
}

function storageBox(c: C) {
  return [
    shadow(128, 340),
    P("M92 168 H308 L298 322 Q297 336 283 336 H117 Q103 336 102 322 Z", c.m),
    ...[140, 180, 220, 260].map((x) => S(`M${x} 188 V318`, c.d, 3, 'opacity=".3"')),
    R(78, 138, 244, 38, 10, c.d),
    R(90, 146, 220, 7, 3, c.l, 'opacity=".35"'),
    R(168, 216, 64, 22, 11, c.d),
  ].join("");
}

function towels(c: C) {
  const fold = (y: number, fill: string) =>
    R(96, y, 208, 50, 24, fill) + S(`M118 ${y + 25} H268`, c.d, 3, 'opacity=".45"') + R(96, y, 208, 50, 24, "#000", 'opacity=".03"');
  return [shadow(116, 342), fold(284, c.m), fold(232, c.l), fold(180, c.m), fold(128, c.l), R(232, 128, 16, 206, 2, c.d, 'opacity=".35"')].join("");
}

/* ---------- 식품 ---------- */

const bean = (cx: number, cy: number, r: number, deg: number, fill = "#5B4636") =>
  turn(deg, cx, cy, O(cx, cy, r, r * 0.68, fill) + S(`M${cx - r * 0.7} ${cy} Q${cx} ${cy - r * 0.35} ${cx + r * 0.7} ${cy}`, "#3A2B20", 2.5));

function dripBox(c: C) {
  return [
    shadow(120, 340),
    R(104, 136, 172, 200, 10, c.m),
    R(104, 136, 172, 34, 10, c.d),
    O(190, 246, 46, 46, c.l),
    O(190, 246, 32, 32, "#5B4636"),
    S("M178 200 q-8 -12 0 -22", c.l, 4, 'opacity=".9"'),
    S("M198 200 q-8 -12 0 -22", c.l, 4, 'opacity=".9"'),
    turn(10, 270, 270, R(226, 218, 96, 118, 6, c.l) + R(226, 218, 96, 16, 3, c.d, 'opacity=".5"') + bean(274, 286, 18, -30)),
  ].join("");
}

function coffeeBag(c: C) {
  return [
    shadow(96, 342),
    P("M128 118 H272 L282 328 Q283 340 271 340 H129 Q117 340 118 328 Z", c.m),
    P("M128 118 H160 L152 340 H129 Q117 340 118 328 Z", c.l, 'opacity=".25"'),
    R(126, 98, 148, 26, 4, c.d),
    S("M134 111 H266", c.l, 2, 'opacity=".5" stroke-dasharray="3 5"'),
    R(154, 196, 92, 96, 8, c.l),
    bean(200, 244, 26, -32),
    O(200, 160, 9, 9, c.d),
  ].join("");
}

function teaBox(c: C) {
  const leaf = (cx: number, cy: number, deg: number) =>
    turn(deg, cx, cy, P(`M${cx} ${cy - 26} Q${cx + 20} ${cy} ${cx} ${cy + 26} Q${cx - 20} ${cy} ${cx} ${cy - 26} Z`, c.l) + S(`M${cx} ${cy - 18} V${cy + 18}`, c.d, 2));
  return [
    shadow(124, 340),
    P("M96 176 L128 132 H296 L264 176 Z", c.d),
    R(96, 176, 168, 160, 6, c.m),
    P("M264 176 L296 132 V292 L264 336 Z", c.d, 'opacity=".75"'),
    leaf(166, 256, -28),
    leaf(198, 250, 24),
    S("M300 150 C330 170 320 214 316 232", "#8C8478", 2.5),
    R(296, 232, 40, 50, 5, "#F4EFE3"),
    P("M306 246 H326 V270 H306 Z", c.m, 'opacity=".8"'),
  ].join("");
}

/** 입구가 넓은 유리병. fill 은 내용물 색, dots 는 내용물 알갱이 색 */
function jar(lid: C, fill: string, dots: string[], o: { x: number; y: number; w: number; h: number } = { x: 122, y: 150, w: 156, h: 186 }) {
  const { x, y, w, h } = o;
  const grains: string[] = [];
  // 알갱이 자리는 고정된 무늬 (실행할 때마다 같은 그림)
  let seed = 7;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let i = 0; i < 70; i++) {
    const gx = Math.round(x + 12 + rand() * (w - 24));
    const gy = Math.round(y + 40 + rand() * (h - 50));
    grains.push(O(gx, gy, 7, 5.5, dots[i % dots.length], `transform="rotate(${(i * 47) % 180} ${gx} ${gy})"`));
  }
  return [
    shadow(w * 0.62, y + h + 4),
    `<defs><clipPath id="jar"><rect x="${x + 6}" y="${y + 30}" width="${w - 12}" height="${h - 36}" rx="16"/></clipPath></defs>`,
    R(x, y, w, h, 22, "#E6EEF0"),
    `<g clip-path="url(#jar)">${R(x, y + 30, w, h, 0, fill)}${grains.join("")}</g>`,
    R(x + 12, y + 20, 12, h - 44, 6, "#fff", 'opacity=".6"'),
    R(x + 8, y - 32, w - 16, 40, 9, lid.m),
    R(x + 8, y - 6, w - 16, 10, 4, lid.d),
  ].join("");
}

function nutPouch(c: C) {
  const sachet = (x: number, y: number, deg: number) => turn(deg, x + 36, y + 46, R(x, y, 72, 92, 6, c.l) + R(x, y, 72, 12, 3, c.d, 'opacity=".5"') + O(x + 36, y + 54, 17, 12, "#C99A5B"));
  return [
    shadow(126, 342),
    P("M112 112 H256 L266 328 Q267 340 255 340 H113 Q101 340 102 328 Z", c.m),
    R(110, 94, 148, 24, 4, c.d),
    O(184, 226, 50, 50, "#F6EBD8"),
    ...[
      [166, 212, 20],
      [200, 216, -30],
      [180, 244, 70],
      [208, 246, 10],
      [160, 238, -50],
    ].map(([x, y, d], i) => O(x, y, 13, 8.5, ["#C99A5B", "#A66A3A", "#E2C08A"][i % 3], `transform="rotate(${d} ${x} ${y})"`)),
    sachet(236, 236, 12),
    sachet(258, 248, 24),
  ].join("");
}

function oilBottle(c: C) {
  return [
    shadow(70, 342),
    R(178, 66, 44, 26, 6, c.d),
    R(186, 90, 28, 46, 3, "#D9E2DC"),
    P("M186 132 H214 Q248 150 248 190 V322 Q248 338 232 338 H168 Q152 338 152 322 V190 Q152 150 186 132 Z", "#D9E2DC"),
    P("M160 182 H240 V320 Q240 330 230 330 H170 Q160 330 160 320 Z", "#C98A2B"),
    R(152, 214, 96, 82, 2, c.l),
    O(200, 255, 22, 22, c.m),
    R(164, 190, 9, 120, 4, "#fff", 'opacity=".45"'),
  ].join("");
}

function jamJar(c: C, jam: string) {
  return [
    shadow(92, 334),
    R(124, 178, 152, 150, 30, "#E6EEF0"),
    R(132, 198, 136, 122, 24, jam),
    P("M112 150 Q200 132 288 150 L276 190 Q200 178 124 190 Z", c.m),
    S("M124 190 Q200 178 276 190", c.d, 5),
    R(160, 236, 80, 52, 8, c.l),
    S("M174 254 H226", c.d, 4),
    S("M184 270 H216", c.d, 4, 'opacity=".6"'),
    R(140, 206, 10, 96, 5, "#fff", 'opacity=".4"'),
  ].join("");
}

/* ---------- 뷰티 ---------- */

function tonerBottle(c: C) {
  return [
    shadow(72, 342),
    R(170, 74, 60, 52, 8, c.d),
    R(180, 122, 40, 14, 2, c.l),
    R(146, 134, 108, 204, 18, c.m),
    R(146, 208, 108, 74, 0, c.l),
    S("M166 232 H234", c.d, 4, 'opacity=".55"'),
    S("M166 250 H214", c.d, 4, 'opacity=".35"'),
    R(158, 150, 10, 170, 5, "#fff", 'opacity=".45"'),
  ].join("");
}

function tube(c: C, cap: string) {
  return [
    P("M140 96 H260 L246 292 H154 Z", c.m),
    P("M140 96 H172 L174 292 H154 Z", c.l, 'opacity=".35"'),
    R(134, 84, 132, 18, 3, c.d),
    S("M142 93 H258", c.l, 2, 'opacity=".5" stroke-dasharray="3 5"'),
    R(160, 290, 80, 46, 8, cap),
    O(200, 196, 24, 24, c.l),
    O(200, 196, 11, 11, c.d),
  ].join("");
}

function pumpBottle(c: C) {
  return [
    shadow(84, 342),
    R(193, 112, 14, 60, 2, METAL),
    P("M150 96 H214 Q222 96 222 104 V116 H150 Q140 116 140 106 Q140 96 150 96 Z", INK),
    R(178, 150, 44, 26, 6, INK),
    R(136, 172, 128, 166, 22, c.m),
    R(136, 226, 128, 70, 0, c.l),
    S("M158 250 H242", c.d, 4, 'opacity=".5"'),
    S("M158 268 H214", c.d, 4, 'opacity=".3"'),
    R(148, 188, 10, 134, 5, "#fff", 'opacity=".4"'),
  ].join("");
}

function toothbrushes(c: C) {
  const brush = (x: number, band: string) =>
    R(x - 9, 150, 18, 196, 9, c.m) + R(x - 9, 240, 18, 12, 0, band) + R(x - 8, 70, 16, 86, 8, c.l) + R(x - 14, 60, 28, 56, 6, "#FAFAF8") + S(`M${x - 6} 74 V104 M${x + 6} 74 V104`, "#D5D9DE", 2.5);
  return turn(18, 200, 205, [brush(128, "#6FA8A0"), brush(176, "#E2A04A"), brush(224, "#D97B66"), brush(272, "#6E7FB8")].join(""));
}

/* ---------- 문구·취미 ---------- */

function notebooks(c: C) {
  const book = (deg: number, fill: string, band: string) =>
    turn(deg, 200, 210, R(112, 96, 176, 232, 8, fill) + R(112, 96, 22, 232, 4, "#000", 'opacity=".12"') + R(250, 96, 10, 232, 0, band) + R(158, 140, 70, 34, 4, "#fff", 'opacity=".75"'));
  return [shadow(120, 344), book(-14, c.d, c.l), book(-4, c.l, c.d), book(7, c.m, INK)].join("");
}

function pens() {
  const colors = ["#2A2C30", "#3E6FB0", "#D1584B", "#4E9A6B", "#8562B5"];
  const pen = (x: number, fill: string, i: number) => {
    const y = 92 + (i % 2) * 14;
    return R(x, y, 26, 60, 8, fill) + R(x + 20, y + 10, 5, 46, 2, "#fff", 'opacity=".55"') + R(x + 2, y + 58, 22, 150, 3, "#F4F4F1") + R(x + 2, y + 58, 22, 150, 3, fill, 'opacity=".28"') + R(x + 2, y + 150, 22, 58, 3, fill, 'opacity=".7"') + P(`M${x + 4} ${y + 208} H${x + 22} L${x + 13} ${y + 236} Z`, METAL);
  };
  return turn(-10, 200, 210, colors.map((c, i) => pen(108 + i * 40, c, i)).join(""));
}

function paints() {
  const colors = ["#E4574C", "#F08A3C", "#F4C542", "#8CC152", "#3FA796", "#4A90D9", "#5E6CC4", "#9B59B6", "#D96BA0", "#8D6E53", "#5B6770", "#2A2C30"];
  return [
    shadow(132, 330),
    R(64, 132, 272, 172, 16, "#3A3D44"),
    R(74, 142, 252, 152, 10, "#F3F1EC"),
    ...colors.map((c, i) => R(86 + (i % 6) * 39, 154 + Math.floor(i / 6) * 66, 32, 56, 6, c)),
    turn(-24, 200, 250, R(84, 304, 150, 12, 6, "#C99A5B") + R(232, 302, 36, 16, 3, METAL) + P("M268 302 Q300 304 312 310 Q300 316 268 318 Z", "#5B4636")),
  ].join("");
}

function candles(c: C) {
  const flame = (x: number, y: number) => P(`M${x} ${y - 34} Q${x + 15} ${y - 12} ${x} ${y} Q${x - 15} ${y - 12} ${x} ${y - 34} Z`, "#F4B23E") + O(x, y - 8, 4.5, 7, "#FBE3A1");
  const candle = (x: number, y: number, w: number, h: number) =>
    R(x, y, w, h, 12, "#E6EEF0") + R(x + 7, y + 24, w - 14, h - 31, 8, c.l) + S(`M${x + w / 2} ${y + 24} V${y + 6}`, INK, 3) + flame(x + w / 2, y + 4) + R(x + 12, y + 34, 8, h - 56, 4, "#fff", 'opacity=".6"');
  return [
    shadow(128, 342),
    candle(98, 186, 124, 150),
    candle(238, 240, 84, 96),
    R(238, 300, 84, 20, 0, c.m, 'opacity=".5"'),
    R(98, 268, 124, 34, 0, c.m, 'opacity=".5"'),
  ].join("");
}

/* ---------- 패션잡화 ---------- */

function tote(c: C, handle = c.d) {
  return [
    shadow(118, 337),
    S("M160 178 C160 84 240 84 240 178", handle, 9, 'opacity=".55"'),
    P("M104 172 H296 L308 318 Q309 334 293 334 H107 Q91 334 92 318 Z", c.m),
    P("M104 172 H296 L297.5 190 H102.5 Z", c.d, 'opacity=".3"'),
    P("M118 198 H146 L140 322 H110 Z", c.l, 'opacity=".3"'),
    S("M146 200 C146 66 254 66 254 200", handle, 10),
    R(139, 194, 14, 18, 3, handle),
    R(247, 194, 14, 18, 3, handle),
  ].join("");
}


function socks(c: C) {
  const sock = P("M146 92 H212 V224 Q212 244 230 254 L286 286 Q310 300 298 326 Q288 346 262 338 L174 306 Q146 296 146 264 Z", c.m) + R(146, 92, 66, 30, 4, c.d) + P("M262 272 L286 286 Q310 300 298 326 Q288 346 262 338 L250 334 Q270 306 262 272 Z", c.d) + S("M152 142 H206 M152 158 H206", c.l, 4, 'opacity=".7"');
  return [shadow(110, 350), `<g transform="translate(-44 -6) rotate(-8 200 210)" opacity=".92">${sock}</g>`, `<g transform="translate(26 6) rotate(6 200 210)">${sock}</g>`].join("");
}

function umbrella(c: C) {
  return [
    S("M200 86 V318 Q200 344 222 344 Q242 344 242 324", INK, 8),
    P("M62 214 Q200 40 338 214 Q304 190 269 214 Q234 190 200 214 Q166 190 131 214 Q96 190 62 214 Z", c.m),
    P("M200 72 Q150 130 131 214 Q166 190 200 214 Z", c.d, 'opacity=".28"'),
    P("M200 72 Q250 130 269 214 Q304 190 338 214 Q300 100 200 72 Z", c.l, 'opacity=".3"'),
    R(196, 58, 8, 22, 4, INK),
  ].join("");
}

/** 상품 순서 = mock.ts 의 seeds 순서. bg 는 배경색 [밝은 쪽, 어두운 쪽] (상위 분류마다 비슷한 색조) */
const LIVING: [string, string][] = [["#EEF1EC", "#D6DDD3"], ["#ECEFF1", "#D2D9DD"]];
const FOOD: [string, string][] = [["#F5EEE2", "#E4D8C4"], ["#F3EBE4", "#E0D2C6"]];
const BEAUTY: [string, string][] = [["#F3ECEE", "#E2D3D8"], ["#ECEEF4", "#D3D8E4"]];
const HOBBY: [string, string][] = [["#EEF0F5", "#D5DAE6"], ["#F2EFE6", "#DFD9C8"]];
const GOODS: [string, string][] = [["#ECEAE5", "#D5D1C8"], ["#E8EDEF", "#CFD8DC"]];

const items: { art: string; bg: [string, string] }[] = [
  { art: tumbler({ m: "#7E9C8C", d: "#56705F", l: "#A9C2B4" }), bg: LIVING[0] }, // 스테인리스 텀블러 500ml
  { art: containers({ m: "#6FA8A0", d: "#4C827B", l: "#9CCBC4" }), bg: LIVING[1] }, // 내열 유리 밀폐용기 3종 세트
  { art: mug({ m: "#F1E9DA", d: "#D8CCB6", l: "#FFFFFF" }), bg: LIVING[0] }, // 무광 도자기 머그
  { art: storageBox({ m: "#E9E6DF", d: "#A9A396", l: "#FFFFFF" }), bg: LIVING[1] }, // 접이식 리빙 박스
  { art: towels({ m: "#9DB4C0", d: "#5F7F8E", l: "#FAFAF8" }), bg: LIVING[0] }, // 순면 호텔 타월 4장 세트
  { art: dripBox({ m: "#B5784A", d: "#8A5631", l: "#F4E6D2" }), bg: FOOD[0] }, // 드립백 커피 10개입
  { art: coffeeBag({ m: "#3F3A36", d: "#262220", l: "#E9DCC6" }), bg: FOOD[1] }, // 원두 커피 200g
  { art: teaBox({ m: "#8FA86B", d: "#67804A", l: "#E6EDD3" }), bg: FOOD[0] }, // 허브티 20티백
  { art: jar({ m: "#C9A46A", d: "#A07F49", l: "#E6CFA4" }, "#E9D3A6", ["#C99A5B", "#A66A3A", "#F2E4C4", "#8E3B46"]), bg: FOOD[1] }, // 통곡물 그래놀라 400g
  { art: nutPouch({ m: "#D98F4E", d: "#AD6A30", l: "#FBF3E4" }), bg: FOOD[0] }, // 하루 견과 30봉
  { art: oilBottle({ m: "#B5784A", d: "#3F3A36", l: "#F6EEDC" }), bg: FOOD[1] }, // 저온 압착 참기름 300ml
  { art: jamJar({ m: "#E9D9B4", d: "#B79A5E", l: "#FBF6EA" }, "#C0394B"), bg: FOOD[0] }, // 미니 과일잼 40g
  { art: tonerBottle({ m: "#BFD9E4", d: "#5E8EA3", l: "#F4F9FB" }), bg: BEAUTY[1] }, // 수분 진정 토너 300ml
  { art: shadow(70, 342) + tube({ m: "#F7E3A8", d: "#D7B455", l: "#FFFFFF" }, "#FAFAF8"), bg: BEAUTY[0] }, // 데일리 선크림 50ml
  { art: turn(-14, 200, 210, tube({ m: "#E7B7B0", d: "#BE827A", l: "#FBEDEA" }, "#8A5A54")), bg: BEAUTY[0] }, // 보습 핸드크림 50ml
  { art: pumpBottle({ m: "#A9C4A4", d: "#5F8459", l: "#F2F6EF" }), bg: BEAUTY[1] }, // 약산성 바디워시
  { art: toothbrushes({ m: "#D9B780", d: "#B08C54", l: "#E6CB9C" }), bg: ["#E6EEEA", "#CBD9D2"] }, // 대나무 칫솔 4개입
  { art: notebooks({ m: "#C98A5E", d: "#5E7A8C", l: "#E9E2D2" }), bg: HOBBY[0] }, // 무지 노트 3권 세트
  { art: pens(), bg: HOBBY[1] }, // 젤펜 5색 세트
  { art: paints(), bg: HOBBY[0] }, // 수채 물감 12색
  { art: candles({ m: "#D9B780", d: "#B08C54", l: "#F6EBD3" }), bg: HOBBY[1] }, // 소이 캔들 만들기 키트
  { art: tote({ m: "#EDE4CF", d: "#B9AB88", l: "#F7F1E2" }, "#B07A4A"), bg: GOODS[1] }, // 캔버스 에코백
  { art: socks({ m: "#E9E2D2", d: "#C98A5E", l: "#5E7A8C" }), bg: GOODS[0] }, // 면 양말 5켤레 세트
  { art: umbrella({ m: "#34496B", d: "#1E2D47", l: "#8FA3C4" }), bg: GOODS[1] }, // 3단 접이식 우산
];

function svg(art: string, [light, dark]: [string, string], alt: boolean) {
  const bg = alt
    ? `<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${dark}"/><stop offset="1" stop-color="${light}"/></linearGradient></defs><rect width="400" height="400" fill="url(#bg)"/><circle cx="290" cy="120" r="190" fill="${light}" opacity=".45"/>`
    : `<defs><radialGradient id="bg" cx=".5" cy=".42" r=".75"><stop offset="0" stop-color="${light}"/><stop offset="1" stop-color="${dark}"/></radialGradient></defs><rect width="400" height="400" fill="url(#bg)"/>`;
  const place = alt ? "translate(200 205) rotate(-8) scale(1.14) translate(-200 -205)" : "translate(200 200) scale(.9) translate(-200 -205)";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 400 400">${bg}<g transform="${place}">${art}</g></svg>`;
}

/* ---------- 큰 배너 ---------- */

/** 배너에 올리는 그림 한 개: items 의 번호(0부터) · 가운데 자리 · 크기 (1 = 400px 칸) */
type Spot = { item: number; x: number; y: number; scale: number };

// 그림마다 clipPath·gradient id 가 같아서, 한 SVG 에 여러 개를 넣을 때는 id 를 그림 번호로 바꿔 겹치지 않게 한다
const unique = (art: string, n: number) => art.replace(/id="(\w+)"/g, `id="$1${n}"`).replace(/url\(#(\w+)\)/g, `url(#$1${n})`);

function bannerSvg(w: number, h: number, [from, to]: [string, string], spots: Spot[]) {
  const art = spots
    .map((s, n) => {
      const r = 168 * s.scale;
      return `<circle cx="${s.x}" cy="${s.y}" r="${r}" fill="#fff" opacity=".14"/><g transform="translate(${s.x} ${s.y}) scale(${s.scale}) translate(-200 -210)">${unique(items[s.item].art, n)}</g>`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="bn" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#bn)"/><circle cx="${w * 0.82}" cy="${h * 0.1}" r="${h * 0.7}" fill="#fff" opacity=".05"/><circle cx="${w * 0.1}" cy="${h}" r="${h * 0.5}" fill="#000" opacity=".06"/>${art}</svg>`;
}

/** 배경색은 home.ts 의 배너 background 와 맞춘다 (사진이 뜨기 전에 보이는 색) */
const banners: { name: string; bg: [string, string]; pc: Spot[]; mobile: Spot[] }[] = [
  {
    name: "sale",
    bg: ["#2F5D62", "#1D3D42"],
    pc: [
      { item: 0, x: 1130, y: 310, scale: 1.05 },
      { item: 9, x: 1440, y: 290, scale: 1.2 },
      { item: 12, x: 1740, y: 320, scale: 1.0 },
    ],
    mobile: [
      { item: 9, x: 250, y: 230, scale: 1.05 },
      { item: 0, x: 540, y: 300, scale: 0.85 },
    ],
  },
  {
    name: "new",
    bg: ["#8A5A44", "#5B3A2C"],
    pc: [
      { item: 2, x: 1130, y: 310, scale: 1.0 },
      { item: 20, x: 1440, y: 290, scale: 1.2 },
      { item: 23, x: 1740, y: 310, scale: 1.0 },
    ],
    mobile: [
      { item: 20, x: 250, y: 230, scale: 1.05 },
      { item: 2, x: 540, y: 300, scale: 0.85 },
    ],
  },
];

async function main() {
  await mkdir(outDir, { recursive: true });
  let bytes = 0;
  let count = 0;
  const save = async (name: string, source: string) => {
    const body = await sharp(Buffer.from(source)).webp({ quality: 86, effort: 6 }).toBuffer();
    await writeFile(path.join(outDir, name), body);
    bytes += body.length;
    count++;
  };
  for (const [i, item] of items.entries()) {
    const key = `p${String(i + 1).padStart(2, "0")}`;
    await save(`${key}-main.webp`, svg(item.art, item.bg, false));
    await save(`${key}-alt.webp`, svg(item.art, item.bg, true));
  }
  for (const b of banners) {
    await save(`banner-${b.name}-pc.webp`, bannerSvg(1920, 600, b.bg, b.pc));
    await save(`banner-${b.name}-mobile.webp`, bannerSvg(720, 767, b.bg, b.mobile));
  }
  console.log(`✓ ${count}장, ${(bytes / 1024).toFixed(0)}KB (${outDir})`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
