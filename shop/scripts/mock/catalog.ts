// 개발용 목업 카탈로그: 데모 상품(src/lib/commerce/mock.ts 의 상품 이름과 같아야 함)마다
// 사진 촬영 목록 · 사진 후기 문구를 정의한다. 상품 설명은 데모 상품에 이미 들어 있다 (scripts/seed.ts).
// - 사진 생성:  npm run mock:images   (Codex CLI 이미지 생성 → .data/mock-images/)
// - DB 채우기:  npm run db:seed:mock  (.data/mock-images → 업로드 폴더 + 상품 사진/후기/문의)
//
// 이미지 프롬프트 규칙: 실제 브랜드 이름·로고·모노그램·시그니처 패턴 금지, 특정 상품을 닮은 디자인 금지.

export type ShotKind = "main" | "alt" | "scene" | "detail" | "flat";

export interface MockProduct {
  /** 파일 이름 앞부분 (d01 …) */
  key: string;
  /** 데모 상품 이름 */
  name: string;
  /** 영어 상품 묘사 (모든 컷에 공통으로 들어간다) */
  subject: string;
  /** 쓰는 모습을 담은 연출 컷 장면 */
  scene: string;
  /** 디테일 컷 */
  detail: string;
  /** 세 번째 상세 컷(구성·크기). 없으면 상세 이미지 2장 */
  flat?: string;
  /** 사진 후기: 고객이 폰으로 찍은 장면 + 후기 문구 */
  photoReview?: { scene: string; author: string; rating: number; content: string; reply?: string };
}

export const NO_BRAND =
  "Original unbranded design. Absolutely no brand names, no logos, no monograms, no signature patterns, no text, no letters, no watermark. Do not imitate any existing product.";

export function shotPrompt(p: MockProduct, kind: ShotKind): string {
  switch (kind) {
    case "main":
      return `Square 1:1 e-commerce catalog packshot of ${p.subject}. Centered, front three-quarter view, on a pure white seamless background with a soft natural contact shadow, bright even studio lighting, sharp focus, realistic product photography. ${NO_BRAND}`;
    case "alt":
      return `Square 1:1 studio product photo of the exact same item: ${p.subject}. Shown from a different angle (side or back, or opened to show the inside), on a warm light-beige seamless paper backdrop, soft window-like light, minimal and clean. ${NO_BRAND}`;
    case "scene":
      return `Vertical 2:3 lifestyle photo for a Korean online general store: ${p.scene}. The product is ${p.subject}. No faces in frame, natural daylight, muted calm colors, simple and tidy. ${NO_BRAND}`;
    case "detail":
      return `Vertical 2:3 close-up detail photo of ${p.subject}: ${p.detail}. Shallow depth of field, soft studio light, neutral background, shows material texture clearly. ${NO_BRAND}`;
    case "flat":
      return `Vertical 2:3 styled photo of ${p.subject}: ${p.flat}. Clean light neutral surface, soft daylight, minimal styling. ${NO_BRAND}`;
  }
}

export function reviewPrompt(p: MockProduct): string {
  return `Casual smartphone photo taken by a customer who just bought ${p.subject}: ${p.photoReview!.scene}. Looks like an ordinary phone snapshot for a shopping review: slightly imperfect framing, indoor ambient light, everyday home background, a little phone-camera grain, no professional styling. Square 1:1. No faces. ${NO_BRAND}`;
}

/** 상품마다 만드는 컷 (상세 이미지 = scene, detail, flat) */
export function shotsOf(p: MockProduct): ShotKind[] {
  return p.flat ? ["main", "alt", "scene", "detail", "flat"] : ["main", "alt", "scene", "detail"];
}

