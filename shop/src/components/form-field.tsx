import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";

const CONTROLS = new Set(["input", "select", "textarea"]);

type Props = {
  label: ReactNode;
  required?: boolean;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
  labelClassName?: string;
  hintClassName?: string;
  errorClassName?: string;
};

/**
 * 입력칸 하나를 감싸는 라벨·도움말·오류 틀 (쇼핑몰·관리자 Field 가 모양만 바꿔 쓴다).
 * 스크린리더가 칸 이름을 읽도록 연결한다.
 * - 자식이 input·select·textarea 하나면: <label for> ↔ id, 도움말·오류는 aria-describedby, 오류면 aria-invalid
 * - 여러 칸(주소 검색 + 기본/상세 주소 등)이면: role="group" 묶음에 라벨을 붙인다
 */
export function FieldShell({ label, required, hint, error, children, className, labelClassName, hintClassName, errorClassName }: Props) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const labelText = (
    <>
      {label}
      {required && (
        <>
          <span aria-hidden className="ml-0.5 text-brand">
            *
          </span>
          <span className="sr-only"> (필수)</span>
        </>
      )}
    </>
  );
  const notes = (
    <>
      {hint && (
        <span id={hintId} className={hintClassName}>
          {hint}
        </span>
      )}
      {error && (
        <span id={errId} className={errorClassName}>
          {error}
        </span>
      )}
    </>
  );

  if (isValidElement(children) && typeof children.type === "string" && CONTROLS.has(children.type)) {
    const el = children as ReactElement<Record<string, unknown>>;
    const controlId = (el.props.id as string | undefined) ?? id;
    const describedBy = [el.props["aria-describedby"], errId, hintId].filter(Boolean).join(" ") || undefined;
    return (
      <div className={className}>
        <label htmlFor={controlId} className={labelClassName}>
          {labelText}
        </label>
        {cloneElement(el, { id: controlId, "aria-describedby": describedBy, "aria-invalid": error ? true : el.props["aria-invalid"] })}
        {notes}
      </div>
    );
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`} aria-describedby={[errId, hintId].filter(Boolean).join(" ") || undefined} className={className}>
      <span id={`${id}-label`} className={labelClassName}>
        {labelText}
      </span>
      {children}
      {notes}
    </div>
  );
}
