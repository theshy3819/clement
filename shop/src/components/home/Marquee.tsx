/** 한 묶음이 이보다 짧으면 문구를 되풀이해 채운다. 묶음 네 개가 넓은 화면에서도 끊기지 않을 길이 */
const MIN_ROW_PX = 1300;
/** 흐르는 빠르기 (초당 px) */
const SPEED = 34;
/** 문구 하나가 차지하는 폭 어림값: 양옆 여백·점 + 글자 */
const widthOf = (t: string) => 90 + t.length * 11;

/**
 * 흐르는 글자 띠. 같은 내용을 네 번 이어 붙여 끊김 없이 돈다 (움직임 줄이기 설정이면 멈춤).
 * 문구가 적거나 짧아도 빈 곳이 보이지 않게 한 묶음 안에서 되풀이하고, 길이에 맞춰 빠르기를 일정하게 둔다.
 */
export function Marquee({ items }: { items: string[] }) {
  if (!items.length) return null;
  const once = items.reduce((sum, t) => sum + widthOf(t), 0);
  const repeat = Math.max(1, Math.ceil(MIN_ROW_PX / once));
  const list = Array.from({ length: repeat }, () => items).flat();
  const row = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined} className="flex shrink-0 items-center">
      {list.map((t, i) => (
        // 되풀이한 문구는 화면 읽기에서 한 번만 읽힌다
        <li
          key={i}
          aria-hidden={i >= items.length || undefined}
          className="flex items-center whitespace-nowrap text-[12px] font-semibold uppercase tracking-[0.24em] lg:text-[13px]"
        >
          <span className="px-6 lg:px-10">{t}</span>
          <span aria-hidden className="h-1 w-1 rounded-full bg-brand-bright" />
        </li>
      ))}
    </ul>
  );
  return (
    <div className="overflow-hidden bg-ink py-3.5 text-white lg:py-4">
      <div className="marquee-track flex w-max" style={{ animationDuration: `${Math.round((once * repeat) / SPEED)}s` }}>
        {row(false)}
        {row(true)}
        {row(true)}
        {row(true)}
      </div>
    </div>
  );
}
