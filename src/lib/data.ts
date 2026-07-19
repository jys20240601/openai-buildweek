export type OutlineItem = { id: string; title: string; body: string; weight: number };
export const POST_CATEGORIES = ["게임 개발", "소프트웨어 개발", "AI·데이터", "보안·신뢰", "제품·UX", "교육", "공공·운영", "하드웨어·IoT"] as const;
export const POST_DIFFICULTIES = ["보통", "어려움", "매우 어려움"] as const;
export type PostCategory = typeof POST_CATEGORIES[number];
export type PostDifficulty = typeof POST_DIFFICULTIES[number];
export type Post = {
  slug: string;
  title: string;
  summary: string;
  status: "open" | "solving" | "solved";
  stars: number;
  roles: string[];
  category: PostCategory;
  difficulty: PostDifficulty;
  license: string;
  outline: OutlineItem[];
  ownerId?: string;
  ownerLogin?: string;
  ownerName?: string;
  createdAt?: string;
};

export const posts: Post[] = [
  {
    slug: "repair-public-notice-summary",
    title: "표와 각주가 있는 공공 공고를 AI가 잘못 요약해요",
    summary: "지원 대상 숫자와 예외 조건이 표·각주에 흩어져 있어 기존 AI 요약에서 핵심 사실이 빠졌습니다.",
    status: "solving",
    stars: 27,
    roles: ["사실 구조화", "출처 검증", "테스트·개발"],
    category: "AI·데이터",
    difficulty: "어려움",
    license: "CC-BY-4.0",
    outline: [
      { id: "goal", title: "목표", body: "공고문의 표·각주·예외 조건을 보존한 검증 가능한 요약기를 완성합니다.", weight: 15 },
      { id: "current-result", title: "현재 결과", body: "일반 문장 요약은 생성됐지만 모집 인원 120명, 추가 30명 조건과 제외 각주가 분리됐습니다.", weight: 20 },
      { id: "stuck-point", title: "막힌 지점", body: "단일 AI 작업 방식은 표의 숫자와 각주의 적용 범위를 동시에 보존하지 못했습니다. 동일 fixture 테스트 3개 중 1개만 통과합니다.", weight: 30 },
      { id: "needed-help", title: "필요한 도움", body: "사실 목록 구조화, 원문-요약 교차검토, 실패 테스트와 최소 패치를 독립적으로 제출해 주세요.", weight: 20 },
      { id: "done-when", title: "완료 조건", body: "동일 fixture에서 숫자·조건·출처 연결 테스트 3/3을 통과하고 두 명 이상의 기여가 최종 결과에 남습니다.", weight: 15 },
    ],
  },
  {
    slug: "compare-accessible-map-tools",
    title: "Compare accessible tools for a neighborhood resource map",
    summary: "A mutual-aid group needs a map that volunteers can update from phones and screen readers.",
    status: "open",
    stars: 19,
    roles: ["Accessibility", "Civic technology"],
    category: "공공·운영",
    difficulty: "보통",
    license: "CC-BY-4.0",
    outline: [
      { id: "goal", title: "목표", body: "A mutual-aid group needs a map that volunteers can update from phones and screen readers.", weight: 15 },
      { id: "current-result", title: "현재 결과", body: "Three candidate tools meet the basic mapping and collaboration requirements.", weight: 20 },
      { id: "stuck-point", title: "막힌 지점", body: "Available tools trade off accessibility, offline editing, and a sustainable free tier.", weight: 30 },
      { id: "needed-help", title: "필요한 도움", body: "Test the candidates with assistive technology and document the practical trade-offs.", weight: 20 },
      { id: "done-when", title: "완료 조건", body: "The group has an evidence-backed recommendation and a workable update process.", weight: 15 },
    ],
  },
  {
    slug: "recover-missing-citations",
    title: "Help recover citations lost during a report rewrite",
    summary: "A grant report rewrite preserved the prose but detached several claims from their sources.",
    status: "open",
    stars: 12,
    roles: ["Research", "Data validation"],
    category: "AI·데이터",
    difficulty: "어려움",
    license: "CC-BY-4.0",
    outline: [
      { id: "goal", title: "목표", body: "Recover reliable claim-to-source links without rewriting the report again.", weight: 15 },
      { id: "current-result", title: "현재 결과", body: "The prose is complete and the original source folder is available.", weight: 20 },
      { id: "stuck-point", title: "막힌 지점", body: "Several rewritten claims no longer carry their original citations.", weight: 30 },
      { id: "needed-help", title: "필요한 도움", body: "Match claims to sources and flag uncertain links for review.", weight: 20 },
      { id: "done-when", title: "완료 조건", body: "Every factual claim has a verified source or an explicit unresolved marker.", weight: 15 },
    ],
  },
  {
    slug: "design-community-onboarding",
    title: "Design a calmer onboarding flow for volunteer moderators",
    summary: "New moderators receive policies, tools, and live incidents all at once and quickly get overwhelmed.",
    status: "solved",
    stars: 8,
    roles: ["UX research", "Community operations"],
    category: "제품·UX",
    difficulty: "보통",
    license: "CC-BY-4.0",
    outline: [
      { id: "goal", title: "목표", body: "Create a calmer first-week path for volunteer moderators.", weight: 15 },
      { id: "current-result", title: "현재 결과", body: "All materials exist but arrive in one overwhelming bundle.", weight: 20 },
      { id: "stuck-point", title: "막힌 지점", body: "The smallest safe learning sequence is unclear.", weight: 30 },
      { id: "needed-help", title: "필요한 도움", body: "Test a staged sequence against realistic first-week cases.", weight: 20 },
      { id: "done-when", title: "완료 조건", body: "New moderators can resolve a representative case with a clear escalation path.", weight: 15 },
    ],
  },
];

export const resultEvidence: Record<string, { before: string; after: string; testsBefore: string; testsAfter: string; artifacts: { author: string; file: string; contribution: string }[] }> = {
  "repair-public-notice-summary": {
    before: "모집 규모를 120명으로만 요약하고, 조건부 추가 30명과 각주 제외 대상을 누락했습니다.",
    after: "기본 120명과 조건 충족 시 추가 30명을 분리하고, 각 수치에 표 셀·각주 출처를 연결했습니다.",
    testsBefore: "1/3 통과 · 숫자 보존 실패 · 각주 적용 범위 실패",
    testsAfter: "3/3 통과 · 숫자·조건·출처 연결 검증 완료",
    artifacts: [
      { author: "민지 · 데이터 구조화", file: "facts.json", contribution: "표와 각주를 원문 사실 목록으로 변환" },
      { author: "준 · 검증·개발", file: "tests/notice.test.ts + patch", contribution: "누락 재현 테스트와 출처 연결 패치" },
    ],
  },
};

export const findPost = (slug: string) => posts.find((post) => post.slug === slug);
