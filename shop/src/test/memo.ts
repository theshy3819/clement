// 테스트에서 "use cache" 대신 쓰는 한 번 읽기.
// 실제 서버에서는 getSettings·getBenefitRules 가 "use cache" 로 캐시되고, 운영 DB 는 연결이 여러 개라
// 주문 트랜잭션 안에서 불러도 된다. 테스트의 PGlite 는 연결이 하나뿐이라 트랜잭션 안에서 트랜잭션 밖 조회를 하면 서로를 기다리며 멈춘다.
// 그래서 테스트 파일은 이 두 가지를 처음 한 번만(트랜잭션 밖에서) 읽어 두고 그 값을 돌려주게 바꾼다.
import type * as Benefits from "@/lib/server/benefits";
import type * as Settings from "@/lib/server/settings";

/** vi.mock("@/lib/server/settings", async (orig) => memoSettings(await orig())) */
export function memoSettings(real: typeof Settings): typeof Settings {
  let memo: ReturnType<typeof real.getSettings> | null = null;
  const getSettings = () => (memo ??= real.getSettings());
  const getShippingPolicy = async () => (await getSettings()).shipping;
  return {
    ...real,
    getSettings,
    getShippingPolicy,
    // settings.ts 의 policyOf 와 같은 규칙 (주문에 남긴 정책이 있으면 그것, 없으면 지금 설정)
    policyOf: async (order) => {
      const p = order.shippingPolicy as Partial<Settings.ShippingPolicy> | null;
      const now = await getShippingPolicy();
      return p && typeof p.baseFee === "number" ? { ...now, ...p } : now;
    },
  };
}

/** vi.mock("@/lib/server/benefits", async (orig) => memoBenefits(await orig())) */
export function memoBenefits(real: typeof Benefits): typeof Benefits {
  let memo: ReturnType<typeof real.getBenefitRules> | null = null;
  return { ...real, getBenefitRules: () => (memo ??= real.getBenefitRules()) };
}