export const mockProducts: MockProduct[] = [
  {
    key: "d01",
    name: "스테인리스 텀블러 500ml",
    subject: "a plain matte sage-green stainless steel insulated tumbler with a screw lid",
    scene: "the tumbler on an office desk next to a laptop and a notebook",
    detail: "the screw lid and the brushed steel rim",
    photoReview: {
      scene: "the green tumbler in a car cup holder",
      author: "김지은",
      rating: 5,
      content: "얼음이 저녁까지 남아 있어요. 가방에 눕혀 넣어도 새지 않아서 매일 들고 다닙니다.",
      reply: "소중한 후기 감사합니다. 오래 잘 쓰시길 바랄게요!",
    },
  },
  {
    key: "d02",
    name: "내열 유리 밀폐용기 3종 세트",
    subject: "a set of three rectangular clear glass food containers in different sizes with teal snap lids",
    scene: "the three containers filled with side dishes on a kitchen counter",
    detail: "the silicone seal and the snap lock of the lid",
    flat: "the three containers nested and stacked from above",
    photoReview: {
      scene: "the glass containers stacked on a refrigerator shelf",
      author: "박서준",
      rating: 5,
      content: "냄새가 배지 않고 전자레인지에 바로 돌릴 수 있어서 편해요. 크기별로 쓰기 좋습니다.",
    },
  },
  {
    key: "d03",
    name: "무광 도자기 머그",
    subject: "a plain matte cream ceramic mug with a round handle",
    scene: "the mug with coffee on a wooden table by a window",
    detail: "the matte glaze and the unglazed foot of the mug",
  },
  {
    key: "d04",
    name: "접이식 리빙 박스",
    subject: "a light grey foldable plastic storage box with a lid and a front handle",
    scene: "two of the boxes stacked in a closet with folded blankets inside",
    detail: "the folding hinge and the lid latch",
    flat: "one box folded flat next to an assembled one",
    photoReview: {
      scene: "the storage box on a living room floor filled with toys",
      author: "이도현",
      rating: 4,
      content: "튼튼하고 접어 두기 좋아요. 뚜껑이 처음엔 조금 뻑뻑했어요.",
    },
  },
  {
    key: "d05",
    name: "순면 호텔 타월 4장 세트",
    subject: "a stack of four thick folded cotton bath towels in white and soft grey",
    scene: "the towels rolled in a basket on a bathroom shelf",
    detail: "the dense terry loops and the woven border",
    photoReview: {
      scene: "the towels hanging on a bathroom rail",
      author: "정하늘",
      rating: 5,
      content: "도톰하고 물기를 잘 닦아 줘요. 여러 번 빨아도 뻣뻣해지지 않았어요.",
    },
  },
  {
    key: "d06",
    name: "드립백 커피 10개입",
    subject: "a plain kraft paper box of single-serve drip coffee bags with a few sachets beside it",
    scene: "a drip bag set on a mug with hot water being poured from a kettle",
    detail: "the paper filter of the drip bag hooked on a cup rim",
    photoReview: {
      scene: "the box of drip bags on an office desk next to a mug",
      author: "최유나",
      rating: 5,
      content: "회사에서 마시기 딱 좋아요. 고소한 맛이 제 입에 잘 맞습니다.",
    },
  },
  {
    key: "d07",
    name: "원두 커피 200g",
    subject: "a matte black stand-up coffee bean pouch with a one-way valve and a plain blank label",
    scene: "the pouch next to a hand grinder and a glass server on a kitchen counter",
    detail: "roasted coffee beans spilling from the open pouch",
  },
  {
    key: "d08",
    name: "허브티 20티백",
    subject: "a plain green paper box of herbal tea bags with one tea bag and its string beside it",
    scene: "a tea bag steeping in a glass cup on a bedside table in the evening",
    detail: "the dried chamomile inside a translucent tea bag",
    photoReview: {
      scene: "the tea box on a kitchen shelf next to a kettle",
      author: "오지민",
      rating: 5,
      content: "자기 전에 마시기 좋아요. 향이 은은하고 쓴맛이 없어요.",
    },
  },
  {
    key: "d09",
    name: "통곡물 그래놀라 400g",
    subject: "a clear glass jar of oat granola with nuts and dried berries and a plain cork-colored lid",
    scene: "a bowl of yogurt topped with the granola on a breakfast table",
    detail: "the clusters of toasted oats, nuts and dried berries",
  },
  {
    key: "d10",
    name: "하루 견과 30봉",
    subject: "a plain orange stand-up pouch of mixed nuts with small single-serve sachets beside it",
    scene: "a single-serve sachet of mixed nuts opened next to a laptop",
    detail: "almonds, walnuts and cashews poured on a small plate",
    photoReview: {
      scene: "the small nut sachets in a desk drawer organizer",
      author: "한소희",
      rating: 5,
      content: "하루에 하나씩 챙겨 먹기 편해요. 눅눅하지 않고 고소합니다.",
      reply: "꾸준히 챙겨 드신다니 기쁩니다. 감사합니다!",
    },
  },
  {
    key: "d11",
    name: "저온 압착 참기름 300ml",
    subject: "a clear glass bottle of amber sesame oil with a black cap and a plain blank label",
    scene: "the bottle next to a bowl of bibimbap on a dining table",
    detail: "the amber oil seen through the glass bottle neck",
  },
  {
    key: "d12",
    name: "미니 과일잼 40g",
    subject: "a small glass jar of red strawberry jam with a plain lid and a blank label",
    scene: "three small jam jars next to toast on a breakfast plate",
    detail: "a spoonful of jam showing the fruit pieces",
    photoReview: {
      scene: "the small jam jars lined up on a kitchen counter",
      author: "임수빈",
      rating: 4,
      content: "작아서 금방 먹을 수 있어 좋아요. 유자 맛이 제일 맛있었어요.",
    },
  },
  {
    key: "d13",
    name: "수분 진정 토너 300ml",
    subject: "a translucent pale-blue toner bottle with a plain cap and a blank white label",
    scene: "the bottle on a bathroom shelf next to cotton pads",
    detail: "the clear liquid and the bottle opening",
    photoReview: {
      scene: "the toner bottle on a bedroom vanity",
      author: "강예린",
      rating: 5,
      content: "자극 없이 순해요. 용량이 넉넉해서 화장솜에 듬뿍 써도 부담이 없습니다.",
    },
  },
  {
    key: "d14",
    name: "데일리 선크림 50ml",
    subject: "a plain pale-yellow sunscreen tube with a white cap, no text",
    scene: "the tube in an open pouch with sunglasses and keys",
    detail: "a small swatch of the white cream on the back of a hand",
  },
  {
    key: "d15",
    name: "보습 핸드크림 50ml",
    subject: "a plain soft-pink hand cream tube with a brown cap, no text",
    scene: "the hand cream on an office desk next to a keyboard",
    detail: "a dab of cream being rubbed into hands",
    photoReview: {
      scene: "the hand cream tube held in a hand over a desk",
      author: "이민준",
      rating: 5,
      content: "바르고 바로 휴대폰을 만져도 미끄럽지 않아요. 향이 세지 않아 좋습니다.",
    },
  },
  {
    key: "d16",
    name: "약산성 바디워시",
    subject: "a plain pale-green pump bottle of body wash with a black pump and a blank label",
    scene: "the pump bottle on a shower shelf next to a folded towel",
    detail: "the pump head and the gel texture on a palm",
  },
  {
    key: "d17",
    name: "대나무 칫솔 4개입",
    subject: "four bamboo toothbrushes with white bristles laid side by side",
    scene: "two of the toothbrushes in a ceramic cup by a bathroom sink",
    detail: "the soft bristles and the bamboo grain of the handle",
  },
  {
    key: "d18",
    name: "무지 노트 3권 세트",
    subject: "three plain thread-bound A5 notebooks with kraft, cream and blue-grey covers",
    scene: "an open notebook with handwriting-free blank pages and a pen on a desk",
    detail: "the thread binding along the spine",
    flat: "the three notebooks fanned out from above",
    photoReview: {
      scene: "the notebooks stacked on a study desk",
      author: "조현우",
      rating: 4,
      content: "종이가 도톰해서 잘 비치지 않아요. 표지가 조금 얇은 점은 아쉬워요.",
      reply: "표지 두께에 대한 의견 감사합니다. 다음 제작 때 참고하겠습니다.",
    },
  },
  {
    key: "d19",
    name: "젤펜 5색 세트",
    subject: "five plain gel pens with black, blue, red, green and purple caps, no text",
    scene: "the pens in a pen cup on a desk",
    detail: "the fine metal tips of the pens",
  },
  {
    key: "d20",
    name: "수채 물감 12색",
    subject: "a metal tin of twelve solid watercolor pans with a small brush",
    scene: "the open paint tin next to a sketchbook with abstract color swatches",
    detail: "the wet brush touching a color pan",
    photoReview: {
      scene: "the watercolor tin open on a desk next to a water cup",
      author: "신예준",
      rating: 5,
      content: "색이 맑게 올라와요. 뚜껑을 팔레트로 쓸 수 있어 들고 다니기 좋습니다.",
    },
  },
  {
    key: "d21",
    name: "소이 캔들 만들기 키트",
    subject: "a candle making kit: two small glass jars, soy wax flakes in a bag, wicks and a small unlabeled amber oil bottle",
    scene: "two finished candles lit on a side table in the evening",
    detail: "the wick centered in the cooling wax",
    flat: "all the kit parts laid out neatly from above",
  },
  {
    key: "d22",
    name: "캔버스 에코백",
    subject: "a natural ecru heavy canvas tote bag with tan handles, completely plain",
    scene: "the tote carrying vegetables and bread at a weekend market, no people's faces",
    detail: "the woven canvas texture and the handle stitching",
    photoReview: {
      scene: "the canvas tote hanging on a door hook",
      author: "유나연",
      rating: 5,
      content: "천이 두꺼워서 장 볼 때 써도 튼튼해요. 안주머니가 있어 편합니다.",
    },
  },
  {
    key: "d23",
    name: "면 양말 5켤레 세트",
    subject: "five pairs of plain cotton crew socks in cream, grey, navy, mustard and black, folded",
    scene: "the folded socks arranged in a drawer organizer",
    detail: "the ribbed cuff and the knit texture",
  },
  {
    key: "d24",
    name: "3단 접이식 우산",
    subject: "a compact folding umbrella in plain navy with a black handle",
    scene: "the open navy umbrella leaning by an entrance door on a rainy day",
    detail: "the push button on the handle and the folded canopy",
    flat: "the folded umbrella next to its sleeve to show the size",
    photoReview: {
      scene: "the folded umbrella in the side pocket of a backpack",
      author: "서지우",
      rating: 4,
      content: "가볍고 가방에 쏙 들어가요. 바람이 센 날에는 조금 흔들립니다.",
    },
  },
];

