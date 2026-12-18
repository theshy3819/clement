/** 분류 고르기(CategoryCascade)용 트리: 대분류 → 중분류 */
export type CategoryNode = { id: string; label: string; children: { id: string; label: string }[] };

/** 분류 관리 트리를 고르기용으로. 숨긴 분류는 이름 뒤에 (숨김) */
export function categoryNodes(tree: { id: string; name: string; visible: boolean; children: { id: string; name: string; visible: boolean }[] }[]): CategoryNode[] {
  const label = (c: { name: string; visible: boolean }) => (c.visible ? c.name : `${c.name} (숨김)`);
  return tree.map((c) => ({ id: c.id, label: label(c), children: c.children.map((s) => ({ id: s.id, label: label(s) })) }));
}
