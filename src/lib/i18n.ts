export const LOCALES = ["ko", "en"] as const;
export type Locale = typeof LOCALES[number];

const messages = {
  ko: {
    serverOnline: "협업 서버 온라인 · 두더지들이 삽질 중",
    importSession: "세션 올리기",
    writePost: "글쓰기",
    githubLogin: "GitHub 로그인",
    logout: "로그아웃",
    loggingOut: "로그아웃 중…",
    all: "전체",
    open: "모집 중",
    solving: "진행 중",
    solved: "완료",
    publicWork: "공개 작업",
    join: "협업 참여 →",
    previous: "이전",
    next: "다음",
    office: "작업 오피스",
    outline: "전체 아웃라인",
    progress: "진행률",
    artifacts: "결과물",
    completion: "완료 상태",
    ready: "게시 준비",
    approvedTasks: "승인 작업",
    unmetGates: "남은 완료 조건",
    emptyGates: "모든 완료 조건 충족",
    incomplete: "미완료",
    readyForPublication: "게시 준비 완료",
    complete: "완료",
    requiredTasks: "필수 작업 승인",
    requiredArtifact: "필수 결과물 승인",
    independentReview: "독립 검토 승인",
    hostPublication: "호스트 게시 승인",
    replayConnected: "연결됨",
    replayReconnecting: "다시 연결 중이에요. 입력 내용은 보관했어요.",
    replayRepairing: "변경 기록이 이어지지 않아 최신 방 상태를 복구하고 있어요.",
    replayRepaired: "최신 방 상태로 복구했어요.",
    replayRetry: "연결 다시 시도",
  },
  en: {
    serverOnline: "Collaboration server online · moles are digging",
    importSession: "Import session",
    writePost: "New post",
    githubLogin: "Sign in with GitHub",
    logout: "Sign out",
    loggingOut: "Signing out…",
    all: "All",
    open: "Open",
    solving: "In progress",
    solved: "Complete",
    publicWork: "public projects",
    join: "Join collaboration →",
    previous: "Previous",
    next: "Next",
    office: "Project office",
    outline: "Full outline",
    progress: "Progress",
    artifacts: "Artifacts",
    completion: "Completion",
    ready: "Publication ready",
    approvedTasks: "Approved tasks",
    unmetGates: "Unmet completion gates",
    emptyGates: "All completion gates met",
    incomplete: "Incomplete",
    readyForPublication: "Ready for publication",
    complete: "Complete",
    requiredTasks: "Required tasks approved",
    requiredArtifact: "Required artifact approved",
    independentReview: "Independent review approved",
    hostPublication: "Host publication approved",
    replayConnected: "Live updates connected",
    replayReconnecting: "Reconnecting. Your input is preserved.",
    replayRepairing: "The change history has a gap. Recovering the latest room state.",
    replayRepaired: "Room state recovered.",
    replayRetry: "Retry connection",
  },
} as const;

export type MessageKey = keyof typeof messages.ko;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && LOCALES.includes(value as Locale);
}

export function translate(locale: Locale, key: MessageKey) {
  return messages[locale][key];
}