/** 사진 없는 일반 후기 (상위 분류별). rating 분포를 실제 쇼핑몰처럼 섞는다 */
export const textReviews: Record<string, [author: string, rating: number, content: string][]> = {
  living: [
    ["한도윤", 5, "배송이 빨랐고 포장이 꼼꼼했어요. 매일 잘 쓰고 있습니다."],
    ["문하린", 4, "쓰기 편해요. 생각보다 조금 작아서 별 하나 뺐어요."],
    ["배준서", 3, "색이 화면보다 살짝 어두워요. 품질은 괜찮습니다."],
    ["송민재", 5, "두 번째 구매예요. 먼저 산 것도 1년째 멀쩡해서 하나 더 샀어요."],
  ],
  food: [
    ["홍다은", 5, "맛있어서 금방 다 먹었어요. 다시 주문하러 왔습니다."],
    ["안지호", 4, "맛은 좋은데 양이 조금 적게 느껴져요."],
    ["노은서", 5, "선물했는데 받으신 분이 좋아하셨어요. 포장이 깔끔합니다."],
    ["장태윤", 5, "소비기한이 넉넉하게 남은 상품으로 왔어요."],
  ],
  beauty: [
    ["권나은", 5, "순해서 온 가족이 같이 쓰고 있어요."],
    ["황시우", 4, "발림이 좋아요. 향은 조금 약한 편이에요."],
    ["전유진", 2, "제 피부에는 맞지 않아 반품했어요. 반품 처리는 빨랐습니다."],
    ["고은우", 5, "다 쓰고 다시 샀어요. 용량 대비 가격이 좋아요."],
  ],
  hobby: [
    ["남궁별", 5, "사진이랑 똑같아요. 선물용으로도 좋을 것 같아요."],
    ["류하은", 4, "쓰기 좋아요. 다음엔 다른 구성도 사 보려고요."],
    ["백승현", 5, "아이와 같이 쓰려고 샀는데 설명이 쉬워서 좋았어요."],
  ],
  goods: [
    ["양서윤", 5, "가볍고 튼튼해요. 매일 들고 다닙니다."],
    ["진도현", 4, "무난하게 쓰기 좋아요. 색이 조금 더 다양하면 좋겠어요."],
    ["서하준", 5, "세탁해도 모양이 그대로라 만족해요."],
  ],
};

