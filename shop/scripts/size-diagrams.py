# 실측 사이즈 측정 그림(SVG)을 만든다. 사용: python size_svgs.py <출력 폴더>
import os, sys
out = sys.argv[1]
W = 860
PINK = "#f0145a"
FONT = "'Pretendard','Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',sans-serif"

def shape(d, w=3, fill="#fff"):
    return f'<path d="{d}" fill="{fill}" stroke="#111" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="round"/>'
def thin(d, w=1.6, dash=None, color="#444"):
    da = f' stroke-dasharray="{dash}"' if dash else ""
    return f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"{da}/>'
def label(x, y, text, anchor="middle"):
    return (f'<text x="{x}" y="{y}" text-anchor="{anchor}" dominant-baseline="central" font-size="19" font-weight="600" fill="#111" '
            f'stroke="#fff" stroke-width="7" stroke-linejoin="round" paint-order="stroke">{text}</text>')
def m(x1, y1, x2, y2, text=None, lx=None, ly=None, anchor="middle"):
    s = (f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{PINK}" stroke-width="3" stroke-dasharray="2 6" stroke-linecap="round"/>'
         f'<circle cx="{x1}" cy="{y1}" r="5.5" fill="{PINK}"/><circle cx="{x2}" cy="{y2}" r="5.5" fill="{PINK}"/>')
    if text:
        s += label((x1 + x2) / 2 if lx is None else lx, (y1 + y2) / 2 if ly is None else ly, text, anchor)
    return s
def svg(name, h, body, title, unit="단면(cm)"):
    doc = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {h}" width="{W}" height="{h}" font-family="{FONT}" role="img" aria-label="{title}">'
           f'<title>{title}</title><rect width="{W}" height="{h}" fill="#fff"/>'
           f'<rect x="1.5" y="1.5" width="{W-3}" height="{h-3}" fill="none" stroke="#bdbdbd" stroke-width="3"/>'
           f'<text x="{W-44}" y="58" text-anchor="end" font-size="24" font-weight="700" fill="#b5b5b5">{unit}</text>'
           + "".join(body) + '</svg>')
    with open(os.path.join(out, f"size-{name}.svg"), "w", encoding="utf-8", newline="\n") as f:
        f.write(doc)

# ---- 상의
svg("top", 720, [
    shape("M365,150 Q430,195 495,150 L610,195 L745,540 L688,565 L575,315 L580,620 L280,620 L285,315 L172,565 L115,540 L250,195 Z"),
    thin("M365,150 Q430,168 495,150"), thin("M281,598 L579,598"), thin("M124,518 L181,543"), thin("M736,518 L679,543"),
    m(250,195,610,195,"어깨단면",lx=318), m(285,315,575,315,"가슴단면"), m(510,157,510,620,"총장",ly=470),
    m(222,184,87,529,"소매길이"), m(610,195,575,315,"암홀단면",lx=634,ly=262,anchor="start"), m(280,650,580,650,"밑단단면"),
], "상의 실측 사이즈 측정 위치")

# ---- 아우터
svg("outer", 740, [
    shape("M372,140 L488,140 L615,195 L750,585 L690,610 L578,330 L592,650 L445,662 L430,650 L415,662 L268,650 L282,330 L170,610 L110,585 L245,195 Z"),
    thin("M390,165 L470,165", 2), thin("M372,140 L390,165 L345,270 L372,262 L352,300 L430,480", 2), thin("M488,140 L470,165 L515,270 L488,262 L508,300 L430,480", 2),
    thin("M430,480 L430,650", 2), thin("M300,545 h70 v16 h-70 Z"), thin("M490,545 h70 v16 h-70 Z"),
    '<circle cx="410" cy="505" r="8" fill="#9a9a9a"/><circle cx="450" cy="505" r="8" fill="#9a9a9a"/>',
    m(245,195,615,195,"어깨단면",lx=306), m(282,330,578,330,"가슴단면",lx=345), m(540,162,540,655,"총장",ly=525),
    m(217,185,82,575,"소매길이"), m(615,195,578,330,"암홀단면",lx=640,ly=268,anchor="start"), m(268,690,592,690,"밑단단면"),
], "아우터 실측 사이즈 측정 위치")

# ---- 바지
svg("pants", 790, [
    shape("M300,130 L560,130 L578,260 L628,690 L540,690 L430,340 L320,690 L232,690 L282,260 Z"),
    thin("M297,152 L563,152"), thin("M330,152 Q332,205 288,215"), thin("M530,152 Q528,205 572,215"),
    '<circle cx="444" cy="141" r="5" fill="#9a9a9a"/>',
    m(300,104,560,104,"허리단면"), m(283,255,577,255,"힙단면",lx=350), m(430,130,430,340,"밑위길이",lx=442,ly=205,anchor="start"),
    m(272,342,430,342,"허벅지단면",lx=351,ly=372), m(690,130,690,690,"총장"), m(232,718,320,718,"밑단단면",ly=750),
], "바지 실측 사이즈 측정 위치")

# ---- 스커트
svg("skirt", 720, [
    shape("M335,160 L525,160 L625,610 Q430,642 235,610 Z"), thin("M330,182 L530,182"),
    m(335,136,525,136,"허리단면"), m(305,295,555,295,"힙단면"), m(690,160,690,625,"총장"), m(235,662,625,662,"밑단단면"),
], "스커트 실측 사이즈 측정 위치")

