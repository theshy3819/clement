import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, adminBtn } from "@/components/admin/ui";

export const metadata: Metadata = { title: "메인 배너 zip 양식" };

// 양식을 바꾸면 lib/banner-zip.ts (실제 처리) 와 samples/main-slide-sample (샘플) 도 같이 고친다
const TREE = `banner.zip
├─ index.html      PC용 (필수, 1920×600 비율)
├─ mobile.html     모바일용 (선택, 720×767 비율)
├─ images/         사진 (jpg · png · webp · gif)
├─ style.css       선택 (HTML 안에 써도 됩니다)
└─ script.js       선택 (HTML 안에 써도 됩니다)`;

const RULES: { title: string; items: string[] }[] = [
  {
    title: "파일 구성",
    items: [
      "index.html 은 꼭 있어야 합니다. PC 화면(1920×600 비율)에 나옵니다.",
      "mobile.html 을 넣으면 모바일 화면(720×767 비율)에 그 파일이 나옵니다. 없으면 모바일에도 index.html 이 나옵니다.",
      "화면 폭에 따라 모양이 바뀌는 반응형으로 만들었다면 index.html 하나만 넣어도 됩니다.",
      "폴더째 압축해도 됩니다 (zip 안에 폴더가 하나 있고 그 안에 index.html 이 있는 모양).",
    ],
  },
  {
    title: "사진·CSS·JS 경로",
    items: [
      "사진은 images/photo.jpg 처럼 zip 안의 상대 경로로 씁니다. 올릴 때 쇼핑몰 이미지 저장소로 옮기고 경로를 자동으로 바꿉니다.",
      "사진은 jpg · png · webp · gif 만 쓸 수 있고, 한 장에 20MB 까지입니다 (움직이지 않는 큰 사진은 올릴 때 자동으로 줄입니다). 가로 1600px 보다 큰 사진은 1600px 로 줄여 저장합니다.",
      "사진 파일·폴더 이름에는 띄어쓰기를 넣지 않습니다 (winter-bag.png 처럼).",
      "CSS·JS 를 따로 둔 파일(style.css, script.js)은 올릴 때 HTML 안으로 합칩니다.",
      "스크립트가 실행 중에 경로를 이어 붙여 만드는 사진(\"images/\" + 이름 + \".jpg\")은 자동으로 바꾸지 못합니다. 경로를 통째로 적어 주세요.",
      "HTML 에서 쓰는 사진이 zip 에 없으면 올릴 때 어떤 파일이 빠졌는지 알려 줍니다.",
    ],
  },
  {
    title: "크기 맞추기",
    items: [
      "html, body 를 여백 없이 가로·세로 100% 로 하고 넘치는 부분은 자릅니다 (margin: 0; width: 100%; height: 100%; overflow: hidden).",
      "글자·도형 크기는 px 대신 vw(화면 폭 비례)로 잡습니다. 배너는 화면 크기에 따라 커지고 작아지므로, px 로 잡으면 작은 화면에서 글자가 넘칩니다.",
      "배경 사진은 object-fit: cover 로 자리 전체를 채웁니다.",
      "아래쪽 60px 에는 중요한 내용을 두지 않습니다. 슬라이드 번호가 그 위에 겹쳐 나옵니다.",
      "PC 는 화면이 아주 넓으면 세로가 600px 보다 커지고, 좁으면 420px 아래로는 줄지 않습니다. 가장자리에 중요한 내용을 두지 않습니다.",
    ],
  },
  {
    title: "넣지 않는 것",
    items: [
      "링크·버튼: 배너 전체가 관리자에서 정한 '누르면 갈 주소' 로 연결됩니다. HTML 안의 링크·버튼은 눌리지 않습니다.",
      "글꼴 파일: zip 에 넣지 않고 웹 글꼴 주소(Google Fonts 등)로 불러옵니다.",
      "동영상·소리 파일.",
      "쇼핑몰 정보 읽기: 배너는 쇼핑몰과 분리된 틀 안에서 돌기 때문에 로그인 정보·장바구니 등을 읽을 수 없고, 저장소(localStorage)·쿠키도 쓸 수 없습니다.",
    ],
  },
  {
    title: "용량",
    items: ["zip 파일은 20MB 까지입니다.", "CSS·JS 를 합친 뒤 HTML 한 개가 500KB 를 넘으면 안 됩니다. 사진을 HTML 안에 글자(base64)로 넣지 말고 images 폴더의 파일로 두세요."],
  },
];

export default function BannerGuidePage() {
  return (
    <>
      <PageHeader title="메인 배너 zip 양식" desc="움직이는 메인 배너를 만들 때 지킬 양식입니다. 만드는 분께 이 화면과 샘플 zip 을 그대로 전달하면 됩니다." />
      <div className="space-y-4">
        <section className="rounded-xl border border-line bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[14px] font-bold text-ink">zip 안의 모양</h2>
            <span className="flex gap-2">
              <a href="/samples/main-slide-sample.zip" download className={adminBtn.outline}>
                샘플 zip 받기
              </a>
              <Link href="/admin/banners" className={adminBtn.outline}>
                메인슬라이드관리로
              </Link>
            </span>
          </div>
          <pre className="mt-3 overflow-x-auto rounded-lg bg-[#f6f7f9] p-4 text-[13px] leading-6 text-ink">{TREE}</pre>
          <p className="mt-3 text-[13px] leading-6 text-sub">
            샘플 zip 은 이 양식대로 만든 배너입니다. 압축을 풀어 index.html 을 브라우저로 열면 그대로 보이고, 사진과 글자만 바꿔 다시 압축하면 바로 올릴 수 있습니다.
          </p>
        </section>

        {RULES.map((r, i) => (
          <section key={r.title} className="rounded-xl border border-line bg-white">
            <h2 className="border-b border-line px-5 py-3.5 text-[14px] font-bold text-ink">
              {i + 1}. {r.title}
            </h2>
            <ul className="list-disc space-y-2 py-5 pl-10 pr-5 text-[13px] leading-6 text-ink">
              {r.items.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </section>
        ))}

        <section className="rounded-xl border border-line bg-white">
          <h2 className="border-b border-line px-5 py-3.5 text-[14px] font-bold text-ink">{RULES.length + 1}. 올리는 방법</h2>
          <ol className="list-decimal space-y-2 py-5 pl-10 pr-5 text-[13px] leading-6 text-ink">
            <li>
              <Link href="/admin/banners" className="font-semibold text-brand hover:underline">
                [환경설정 &gt; 메인슬라이드관리]
              </Link>
              에서 슬라이드를 추가하거나 수정합니다.
            </li>
            <li>제목과 &lsquo;누르면 갈 주소&rsquo;를 적습니다. 제목은 화면에 보이지 않고, 관리자 목록과 화면 낭독에 쓰입니다.</li>
            <li>&lsquo;움직이는 배너 (zip 파일)&rsquo;에서 zip 을 고릅니다. 사진이 올라가고 미리보기가 나옵니다.</li>
            <li>미리보기를 확인하고 [저장]을 누릅니다. 메인 화면에는 몇 분 안에 반영됩니다.</li>
            <li>사진 슬라이드로 되돌리려면 [지우기]를 누르고 저장합니다.</li>
          </ol>
        </section>
      </div>
    </>
  );
}
