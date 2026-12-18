"use client";

// 받는 분 정보를 칸별로 나눠 보여 주고 줄마다 [복사] 를 둔다.
// 택배 프로그램에 붙여넣기 편하게 하려는 것이라, 우편번호는 보여 주기만 하고 '주소' 복사에는 넣지 않는다.
// [일괄복사] 는 통관번호 / 수령자 / 연락처 / "우편번호 주소 상세주소" 를 줄바꿈해서 한 번에 복사한다.
import { useEffect, useRef, useState } from "react";
import { fmtPhone } from "./ui";

async function copyText(text: string) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* 권한이 막혔으면 아래 예전 방식으로 한 번 더 */
    }
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.readOnly = true;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    /* 복사를 못 하는 브라우저 */
  }
  area.remove();
  return ok;
}

function CopyButton({ text, label, all = false }: { text: string; label: string; all?: boolean }) {
  const [state, setState] = useState<"idle" | "done" | "fail">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function onClick() {
    const ok = await copyText(text);
    clearTimeout(timer.current);
    setState(ok ? "done" : "fail");
    timer.current = setTimeout(() => setState("idle"), 1200);
  }

  const size = all ? "h-6 px-3 text-[12px] leading-[22px] font-semibold" : "h-5 px-[7px] text-[11px] leading-[18px]";
  const tone =
    state === "done"
      ? "border-transparent bg-[#e6f4ea] text-[#1e7a34]"
      : state === "fail"
        ? "border-transparent bg-[#fff0f0] text-[#d93036]"
        : all
          ? "border-ink bg-[#fafafa] text-ink"
          : "border-line bg-[#fafafa] text-[#666] hover:border-ink hover:text-ink";
  return (
    // 목록 안에 있으니 type="button" 이어야 한다 (form 안에 들어가도 제출되지 않게)
    <button type="button" onClick={onClick} className={`shrink-0 cursor-pointer rounded-full border whitespace-nowrap ${size} ${tone}`}>
      {state === "done" ? "복사됨" : state === "fail" ? "실패" : label}
    </button>
  );
}

type Props = {
  name: string;
  phone: string;
  zipcode: string;
  address1: string;
  address2: string;
  customsCode: string;
  deliveryMemo: string;
};

export default function RecipientCopy(p: Props) {
  const name = p.name.trim();
  const phone = fmtPhone(p.phone.trim());
  const zip = p.zipcode.trim();
  const addr1 = p.address1.trim();
  const addr2 = p.address2.trim();
  const customs = p.customsCode.trim();
  const memo = p.deliveryMemo.trim();

  const fullAddr = `${zip} ${addr1} ${addr2}`.replace(/\s+/g, " ").trim();
  const all = [customs, name, phone, fullAddr].filter(Boolean).join("\n");

  // [칸 이름, 복사할 값, 값 앞에 회색으로 보여 주기만 하는 글자]
  const rows: [string, string, string][] = [
    ["수령자", name, ""],
    ["연락처", phone, ""],
    ["주소", addr1, zip ? `(${zip})` : ""],
    ["상세주소", addr2, ""],
    ["통관번호", customs, ""],
  ];

  return (
    <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-[3px] border-t border-dotted border-line pt-2 text-left text-[12px] leading-5">
      {all && (
        <span className="col-span-full">
          <CopyButton text={all} label="일괄복사" all />
        </span>
      )}
      {rows.map(
        ([label, value, hint]) =>
          value && (
            <div key={label} className="contents">
              <span className="whitespace-nowrap text-sub">{label}</span>
              <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                {hint && <span className="text-sub">{hint}</span>}
                <span className="text-[12.5px] text-ink [overflow-wrap:anywhere]">{value}</span>
                <CopyButton text={value} label="복사" />
              </span>
            </div>
          ),
      )}
      {memo && (
        <>
          <span className="whitespace-nowrap text-sub">배송메모</span>
          <span className="min-w-0 text-[12.5px] text-[#555] [overflow-wrap:anywhere]">{memo}</span>
        </>
      )}
    </div>
  );
}
