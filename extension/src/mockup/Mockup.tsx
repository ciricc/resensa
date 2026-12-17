import { useEffect, useState } from "react";
import { ChatHeader } from "../content/components/ChatHeader";
import { ChatView } from "../content/components/ChatView";
import { ChatInput } from "../content/components/ChatInput";
import type { ChatMessage, ConversationInfo, Preset } from "@shared/api/types";
import { useI18n } from "@shared/i18n";
import iconUrl from "../assets/icon.svg";

type Content = {
  videoTitle: string;
  summary: string;
  conversationTitle: string;
  conversations: ConversationInfo[];
  channel: string;
  subscribers: string;
  subscribe: string;
  share: string;
  save: string;
  download: string;
  search: string;
  all: string;
  related: string;
  forYou: string;
  slideHeadline: string;
  slideSub: string;
  slidePoints: string[];
  descMeta: string;
  descText: string;
  recsTitle: string;
  recs: { title: string; meta: string; gradient: string }[];
};

const CONTENT: Record<"en" | "ru", Content> = {
  en: {
    videoTitle: "Why We Procrastinate — and How to Stop",
    conversationTitle: "Video Summary",
    channel: "Mindful Lab",
    subscribers: "124K subscribers",
    subscribe: "Subscribe",
    share: "Share",
    save: "Save",
    download: "Download",
    search: "Search",
    all: "All",
    related: "Related",
    forYou: "For you",
    slideHeadline: "Procrastination is not laziness",
    slideSub: "it's a way to escape unpleasant emotions",
    slidePoints: ["Instant reward", "Fear of failure", "Task feels too big"],
    descMeta: "124K views · 2 weeks ago",
    descText:
      "Why we put off important things — and three simple ways to make starting easier today.",
    recsTitle: "Up next",
    recs: [
      {
        title: "How to stop putting things off",
        meta: "12 min · 84K views",
        gradient: "linear-gradient(135deg, #3b2f63, #1e2a4a)",
      },
      {
        title: "Focus without willpower",
        meta: "18 min · 51K views",
        gradient: "linear-gradient(135deg, #2f4f4a, #182b33)",
      },
    ],
    summary: `## Why we procrastinate

Procrastination is not laziness — it is a way to avoid the unpleasant emotions a task triggers.

- **Instant reward wins** over a distant goal: your phone gives dopamine right now {{ts:00:42}}.
- **Fear of failure** triggers avoidance: the more a result matters, the harder it is to start {{ts:02:15}}.
- **A task that feels too big** is scary — it's unclear where to begin {{ts:03:30}}.

| Cause | What happens | What to do |
| --- | --- | --- |
| Instant reward | Phone wins | Remove temptation |
| Fear of failure | You postpone | Lower the stakes |
| Big task | No starting point | Split into steps |

### Main takeaway

Start with just two minutes — action relieves anxiety better than waiting for the right mood.`,
    conversations: [
      {
        id: "conv-1",
        title: "Video Summary",
        createdAt: new Date().toISOString(),
        preview: "Why we procrastinate and what helps",
      },
      {
        id: "conv-2",
        title: "How to stop postponing",
        createdAt: new Date().toISOString(),
        preview: "Three causes of procrastination",
      },
    ],
  },
  ru: {
    videoTitle: "Почему мы прокрастинируем — и как это остановить",
    conversationTitle: "Самэри видео",
    channel: "Психология просто",
    subscribers: "124 тыс. подписчиков",
    subscribe: "Подписаться",
    share: "Поделиться",
    save: "Сохранить",
    download: "Скачать",
    search: "Поиск",
    all: "Все",
    related: "Похожие",
    forYou: "Для вас",
    slideHeadline: "Прокрастинация — это не лень",
    slideSub: "это способ убежать от неприятных эмоций",
    slidePoints: ["Мгновенная награда", "Страх неудачи", "Слишком большая задача"],
    descMeta: "248 тыс. просмотров · 2 недели назад",
    descText:
      "Разбираем, почему мы откладываем важные дела, и три простых способа начать уже сегодня.",
    recsTitle: "Смотреть дальше",
    recs: [
      {
        title: "Как перестать откладывать дела",
        meta: "12 мин · 84 тыс. просмотров",
        gradient: "linear-gradient(135deg, #3b2f63, #1e2a4a)",
      },
      {
        title: "Фокус без силы воли",
        meta: "18 мин · 51 тыс. просмотров",
        gradient: "linear-gradient(135deg, #2f4f4a, #182b33)",
      },
    ],
    summary: `## Почему мы прокрастинируем

Прокрастинация — не лень, а способ избежать неприятных эмоций, которые вызывает задача.

- **Мгновенная награда** побеждает далёкую цель: телефон даёт дофамин прямо сейчас {{ts:00:42}}.
- **Страх неудачи** включает избегание: чем важнее результат, тем сильнее хочется отложить {{ts:02:15}}.
- **Слишком большая задача** пугает объёмом — непонятно, с чего начать {{ts:03:30}}.

| Причина | Что происходит | Что делать |
| --- | --- | --- |
| Мгновенная награда | Телефон выигрывает | Убрать соблазн |
| Страх неудачи | Откладывание | Снизить ставки |
| Большая задача | Нет старта | Разбить на шаги |

### Главное

Начните с двух минут — действие снимает тревогу лучше, чем ожидание настроения.`,
    conversations: [
      {
        id: "conv-1",
        title: "Самэри видео",
        createdAt: new Date().toISOString(),
        preview: "Почему мы прокрастинируем и что помогает",
      },
      {
        id: "conv-2",
        title: "Как перестать откладывать",
        createdAt: new Date().toISOString(),
        preview: "Три причины прокрастинации",
      },
    ],
  },
};