/** 상품 문의 샘플 (일부 답변 완료, 일부 비밀글) */
export const questions: [productKey: string, author: string, title: string, content: string, secret: boolean, answer: string | null][] = [
  ["d01", "김민지", "세척 문의", "식기세척기에 넣어도 되나요?", false, "안녕하세요. 본체는 손으로 씻어 주시고, 뚜껑은 식기세척기에 넣으셔도 됩니다."],
  ["d01", "이서윤", "재입고 문의", "베이지 색상도 나오나요?", false, null],
  ["d04", "박지훈", "크기 문의", "대형은 겨울 이불이 들어갈까요?", false, "대형(50L)에는 얇은 이불 두 채 정도 들어갑니다."],
  ["d06", "최가은", "소비기한 문의", "소비기한이 얼마나 남은 상품이 오나요?", true, "제조 후 한 달 안의 상품을 보내 드리며, 소비기한은 제조일부터 12개월입니다."],
  ["d10", "정우진", "배송 문의", "이번 주 안에 받을 수 있을까요?", true, "오후 2시 이전 결제 시 당일 출고되어 보통 1~2일 안에 받으실 수 있습니다."],
  ["d13", "한예은", "사용 문의", "민감한 피부에도 써도 될까요?", false, "순한 성분으로 만들었지만, 처음에는 팔 안쪽에 먼저 발라 확인해 보시길 권해 드려요."],
  ["d18", "윤도하", "내지 문의", "권마다 내지를 다르게 고를 수 있나요?", false, null],
  ["d23", "서하준", "사이즈 문의", "평소 260 신는데 어떤 사이즈가 맞을까요?", false, "L (255~280)을 고르시면 됩니다."],
];