# ---- 원피스
svg("dress", 800, [
    shape("M380,120 Q430,165 480,120 L560,155 L640,250 L592,285 L548,240 L532,370 L630,700 Q430,732 230,700 L328,370 L312,240 L268,285 L220,250 L300,155 Z"),
    thin("M380,120 Q430,138 480,120"), thin("M328,370 L532,370", 1.4, "5 5", "#888"),
    m(300,155,560,155,"어깨단면",ly=186), m(312,240,548,240,"가슴단면"), m(328,370,532,370,"허리단면"),
    m(582,137,662,232,"소매길이",lx=640,ly=170,anchor="start"), m(745,122,745,714,"총장"), m(230,756,630,756,"밑단단면"),
], "원피스 실측 사이즈 측정 위치")

# ---- 가방
svg("bag", 720, [
    shape("M315,300 C315,120 505,120 505,300", 3, "none"), shape("M347,300 C347,157 473,157 473,300", 3, "none"),
    shape("M585,300 L660,275 L690,580 L610,610 Z"), shape("M235,300 L585,300 L610,610 L210,610 Z"),
    thin("M233,324 L587,324"),
    m(210,645,610,645,"가로"), m(160,300,160,610,"세로"), m(626,640,706,610,"폭",lx=716,ly=650,anchor="start"),
    m(410,166,410,300,"손잡이 높이",ly=236),
], "가방 실측 사이즈 측정 위치", "단위(cm)")

# ---- 신발
svg("shoes", 640, [
    shape("M165,470 L160,330 Q165,275 215,285 Q265,300 300,285 L345,235 Q380,225 395,250 Q520,360 650,395 Q725,415 728,470 Z"),
    shape("M150,470 L720,470 Q737,470 737,487 L737,505 Q737,522 720,522 L167,522 Q150,522 150,505 Z"),
    thin("M161,400 Q215,395 236,470"), thin("M385,285 L430,265"), thin("M415,315 L462,293"), thin("M448,343 L495,321"), thin("M480,370 L528,348"),
    thin("M300,285 Q340,300 395,250"),
    m(150,560,737,560,"발길이"), m(104,470,104,522,"굽 높이",lx=104,ly=440), m(795,235,795,522,"총 높이",ly=180),
], "신발 실측 사이즈 측정 위치", "단위(cm)")

# ---- 시계
svg("watch", 780, [
    shape("M380,70 L480,70 L492,260 L368,260 Z"), shape("M368,480 L492,480 L480,710 L380,710 Z"),
    '<circle cx="430" cy="612" r="4.5" fill="#9a9a9a"/><circle cx="430" cy="642" r="4.5" fill="#9a9a9a"/><circle cx="430" cy="672" r="4.5" fill="#9a9a9a"/>',
    shape("M553,358 h20 a4,4 0 0 1 4,4 v16 a4,4 0 0 1 -4,4 h-20 Z"),
    '<circle cx="430" cy="370" r="125" fill="#fff" stroke="#111" stroke-width="3"/><circle cx="430" cy="370" r="104" fill="none" stroke="#444" stroke-width="1.6"/>',
    thin("M430,276 L430,292", 2.4), thin("M430,448 L430,464", 2.4), thin("M336,370 L352,370", 2.4), thin("M508,370 L524,370", 2.4),
    m(305,370,555,370,"케이스 지름"), m(373,560,487,560,"밴드 폭",lx=512,ly=560,anchor="start"), m(690,70,690,710,"전체 길이"),
], "시계 실측 사이즈 측정 위치", "단위(mm)")

# ---- 지갑
svg("wallet", 600, [
    '<rect x="230" y="180" width="400" height="260" rx="14" fill="#fff" stroke="#111" stroke-width="3"/>',
    '<rect x="243" y="193" width="374" height="234" rx="8" fill="none" stroke="#888" stroke-width="1.4" stroke-dasharray="5 5"/>',
    thin("M430,180 L430,440"),
    '<rect x="702" y="180" width="38" height="260" rx="9" fill="#fff" stroke="#111" stroke-width="3"/>',
    m(230,478,630,478,"가로"), m(180,180,180,440,"세로"), m(702,478,740,478,"두께",lx=721,ly=512),
], "지갑 실측 사이즈 측정 위치", "단위(cm)")

# ---- 벨트
svg("belt", 440, [
    shape("M150,190 L740,190 L776,212 L740,234 L150,234 Z"),
    '<rect x="92" y="176" width="72" height="72" rx="9" fill="#fff" stroke="#111" stroke-width="3"/>',
    thin("M128,212 L196,212", 3, None, "#111"),
    "".join(f'<circle cx="{x}" cy="212" r="4.5" fill="#9a9a9a"/>' for x in (600, 630, 660, 690, 720)),
    m(164,130,660,130,"버클 ~ 가운데 구멍"), m(92,290,776,290,"전체 길이"), m(815,190,815,234,"폭",lx=815,ly=160),
], "벨트 실측 사이즈 측정 위치", "단위(cm)")

# ---- 모자
svg("hat", 580, [
    shape("M598,362 Q720,360 772,410 Q700,412 606,402 Z"),
    shape("M250,400 Q245,190 430,190 Q605,190 610,400 Z"),
    thin("M430,190 Q505,280 520,400"), thin("M430,190 Q355,280 340,400"),
    '<ellipse cx="430" cy="188" rx="13" ry="6" fill="#fff" stroke="#111" stroke-width="2.4"/>',
    m(250,428,610,428,"머리 둘레",ly=460), m(195,190,195,400,"깊이"), m(622,440,772,440,"챙 길이",ly=472),
], "모자 실측 사이즈 측정 위치", "단위(cm)")
print(sorted(f for f in os.listdir(out) if f.startswith("size-")))