const PRESETS: Preset[] = [
  { id: "default", name: "Summary", prompt: "" },
  { id: "brief", name: "Short brief", prompt: "" },
];

const PANEL_CSS = `
.resensa-panel {
  width: 100% !important;
  height: auto !important;
  min-height: 0;
  max-height: none;
  overflow: visible !important;
  background: transparent !important;
  border: none !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  padding: 0 !important;
  font-family: "Roboto", "Arial", sans-serif;
  color: #f1f1f1;
  font-size: 14px;
  margin: 0;
  box-sizing: border-box;
  position: static !important;
  display: block !important;
  color-scheme: dark;
}
.resensa-chat-messages {
  max-height: none !important;
  overflow: visible !important;
}
.resensa-chat-area {
  max-height: none !important;
}
.resensa-chat-card {
  background: #121212;
  border: 1px solid #303030;
  border-radius: 8px;
  overflow: hidden;
}
.resensa-chat-area {
  overflow: hidden;
  max-height: 0;
  transition: max-height 0.35s ease;
}
.resensa-chat-area.open {
  max-height: 700px;
}
.resensa-chat-card .resensa-input-box {
  border: none;
  border-radius: 0;
  transition: none;
}
.resensa-chat-card .resensa-input-box:focus-within {
  border: none;
}
.resensa-chat-card .resensa-input-attached .resensa-input-box,
.resensa-chat-card .resensa-input-attached .resensa-input-box:focus-within {
  border-top: 1px solid #303030;
}
@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
.yt-icon-btn:hover { background: rgba(255,255,255,0.1); }
.yt-action-btn:hover { background: #3f3f3f; }
.yt-subscribe-btn:hover { background: #e8e8e8; }
`;

function injectMockupStyles() {
  const id = "resensa-mockup-styles";
  if (document.getElementById(id)) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = PANEL_CSS;
  document.head.appendChild(style);
}

