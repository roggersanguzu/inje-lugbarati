"use client";
/* eslint-disable react/no-unescaped-entities -- apostrophes are Lugbara orthography */

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

type Mode = "local" | "corpus" | "anguzu" | "anguzu-web";
type Style = "brief" | "balanced" | "deep";
type Theme = "system" | "light" | "dark";
type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  mode?: Mode;
  sources?: Array<{ source: string; score: number }>;
  cached?: boolean;
  timing?: { retrievalMs?: number; providerMs?: number; totalMs?: number };
};
type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  updatedAt: number;
};
type Settings = {
  theme: Theme;
  style: Style;
  compact: boolean;
  shareLearning: boolean;
};

const defaultSettings: Settings = {
  theme: "system",
  style: "balanced",
  compact: false,
  shareLearning: false,
};
const starters = [
  ["Afa azo", "E'yo amvu 'yaza onyiru niri eti nze ma dri."],
  ["Imbata", "E'yo Lugbarati o'diru towi imba ma dri."],
  ["Egata", "Geri afa azi ngazu kililiru egata ma dri."],
  ["Aza o'du vusi", "Azi ma dri o'du 'diri edezuru."],
];
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
const now = () => Date.now();

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    menu: <path d="M4 7h16M4 12h16M4 17h16" />,
    plus: <path d="M12 5v14M5 12h14" />,
    search: (
      <>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </>
    ),
    chat: (
      <path d="M20 15a4 4 0 0 1-4 4H8l-4 2V7a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4z" />
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="M19 12a7 7 0 0 0-.1-1l2-1.6-2-3.4-2.5 1A7 7 0 0 0 15 6l-.4-2.7h-4L10 6a7 7 0 0 0-1.5 1L6 6 4 9.4 6.1 11a7 7 0 0 0 0 2L4 14.6 6 18l2.5-1a7 7 0 0 0 1.5 1l.5 2.7h4L15 18a7 7 0 0 0 1.5-1l2.5 1 2-3.4-2.1-1.6a7 7 0 0 0 .1-1Z" />
      </>
    ),
    send: (
      <>
        <path d="m4 4 17 8-17 8 3-8-3-8Z" />
        <path d="M7 12h14" />
      </>
    ),
    mic: (
      <>
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8" />
      </>
    ),
    stop: <rect x="6" y="6" width="12" height="12" rx="2" />,
    volume: (
      <>
        <path d="M11 5 6 9H3v6h3l5 4V5ZM15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12" />
      </>
    ),
    copy: (
      <>
        <rect x="8" y="8" width="11" height="11" rx="2" />
        <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
      </>
    ),
    trash: (
      <>
        <path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6" />
      </>
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
    moon: <path d="M20 15.5A8 8 0 0 1 8.5 4 8 8 0 1 0 20 15.5Z" />,
    sun: (
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </>
    ),
    database: (
      <>
        <ellipse cx="12" cy="5" rx="8" ry="3" />
        <path d="M4 5v6c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 11v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
      </>
    ),
    brain: (
      <>
        <path d="M9.5 4A3 3 0 0 0 6 7a3 3 0 0 0-1 5 3.5 3.5 0 0 0 4.5 5.5V4ZM14.5 4A3 3 0 0 1 18 7a3 3 0 0 1 1 5 3.5 3.5 0 0 1-4.5 5.5V4Z" />
        <path d="M6 8h3.5M18 8h-3.5M5 14h4.5M19 14h-4.5" />
      </>
    ),
    dots: (
      <>
        <circle cx="5" cy="12" r="1" fill="currentColor" />
        <circle cx="12" cy="12" r="1" fill="currentColor" />
        <circle cx="19" cy="12" r="1" fill="currentColor" />
      </>
    ),
    retry: (
      <>
        <path d="M20 7v5h-5" />
        <path d="M18.5 16a8 8 0 1 1 .5-8l1 4" />
      </>
    ),
    spark: (
      <>
        <path d="m12 3 1.3 4.1L17 9l-3.7 1.9L12 15l-1.3-4.1L7 9l3.7-1.9L12 3Z" />
        <path d="m19 15 .6 1.8 1.4.7-1.4.7L19 20l-.6-1.8-1.4-.7 1.4-.7L19 15Z" />
      </>
    ),
    world: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3c2.5 2.5 3.8 5.5 3.8 9S14.5 18.5 12 21M12 3C9.5 5.5 8.2 8.5 8.2 12S9.5 18.5 12 21" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
    chevron: <path d="m9 18 6-6-6-6" />,
  };
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

