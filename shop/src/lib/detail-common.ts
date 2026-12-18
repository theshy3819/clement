// 상세페이지 공통 상단·하단 이미지를 상품 분류에 맞춰 고르는 규칙 (의존성 없음. 서버 조회와 테스트가 같이 쓴다).
//
// detail_blocks 에는 전체 공통(category_id = '') 줄과 분류별 줄이 있다.
// 상품의 분류에서 위로 올라가며(자기 분류 → 상위 분류 → …) 사진이 든 줄을 처음 만나면 그것을 쓰고, 없으면 전체 공통을 쓴다.
// 상단·하단은 따로 고른다 (상단만 분류별로 바꾸고 하단은 전체 공통을 그대로 쓸 수 있다).

export type DetailCommonRow = { position: string; categoryId: string; images: string[] };
export type DetailCommon = { top: string[]; bottom: string[] };

/** 분류 id 에서 맨 위 분류까지의 줄기 (자기 자신 먼저). 없는 분류·끊긴 상위는 거기서 멈춘다 */
export function categoryChain(categories: { id: string; parentId: string | null }[], id: string | null | undefined): string[] {
  const parent = new Map(categories.map((c) => [c.id, c.parentId]));
  const chain: string[] = [];
  // 상위가 돌고 도는 잘못된 데이터에서도 끝나게 한 번 지난 분류는 다시 가지 않는다
  for (let cur = id ?? null; cur && parent.has(cur) && !chain.includes(cur); cur = parent.get(cur) ?? null) chain.push(cur);
  return chain;
}

export function resolveDetailCommon(rows: DetailCommonRow[], chain: string[]): DetailCommon {
  const pick = (position: "top" | "bottom") => {
    for (const categoryId of [...chain, ""]) {
      const images = rows.find((r) => r.position === position && r.categoryId === categoryId)?.images;
      if (images?.length) return images;
    }
    return [];
  };
  return { top: pick("top"), bottom: pick("bottom") };
}