export function Mockup() {
  injectMockupStyles();
  const { t } = useI18n();
  const lang = (new URLSearchParams(window.location.search).get("lang") === "en" ? "en" : "ru") as "en" | "ru";
  const c = CONTENT[lang];
  const [input, setInput] = useState("");
  const messages: ChatMessage[] = [{ role: "assistant", content: c.summary }];

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  return (
    <div style={styles.page}>
      {/* YouTube-like top bar */}
      <header style={styles.topbar}>
        <div style={styles.topLeft}>
          <YtIconButton icon="menu" />
          <div style={styles.ytBrand}>
            <div style={styles.ytLogo}>
              <span style={styles.ytLogoPlay} />
            </div>
            <span style={styles.ytBrandText}>YouTube</span>
          </div>
        </div>
        <div style={styles.searchWrap}>
          <div style={styles.searchBox}>
            <span style={styles.searchPlaceholder}>{c.search}</span>
          </div>
          <div style={styles.searchBtn}>
            <YtIconButton icon="search" />
          </div>
          <div style={styles.micBtn}>
            <YtIconButton icon="mic" />
          </div>
        </div>
        <div style={styles.topRight}>
          <YtIconButton icon="create" />
          <YtIconButton icon="bell" />
          <div style={styles.avatar} />
        </div>
      </header>

      <div style={styles.content}>
        {/* Main column */}
        <main style={styles.main}>
          <div style={styles.player}>
            <div style={styles.playerGradient} />
            <div style={styles.slideCard}>
              <div style={styles.slideTitle}>{c.slideHeadline}</div>
              <div style={styles.slideSub}>{c.slideSub}</div>
              <div style={styles.slidePoints}>
                {c.slidePoints.map((point, i) => (
                  <div key={point} style={styles.slidePoint}>
                    <span style={styles.slideNum}>0{i + 1}</span>
                    <span>{point}</span>
                  </div>
                ))}
              </div>
            </div>
            <div style={styles.playerTime}>
              <span>4:52</span>
              <span style={{ color: "rgba(255,255,255,0.35)" }}> / </span>
              <span style={{ color: "rgba(255,255,255,0.55)" }}>18:27</span>
            </div>
            <div style={styles.progress}>
              <div style={styles.progressFill} />
            </div>
          </div>

          <h1 style={styles.videoTitle}>{c.videoTitle}</h1>

          <div style={styles.channelRow}>
            <div style={styles.channelLeft}>
              <div style={styles.channelAvatar} />
              <div>
                <div style={styles.channelName}>{c.channel}</div>
                <div style={styles.channelMeta}>{c.subscribers}</div>
              </div>
              <button type="button" className="yt-subscribe-btn" style={styles.subscribeBtn}>
                {c.subscribe}
              </button>
            </div>
            <div style={styles.actions}>
              <div className="yt-action-btn" style={styles.actionPill}>
                👍 3.2K
              </div>
              <div className="yt-action-btn" style={styles.actionPill}>
                {c.share}
              </div>
              <div className="yt-action-btn" style={styles.actionPill}>
                {c.save}
              </div>
              <div className="yt-action-btn" style={styles.actionPill}>
                {c.download}
              </div>
            </div>
          </div>

          <div style={styles.chips}>
            <span style={{ ...styles.chip, ...styles.chipActive }}>{c.all}</span>
            <span style={styles.chip}>{c.related}</span>
            <span style={styles.chip}>{c.forYou}</span>
          </div>

          <div style={styles.description}>
            <div style={styles.descMeta}>{c.descMeta}</div>
            <div style={styles.descText}>{c.descText}</div>
          </div>
        </main>

        {/* Right column: the real Resensa widget */}
        <aside style={styles.sidebar}>
          <div className="resensa-panel">
            <div style={{ display: "flex", flexDirection: "column" }}>
              <ChatHeader
                onNewChat={() => {}}
                chatMessages={messages}
                conversations={c.conversations}
                conversationsLoading={false}
                activeConversationId="conv-1"
                onSelectConversation={() => {}}
                onDeleteConversation={() => {}}
                showNewChatButton
                currentVideoId="mock"
              />
              <div className="resensa-chat-card">
                <div className="resensa-chat-area open">
                  <ChatView
                    messages={messages}
                    streamingTokens=""
                    isStreaming={false}
                    error={null}
                    onTimestampClick={() => {}}
                  />
                </div>
                <div className="resensa-input-attached">
                  <ChatInput
                    value={input}
                    onChange={setInput}
                    onSubmit={() => {}}
                    onCancel={() => {}}
                    presets={PRESETS}
                    defaultPresetId="default"
                    isStreaming={false}
                    placeholder={t("input.placeholderFollowUp")}
                  />
                </div>
              </div>
            </div>
          </div>

        </aside>
      </div>
    </div>
  );
}