function Logo({ small = false }: { small?: boolean }) {
  return (
    <div className={`anguzu-logo ${small ? "small" : ""}`}>
      <span>A</span>
      <i />
    </div>
  );
}

export default function Home() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [loadingSeconds, setLoadingSeconds] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [recording, setRecording] = useState(false);
  const [audioBusy, setAudioBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playbackUrlRef = useRef<string | null>(null);
  const safetyIdentifierRef = useRef("");

  const active = conversations.find(
    (conversation) => conversation.id === activeId,
  );
  const messages = useMemo(() => active?.messages ?? [], [active]);
  const filtered = useMemo(
    () =>
      conversations
        .filter((item) =>
          item.title.toLowerCase().includes(search.toLowerCase()),
        )
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [conversations, search],
  );

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const savedChats = JSON.parse(
          localStorage.getItem("anguzu-conversations") || "[]",
        ) as Conversation[];
        const savedSettings = JSON.parse(
          localStorage.getItem("anguzu-settings") || "{}",
        ) as Partial<Settings>;
        let safetyIdentifier = localStorage.getItem("anguzu-safety-id");
        if (!safetyIdentifier) {
          safetyIdentifier = crypto.randomUUID();
          localStorage.setItem("anguzu-safety-id", safetyIdentifier);
        }
        safetyIdentifierRef.current = safetyIdentifier;
        setConversations(savedChats);
        setActiveId(savedChats[0]?.id ?? null);
        setSettings({ ...defaultSettings, ...savedSettings });
      } catch {
        /* Ignore invalid browser storage. */
      }
      setHydrated(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(
      "anguzu-conversations",
      JSON.stringify(conversations.slice(0, 40)),
    );
  }, [conversations, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem("anguzu-settings", JSON.stringify(settings));
    document.documentElement.dataset.theme = settings.theme;
    document.documentElement.dataset.compact = String(settings.compact);
  }, [settings, hydrated]);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, loading]);
  useEffect(() => {
    if (!loading) return;
    const timer = window.setInterval(
      () => setLoadingSeconds((value) => value + 1),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [loading]);

  useEffect(
    () => () => {
      recorderRef.current?.stream.getTracks().forEach((track) => track.stop());
      audioRef.current?.pause();
      if (playbackUrlRef.current) URL.revokeObjectURL(playbackUrlRef.current);
    },
    [],
  );

  function newChat() {
    setActiveId(null);
    setInput("");
    setNotice("");
    setSidebarOpen(false);
  }
  function updateConversation(
    id: string,
    updater: (current: Conversation) => Conversation,
  ) {
    setConversations((items) =>
      items.map((item) => (item.id === id ? updater(item) : item)),
    );
  }
  function deleteConversation(id: string) {
    setConversations((items) => items.filter((item) => item.id !== id));
    if (activeId === id) setActiveId(null);
  }

  async function submit(
    event?: FormEvent,
    suggested?: string,
    retryMessages?: Message[],
  ) {
    event?.preventDefault();
    const content = (suggested ?? input).trim();
    if (!content || loading) return;
    let conversationId = activeId;
    const userMessage: Message = { id: uid(), role: "user", content };
    const baseMessages = retryMessages ?? messages;
    const nextMessages = [...baseMessages, userMessage];
    if (!conversationId) {
      conversationId = uid();
      const created: Conversation = {
        id: conversationId,
        title: content.slice(0, 44),
        messages: nextMessages,
        updatedAt: now(),
      };
      setConversations((items) => [created, ...items]);
      setActiveId(conversationId);
    } else {
      updateConversation(conversationId, (item) => ({
        ...item,
        messages: nextMessages,
        updatedAt: now(),
      }));
    }
    setInput("");
    setLoadingSeconds(0);
    setLoading(true);
    setNotice("");
    abortRef.current = new AbortController();
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages.map(({ role, content: text }) => ({
            role,
            content: text,
          })),
          options: {
            style: settings.style,
            learnFromMe: settings.shareLearning,
            safetyIdentifier: safetyIdentifierRef.current,
          },
        }),
        signal: abortRef.current.signal,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Gamvata isuni ku.");
      const answer: Message = {
        id: uid(),
        role: "assistant",
        content: data.message,
        mode: data.mode,
        sources: data.sources,
        cached: data.cached,
        timing: data.timing,
      };
      updateConversation(conversationId, (item) => ({
        ...item,
        messages: [...nextMessages, answer],
        updatedAt: now(),
      }));
    } catch (error) {
      if ((error as Error).name !== "AbortError")
        setNotice((error as Error).message);
    } finally {
      setLoading(false);
      abortRef.current = null;
    }
  }

  function regenerate() {
    const lastUserIndex = messages.findLastIndex(
      (item) => item.role === "user",
    );
    if (lastUserIndex < 0) return;
    const user = messages[lastUserIndex];
    const before = messages.slice(0, lastUserIndex);
    if (activeId)
      updateConversation(activeId, (item) => ({
        ...item,
        messages: before,
        updatedAt: now(),
      }));
    void submit(undefined, user.content, before);
  }
  function stop() {
    abortRef.current?.abort();
    setLoading(false);
  }

  async function speak(text: string) {
    if (audioBusy) return;
    setAudioBusy(true);
    setNotice("ANGUZU o'duko ede...");
    try {
      const response = await fetch("/api/speech", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (response.status === 204 && response.headers.get("X-Anguzu-Speech-Fallback") === "browser") {
        throw new Error("BROWSER_SPEECH_FALLBACK");
      }
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "O'duko isuni ku.");
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error("O'duko isuni ku.");
      audioRef.current?.pause();
      if (playbackUrlRef.current) URL.revokeObjectURL(playbackUrlRef.current);
      const url = URL.createObjectURL(blob);
      playbackUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        setAudioBusy(false);
        URL.revokeObjectURL(url);
        if (playbackUrlRef.current === url) playbackUrlRef.current = null;
      };
      audio.onerror = () => {
        setAudioBusy(false);
        setNotice("O'duko aviza eri onzi.");
        URL.revokeObjectURL(url);
        if (playbackUrlRef.current === url) playbackUrlRef.current = null;
      };
      await audio.play();
      setNotice("");
    } catch (error) {
      try {
        if (!("speechSynthesis" in window)) throw error;
        let availableVoices = window.speechSynthesis.getVoices();
        if (!availableVoices.length) {
          await new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, 700);
            window.speechSynthesis.addEventListener("voiceschanged", () => {
              window.clearTimeout(timer);
              resolve();
            }, { once: true });
          });
          availableVoices = window.speechSynthesis.getVoices();
        }
        const lugbaraVoice = availableVoices.find((voice) => /^(?:lgg)(?:-|$)/i.test(voice.lang));
        const africanVoice = availableVoices.find((voice) =>
          /^(?:en-(?:UG|KE|ZA|NG|GH|TZ)|sw-(?:UG|KE|TZ))(?:-|$)?/i.test(voice.lang)
          || /(?:Uganda|Kenya|Tanzania|South Africa|Nigeria|Ghana|Swahili)/i.test(voice.name),
        );
        const selectedVoice = lugbaraVoice ?? africanVoice ?? availableVoices[0];
        if (!selectedVoice) throw error;
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = lugbaraVoice ? "lgg-UG" : selectedVoice.lang;
        utterance.voice = selectedVoice;
        utterance.rate = 0.82;
        utterance.pitch = 0.82;
        utterance.onend = () => setAudioBusy(false);
        utterance.onerror = () => {
          setAudioBusy(false);
          setNotice((error as Error).message);
        };
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
        setNotice("");
      } catch {
        setAudioBusy(false);
        setNotice((error as Error).message);
      }
    }
  }

  async function toggleRecording() {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }
    try {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      ) {
        throw new Error("Browser mini ni o'duko 'du ku.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      const preferredMimeType = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/webm",
        "audio/ogg;codecs=opus",
      ].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(
        stream,
        preferredMimeType ? { mimeType: preferredMimeType } : undefined,
      );
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onerror = () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        setNotice("O'duko 'duzu eri onzi.");
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setNotice("ANGUZU o'duko eri...");
        const mimeType = recorder.mimeType || preferredMimeType || "audio/webm";
        const extension = mimeType.includes("mp4")
          ? "m4a"
          : mimeType.includes("ogg")
            ? "ogg"
            : "webm";
        if (!chunks.length) {
          setNotice("O'duko isuni ku.");
          return;
        }
        const form = new FormData();
        form.set(
          "audio",
          new File(chunks, `anguzu.${extension}`, { type: mimeType }),
        );
        try {
          const response = await fetch("/api/transcribe", {
            method: "POST",
            body: form,
          });
          const data = await response.json();
          if (!response.ok) throw new Error(data.error || "O'duko erini ku.");
          const transcript = String(
            data.audio_transcription || data.text || "",
          ).trim();
          if (!transcript) throw new Error("E'yo o'dukoa isuni ku.");
          setInput(transcript);
          setNotice("");
          void submit(undefined, transcript);
        } catch (error) {
          setNotice((error as Error).message);
        }
      };
      recorder.start(250);
      recorderRef.current = recorder;
      setRecording(true);
    } catch (error) {
      setNotice((error as Error).message || "Maiku mini ni o'duko 'du ku.");
    }
  }

  const stage =
    loadingSeconds < 2
      ? "E'yo mini eri..."
      : loadingSeconds < 7
        ? "Afa azo..."
        : loadingSeconds < 18
          ? "ANGUZU egata..."
          : "Gamvata Lugbarati niri e'da...";
  const styleNames: Record<Style, string> = {
    brief: "Andizaru",
    balanced: "Kililiru",
    deep: "Egata amboru",
  };

  return (
    <main className="app-shell">
      <div
        className={`sidebar-scrim ${sidebarOpen ? "visible" : ""}`}
        onClick={() => setSidebarOpen(false)}
      />
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="side-head">
          <div className="side-brand">
            <Logo small />
            <strong>ANGUZU</strong>
          </div>
          <button
            className="ghost-button mobile-only"
            onClick={() => setSidebarOpen(false)}
          >
            <Icon name="close" />
          </button>
        </div>
        <button className="new-chat" onClick={newChat}>
          <Icon name="plus" size={18} /> E'yo o'diru
        </button>
        <label className="search-box">
          <Icon name="search" size={16} />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="E'yo azo..."
          />
        </label>
        <div className="history-caption">
          <span>E'YO MINI</span>
          <span>{conversations.length}</span>
        </div>
        <nav className="history-list">
          {filtered.map((conversation) => (
            <div
              key={conversation.id}
              className={`history-row ${conversation.id === activeId ? "active" : ""}`}
            >
              <button
                onClick={() => {
                  setActiveId(conversation.id);
                  setSidebarOpen(false);
                }}
              >
                <Icon name="chat" size={16} />
                <span>{conversation.title}</span>
              </button>
              <button
                className="history-delete"
                onClick={() => deleteConversation(conversation.id)}
                aria-label="Ja"
              >
                <Icon name="trash" size={14} />
              </button>
            </div>
          ))}
          {filtered.length === 0 && (
            <p className="history-empty">E'yo isuni ku.</p>
          )}
        </nav>
        <div className="side-footer">
          <button
            className="profile-button"
            onClick={() => setSettingsOpen(true)}
          >
            <span className="profile-avatar">A</span>
            <span>
              <strong>ANGUZU</strong>
              <small>Lugbarati AI</small>
            </span>
            <Icon name="settings" size={17} />
          </button>
        </div>
      </aside>

      <section className="chat-panel">
        <header className="topbar">
          <button
            className="ghost-button menu-button"
            onClick={() => setSidebarOpen(true)}
          >
            <Icon name="menu" />
          </button>
          <button
            className="model-selector"
            onClick={() => setSettingsOpen(true)}
          >
            <span>ANGUZU</span>
            <b>{styleNames[settings.style]}</b>
            <span className="online-dot" />
            <Icon name="chevron" size={13} />
          </button>
          <div className="top-actions">
            <button
              className="ghost-button"
              onClick={() =>
                setSettings((value) => ({
                  ...value,
                  theme: value.theme === "dark" ? "light" : "dark",
                }))
              }
              aria-label="Theme"
            >
              <Icon
                name={settings.theme === "dark" ? "sun" : "moon"}
                size={18}
              />
            </button>
            <button
              className="ghost-button"
              onClick={() => setSettingsOpen(true)}
            >
              <Icon name="settings" size={18} />
            </button>
          </div>
        </header>

        <div className="conversation" ref={scrollRef}>
          {messages.length === 0 ? (
            <div className="welcome">
              <Logo />
              <div className="welcome-kicker">
                <span /> Lugbarati Intelligence
              </div>
              <h1>
                Mi e'yo ngoni
                <br />
                <em>andru?</em>
              </h1>
              <p>
                Ma ru ANGUZU, aza AI Lugbarati niri. Ma afa azo, egata, imbata
                azini azi fe mini.
              </p>
              <section className="intelligence-dock" aria-label="ANGUZU Live">
                <div className="dock-intro">
                  <span className="dock-live"><i /> LIVE</span>
                  <strong>ANGUZU Intelligence</strong>
                  <small>Language, voice and local knowledge, together.</small>
                </div>
                <div className="dock-actions">
                  <button onClick={() => void submit(undefined, "Arua azini Uganda ma e'yo o'diru andru nze ma dri.")}>
                    <span><Icon name="world" size={18} /></span>
                    <b>Arua Live</b>
                    <small>Current affairs</small>
                  </button>
                  <button onClick={() => void toggleRecording()}>
                    <span><Icon name="mic" size={18} /></span>
                    <b>O'duko</b>
                    <small>Speak naturally</small>
                  </button>
                  <button onClick={() => {
                    setSettings((value) => ({ ...value, shareLearning: true }));
                    setSettingsOpen(true);
                  }}>
                    <span><Icon name="spark" size={18} /></span>
                    <b>Imba ANGUZU</b>
                    <small>Teach a phrase</small>
                  </button>
                </div>
              </section>
              <div className="starter-grid">
                {starters.map(([title, text], index) => (
                  <button
                    key={title}
                    onClick={() => void submit(undefined, text)}
                  >
                    <span>
                      <Icon
                        name={
                          index === 0
                            ? "spark"
                            : index === 1
                              ? "database"
                              : index === 2
                                ? "brain"
                                : "sun"
                        }
                        size={18}
                      />
                    </span>
                    <strong>{title}</strong>
                    <p>{text}</p>
                  </button>
                ))}
              </div>
              <div className="welcome-meta">
                <span>
                  <i /> Lugbarati alatararu
                </span>
                <span>
                  <Icon name="brain" size={13} /> Egata kililiru
                </span>
              </div>
            </div>
          ) : (
            <div className="message-list">
              {messages.map((message) => (
                <article key={message.id} className={`message ${message.role}`}>
                  <div className="message-avatar">
                    {message.role === "assistant" ? (
                      <Logo small />
                    ) : (
                      <span>M</span>
                    )}
                  </div>
                  <div className="message-content">
                    <div className="message-head">
                      <strong>
                        {message.role === "assistant" ? "ANGUZU" : "Mi"}
                      </strong>
                      {message.cached && <span className="cached">Mbele</span>}
                    </div>
                    <div className="message-text">
                      {message.content.split(/\n{2,}/).map((part, index) => (
                        <p key={index}>{part}</p>
                      ))}
                    </div>
                    {message.role === "assistant" && (
                      <div className="message-tools">
                        <button
                          onClick={() =>
                            navigator.clipboard.writeText(message.content)
                          }
                        >
                          <Icon name="copy" size={15} />
                          <span>Obe</span>
                        </button>
                        <button
                          disabled={audioBusy}
                          onClick={() => void speak(message.content)}
                        >
                          <Icon name="volume" size={16} />
                          <span>{audioBusy ? "Ede..." : "Eri"}</span>
                        </button>
                        <button onClick={regenerate}>
                          <Icon name="retry" size={15} />
                          <span>Azini</span>
                        </button>
                        {message.timing?.totalMs != null && (
                          <span className="timing">
                            {message.timing.totalMs < 1000
                              ? `${message.timing.totalMs}ms`
                              : `${(message.timing.totalMs / 1000).toFixed(1)}s`}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </article>
              ))}
              {loading && (
                <article className="message assistant loading-message">
                  <div className="message-avatar" aria-hidden="true" />
                  <div className="message-content">
                    <div
                      className="voice-loader"
                      role="status"
                      aria-live="polite"
                      aria-label={`${stage}, ${loadingSeconds} seconds`}
                    >
                      <div className="voice-loader-mark" aria-hidden="true">
                        <span className="voice-loader-orbit" />
                        <span className="voice-loader-orbit secondary" />
                        <Logo small />
                      </div>
                      <div className="voice-loader-copy">
                        <strong>ANGUZU</strong>
                        <span>{stage}</span>
                      </div>
                      <time>{loadingSeconds}s</time>
                    </div>
                  </div>
                </article>
              )}
            </div>
          )}
        </div>

        <footer className="composer-area">
          {notice && (
            <div className="notice">
              {notice}
              <button onClick={() => setNotice("")}>×</button>
            </div>
          )}
          <form
            className={`composer ${recording ? "recording" : ""}`}
            onSubmit={submit}
          >
            <textarea
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void submit();
                }
              }}
              placeholder="E'yo mini ozi..."
              rows={1}
              maxLength={120000}
            />
            <div className="composer-bottom">
              <button
                type="button"
                className={`tool-pill ${settings.style === "deep" ? "active" : ""}`}
                onClick={() =>
                  setSettings((value) => ({
                    ...value,
                    style: value.style === "deep" ? "balanced" : "deep",
                  }))
                }
              >
                <Icon name="brain" size={15} />
                <span>Egata</span>
              </button>
              <div className="compose-spacer" />
              <button
                type="button"
                className="round-action"
                onClick={toggleRecording}
                disabled={loading}
                aria-label={recording ? "O'duko atri" : "O'duko 'du"}
              >
                <Icon name={recording ? "stop" : "mic"} size={19} />
              </button>
              {loading ? (
                <button type="button" className="send-button" onClick={stop}>
                  <Icon name="stop" size={16} />
                </button>
              ) : (
                <button
                  type="submit"
                  className="send-button"
                  disabled={!input.trim() || recording}
                >
                  <Icon name="send" size={17} />
                </button>
              )}
            </div>
          </form>
          <p className="disclaimer">
            ANGUZU eco e'yo onzi 'yo. E'yo amboru ka, 'ba onitani zi.
          </p>
        </footer>
      </section>

      {settingsOpen && (
        <div className="modal-layer" role="dialog" aria-modal="true">
          <div className="modal-scrim" onClick={() => setSettingsOpen(false)} />
          <section className="settings-modal">
            <header>
              <div>
                <h2>Edeta ANGUZU</h2>
                <p>ANGUZU edeta ekile mini lelerile.</p>
              </div>
              <button
                className="ghost-button"
                onClick={() => setSettingsOpen(false)}
              >
                <Icon name="close" />
              </button>
            </header>
            <div className="settings-section">
              <h3>Ndriza</h3>
              <div className="segmented">
                {(["system", "light", "dark"] as Theme[]).map((theme) => (
                  <button
                    key={theme}
                    className={settings.theme === theme ? "active" : ""}
                    onClick={() =>
                      setSettings((value) => ({ ...value, theme }))
                    }
                  >
                    <Icon name={theme === "dark" ? "moon" : "sun"} size={16} />
                    {theme === "system"
                      ? "Sistemi"
                      : theme === "light"
                        ? "Diza"
                        : "Ini"}
                  </button>
                ))}
              </div>
            </div>
            <div className="settings-section">
              <h3>Gamvata</h3>
              <div className="style-options">
                {(["brief", "balanced", "deep"] as Style[]).map((style) => (
                  <button
                    key={style}
                    className={settings.style === style ? "active" : ""}
                    onClick={() =>
                      setSettings((value) => ({ ...value, style }))
                    }
                  >
                    <span>
                      <Icon
                        name={
                          style === "deep"
                            ? "brain"
                            : style === "brief"
                              ? "spark"
                              : "chat"
                        }
                        size={18}
                      />
                    </span>
                    <div>
                      <strong>{styleNames[style]}</strong>
                      <small>
                        {style === "brief"
                          ? "Mbele azini andizaru"
                          : style === "balanced"
                            ? "Kililiru o'du dria"
                            : "Egata amboru azini gamvata izuru"}
                      </small>
                    </div>
                    {settings.style === style && (
                      <Icon name="check" size={17} />
                    )}
                  </button>
                ))}
              </div>
            </div>
            <div className="settings-section">
              <h3>Afa aza</h3>
              <SettingToggle
                title="ANGUZU imba"
                detail="Mi ka le, e'yo mini azi ANGUZU imbazu."
                value={settings.shareLearning}
                onChange={(value) =>
                  setSettings((item) => ({ ...item, shareLearning: value }))
                }
              />
              <SettingToggle
                title="Ndriza andizaru"
                detail="E'yo esele o'ba wereru."
                value={settings.compact}
                onChange={(value) =>
                  setSettings((item) => ({ ...item, compact: value }))
                }
              />
            </div>
            <footer>
              <button
                onClick={() => {
                  setSettings(defaultSettings);
                }}
              >
                Edeta mvi
              </button>
              <button
                className="primary"
                onClick={() => setSettingsOpen(false)}
              >
                E'de
              </button>
            </footer>
          </section>
        </div>
      )}
    </main>
  );
}

function SettingToggle({
  title,
  detail,
  value,
  onChange,
}: {
  title: string;
  detail: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="setting-row">
      <div>
        <strong>{title}</strong>
        <span>{detail}</span>
      </div>
      <button
        className={`toggle ${value ? "on" : ""}`}
        onClick={() => onChange(!value)}
        aria-pressed={value}
      >
        <i />
      </button>
    </div>
  );
}