function YtIconButton({ icon }: { icon: "menu" | "search" | "mic" | "create" | "bell" }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "#f1f1f1",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  const paths: Record<string, JSX.Element> = {
    menu: (
      <>
        <path d="M4 7h16M4 12h16M4 17h16" />
      </>
    ),
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" />
      </>
    ),
    mic: (
      <>
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" />
      </>
    ),
    create: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="3" />
        <path d="M12 9v6M9 12h6" />
      </>
    ),
    bell: (
      <>
        <path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4l2-2z" />
        <path d="M10 21h4" />
      </>
    ),
  };
  return (
    <button type="button" className="yt-icon-btn" style={styles.iconBtn}>
      <svg {...common}>{paths[icon]}</svg>
    </button>
  );
}

const styles: Record<string, React.CSSProperties> = {
  page: {
    width: "100vw",
    minHeight: "100vh",
    colorScheme: "dark",
    background: "#0f0f0f",
    color: "#f1f1f1",
    fontFamily: '"Roboto", "Arial", sans-serif',
    overflow: "hidden",
  },
  topbar: {
    height: 56,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "0 16px",
    gap: 16,
  },
  topLeft: { display: "flex", alignItems: "center", gap: 14 },
  ytBrand: { display: "flex", alignItems: "center", gap: 6 },
  ytLogo: {
    width: 28,
    height: 20,
    borderRadius: 6,
    background: "#ff0000",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  ytLogoPlay: {
    width: 0,
    height: 0,
    borderTop: "4px solid transparent",
    borderBottom: "4px solid transparent",
    borderLeft: "7px solid #fff",
    marginLeft: 2,
  },
  ytBrandText: { fontSize: 18, fontWeight: 700, letterSpacing: "-0.04em" },
  searchWrap: { display: "flex", alignItems: "center", gap: 12, flex: "0 1 560px" },
  searchBox: {
    flex: 1,
    height: 40,
    border: "1px solid #303030",
    borderRadius: "20px 0 0 20px",
    background: "#121212",
    display: "flex",
    alignItems: "center",
    padding: "0 16px",
  },
  searchPlaceholder: { color: "#8a8a8a", fontSize: 15 },
  searchBtn: {
    width: 64,
    height: 40,
    border: "1px solid #303030",
    borderLeft: "none",
    borderRadius: "0 20px 20px 0",
    background: "#222",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    marginLeft: -12,
  },
  micBtn: {
    width: 40,
    height: 40,
    borderRadius: "50%",
    background: "#181818",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  topRight: { display: "flex", alignItems: "center", gap: 8 },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: "50%",
    background: "linear-gradient(135deg, #c08457, #6b4226)",
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: "50%",
    border: "none",
    background: "transparent",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    cursor: "pointer",
  },
  content: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) 400px",
    gap: 24,
    padding: "0 24px 24px 24px",
    alignItems: "start",
  },
  main: { minWidth: 0 },
  player: {
    position: "relative",
    aspectRatio: "16 / 9",
    borderRadius: 12,
    overflow: "hidden",
    background: "linear-gradient(135deg, #1d2238 0%, #2c3a5e 52%, #191d2b 100%)",
  },
  playerGradient: {
    position: "absolute",
    inset: 0,
    background:
      "radial-gradient(900px 520px at 18% 20%, rgba(125,155,255,0.28), transparent 62%)," +
      "radial-gradient(700px 480px at 86% 78%, rgba(90,200,190,0.20), transparent 65%)",
  },
  slideCard: {
    position: "absolute",
    left: "8%",
    top: "23%",
    width: "52%",
    padding: "28px 32px",
    borderRadius: 16,
    border: "1px solid rgba(255,255,255,0.14)",
    background: "rgba(18,22,36,0.62)",
    backdropFilter: "blur(4px)",
    color: "#fff",
  },
  slideTitle: { fontSize: 24, fontWeight: 700, lineHeight: 1.15, marginBottom: 8 },
  slideSub: { fontSize: 13, color: "rgba(255,255,255,0.62)", marginBottom: 20 },
  slidePoints: { display: "flex", flexDirection: "column", gap: 10 },
  slidePoint: { fontSize: 14, color: "rgba(255,255,255,0.88)", display: "flex", alignItems: "baseline" },
  slideNum: {
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
    color: "#93c5fd",
    fontSize: 12,
    marginRight: 10,
  },
  playerTime: {
    position: "absolute",
    left: 16,
    bottom: 14,
    fontSize: 12,
    color: "#fff",
    background: "rgba(0,0,0,0.5)",
    padding: "2px 6px",
    borderRadius: 4,
  },
  progress: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: 3,
    background: "rgba(255,255,255,0.2)",
  },
  progressFill: { width: "26.4%", height: "100%", background: "#ff0000" },
  videoTitle: {
    margin: "16px 0 12px",
    fontSize: 20,
    fontWeight: 600,
    letterSpacing: "-0.01em",
    color: "#f1f1f1",
  },
  channelRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    marginBottom: 14,
  },
  channelLeft: { display: "flex", alignItems: "center", gap: 12 },
  channelAvatar: {
    width: 40,
    height: 40,
    borderRadius: "50%",
    background: "linear-gradient(135deg, #8a6a4f, #3d2a1c)",
  },
  channelName: { fontSize: 15, fontWeight: 600 },
  channelMeta: { fontSize: 12, color: "#aaaaaa" },
  subscribeBtn: {
    height: 36,
    padding: "0 16px",
    border: "none",
    borderRadius: 18,
    background: "#f1f1f1",
    color: "#0f0f0f",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
  },
  actions: { display: "flex", alignItems: "center", gap: 8 },
  actionPill: {
    height: 36,
    padding: "0 14px",
    borderRadius: 18,
    background: "#272727",
    color: "#f1f1f1",
    fontSize: 13,
    fontWeight: 500,
    display: "inline-flex",
    alignItems: "center",
  },
  chips: { display: "flex", gap: 8 },
  chip: {
    padding: "7px 12px",
    borderRadius: 8,
    background: "#272727",
    color: "#f1f1f1",
    fontSize: 13,
    fontWeight: 500,
  },
  chipActive: { background: "#f1f1f1", color: "#0f0f0f" },
  description: {
    marginTop: 14,
    padding: "12px 14px",
    borderRadius: 10,
    background: "#181818",
    fontSize: 13,
    lineHeight: 1.45,
  },
  descMeta: { fontWeight: 600, color: "#f1f1f1", marginBottom: 2 },
  descText: { color: "#b0b0b0" },
  sidebar: { width: 400, paddingTop: 0 },
  recsWrap: { marginTop: 14 },
  recsTitle: { fontSize: 14, fontWeight: 600, color: "#f1f1f1", marginBottom: 10 },
  recItem: { display: "flex", gap: 10, marginBottom: 10 },
  recThumb: {
    width: 140,
    height: 79,
    borderRadius: 8,
    flexShrink: 0,
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  recPlay: {
    width: 0,
    height: 0,
    borderTop: "7px solid transparent",
    borderBottom: "7px solid transparent",
    borderLeft: "11px solid rgba(255,255,255,0.9)",
    marginLeft: 3,
  },
  recTitle: { fontSize: 13, fontWeight: 500, color: "#f1f1f1", lineHeight: 1.35 },
  recMeta: { fontSize: 11, color: "#aaaaaa", marginTop: 4 },
};
