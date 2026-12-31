import { splashGone } from "./splash.ts";
import { Safe } from "@/src/components/Safe";
import { chooseBoard, chosenBoard } from "./lib/boards";
import { useStickToBottom } from "@/src/lib/useStickToBottom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePhoneChats } from "@/src/lib/phoneChats";
import { onOpenFileRequest, requestOpenFile, workPathOf } from "@/src/lib/openFile";
import { MotionConfig } from "framer-motion";
import {
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelRight,
  PictureInPicture2,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import {
  ChatAttachment,
  ChatMessage,
  Conversation,
  DEFAULT_SETTINGS,
  SpreadsheetData,
  StreamEventPayload,
  StudioFile,
  WorkspaceSettings,
  WorkspaceTab,
} from "@/src/types/chat";
import { PALETTE } from "@/src/lib/palette";
import type { OrbMode } from "@/src/components/brand/Orb";
import { BrandMark } from "@/src/components/brand/Brand";
import { VoiceTalk } from "@/src/components/chat/VoiceTalk";
import { NightBar } from "@/src/components/chat/NightBar";
import { VoiceStage } from "@/src/components/chat/VoiceStage";
import { cn, deriveConversationTitle, uid } from "@/src/lib/utils";
import { ConversationsModal } from "@/src/components/chat/ConversationsModal";
import { EmptyState } from "@/src/components/chat/EmptyState";
import { MessageItem, type Follow } from "@/src/components/chat/MessageItem";
import { Composer } from "@/src/components/chat/Composer";
import { StudioTabs } from "@/src/components/studio/StudioTabs";
import { madeFiles, withConversation, withoutFiles } from "@/src/lib/madeFiles";
import { FileStudioPane } from "@/src/components/studio/FileStudioPane";
import type { DesignPick } from "@/src/components/studio/TemplatesPane";
import { AskUser, type Asked } from "@/src/components/chat/AskUser";
import { SettingsSheet } from "@/src/components/chat/SettingsSheet";
import { Sheet, SheetContent } from "@/src/components/ui/sheet";
import { TooltipProvider } from "@/src/components/ui/tooltip";
import { createSampleConversations } from "@/src/data/sampleConversations";
import { createSampleStudioFiles } from "@/src/data/sampleStudioFiles";

const CONVERSATIONS_KEY = "nabih_conversations_v1";
const SETTINGS_KEY = "nabih_settings_v1";
const FILES_KEY = "nabih_studio_files_v1";
const SEED_KEY = "nabih_seeded_v1";

const barButton = "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-[1.5px] border-white/30 text-foreground transition-colors hover:border-white/60 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring cursor-pointer";

function loadSettings(): WorkspaceSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const saved = JSON.parse(raw);
    // Settings saved before light became the start: light once, the user can change it back. Colours older than look 3 start anew.
    if (saved.look !== DEFAULT_SETTINGS.look) Object.assign(saved, { theme: DEFAULT_SETTINGS.theme, ...(saved.look === 3 ? {} : { accent: DEFAULT_SETTINGS.accent }), look: DEFAULT_SETTINGS.look });
    // "Work more" of the versions before is the most effort.
    if (saved.workMore && !saved.effort) saved.effort = "max";
    delete saved.workMore;
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** An answer that was being written when the window closed has stopped: nothing works on it any more. */
function cutShort(c: Conversation): Conversation {
  if (!c.messages?.some((m) => m.status === "streaming")) return c;
  return { ...c, messages: c.messages.map((m) => m.status !== "streaming" ? m : {
    ...m, status: "stopped" as const,
    reasoning: m.reasoning?.map((r) => (r.status === "thinking" ? { ...r, status: "completed" as const } : r)),
    toolCalls: m.toolCalls?.map((t) => (t.status === "running" ? { ...t, status: "error" as const } : t)),
  }) };
}
function loadConversations(): Conversation[] {
  try {
    const alreadySeeded = window.localStorage.getItem(SEED_KEY) === "1";
    const raw = window.localStorage.getItem(CONVERSATIONS_KEY);
    if (!alreadySeeded) {
      const samples = createSampleConversations();
      const existing: Conversation[] = raw ? JSON.parse(raw) : [];
      const merged = [
        ...samples,
        ...(Array.isArray(existing)
          ? existing.filter((e) => !samples.some((s) => s.id === e.id))
          : []),
      ];
      window.localStorage.setItem(SEED_KEY, "1");
      window.localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(merged));
      return merged;
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return createSampleConversations();
  }
}

function loadStudioFiles(): StudioFile[] {
  try {
    const raw = window.localStorage.getItem(FILES_KEY);
    if (!raw) {
      const samples = createSampleStudioFiles();
      window.localStorage.setItem(FILES_KEY, JSON.stringify(samples));
      return samples;
    }
    const parsed = JSON.parse(raw);
    // Empty after "Clear data": the examples do not come back.
    return Array.isArray(parsed) && (parsed.length > 0 || window.localStorage.getItem("nabih_cleared") === "1")
      ? parsed
      : createSampleStudioFiles();
  } catch {
    return createSampleStudioFiles();
  }
}

function saveConversationsSafely(conversations: Conversation[]) {
  try {
    window.localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(conversations));
  } catch {
    try {
      const compact = conversations.map((conv) => ({
        ...conv,
        messages: conv.messages.map((msg) => ({
          ...msg,
          attachments: msg.attachments?.map((att) => ({
            ...att,
            data: att.kind === "image" && att.size < 250_000 ? att.data : "",
            pcm: undefined,
            previewUrl:
              att.kind === "image" && att.size < 250_000 ? att.previewUrl : undefined,
          })),
        })),
      }));
      window.localStorage.setItem(CONVERSATIONS_KEY, JSON.stringify(compact));
    } catch {
      // Ignore storage errors
    }
  }
}

const CHART_COLORS = PALETTE;

export default function App() {
  const [settings, setSettings] = useState<WorkspaceSettings>(loadSettings);
  const [conversations, setConversations] = useState<Conversation[]>(() => loadConversations().map(cutShort));
  const [activeId, setActiveId] = useState<string | null>(
    () => conversations[0]?.id ?? null
  );

  /** The conversation not written yet: what is put on its board before the first message stays with it. */
  const [draftId, setDraftId] = useState(() => uid("conv"));
  const boardOf = activeId && conversations.some((c) => c.id === activeId) ? activeId : draftId;
  const boardConv = useRef(boardOf);
  boardConv.current = boardOf;

  // File Studio state (Excel, Charts, PDF/Markdown)
  const [studioFiles, setStudioFiles] = useState<StudioFile[]>(() => withConversation(loadStudioFiles(), conversations));
  /** Each conversation has its files: a new one starts with none. */
  const hereFiles = useMemo(() => studioFiles.filter((f) => f.conv === boardOf), [studioFiles, boardOf]);
  const [activeFileId, setActiveFileId] = useState<string | null>(
    () => hereFiles[0]?.id ?? null
  );
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>("home");
  const [showRightPane, setShowRightPane] = useState(true);
  const [isRightExpanded, setIsRightExpanded] = useState(false);

  const [inputValue, setInputValue] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);

  const [asked, setAsked] = useState<Asked[]>([]);
  /** An answer that ends with "Would you like me to …?": its buttons, for each conversation. */
  const [follow, setFollow] = useState<Follow[]>([]);
  const answerFollow = useRef<(f: Follow, ok: boolean) => void>(() => {}), yesLater = useRef<Follow | null>(null);
  /** The presentation that is being made waits for its design. */
  const [pick, setPick] = useState<DesignPick | null>(null);
  const pickHere = pick?.conv === boardOf ? pick : null;
  const pickNow = useRef(pick);
  pickNow.current = pick;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [mobileWorkspaceOpen, setMobileWorkspaceOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const { boxRef: chatBoxRef, contentRef: chatContentRef, follow: followChat } = useStickToBottom();

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? null,
    [conversations, activeId]
  );

  // Sync theme and accent preset
  useEffect(() => {
    const root = document.documentElement;
    const applyTheme = () => {
      const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
      const shouldDark =
        settings.theme === "dark" ||
        (settings.theme === "system" && prefersDark);
      root.classList.toggle("dark", shouldDark);
      root.classList.toggle("glass", Boolean(settings.glass && window.nabihDesktop?.glass));
      window.nabihDesktop?.setTheme(shouldDark, settings.accent, settings.glass, settings.theme);
    };

    applyTheme();
    root.setAttribute("data-accent", settings.accent);

    if (settings.theme === "system") {
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      mq.addEventListener("change", applyTheme);
      return () => mq.removeEventListener("change", applyTheme);
    }
  }, [settings.theme, settings.accent, settings.glass]);

  // Persist settings, conversations, and studio files
  useEffect(() => {
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage error
    }
  }, [settings]);

  // While an answer is written they are saved every 2 seconds, not at each word: with a long history that made the text jump.
  const unsaved = useRef<{ list: Conversation[]; timer: number } | null>(null);
  useEffect(() => {
    if (isStreaming) {
      if (unsaved.current) unsaved.current.list = conversations;
      else
        unsaved.current = {
          list: conversations,
          timer: window.setTimeout(() => {
            const u = unsaved.current;
            unsaved.current = null;
            if (u) saveConversationsSafely(u.list);
          }, 2000),
        };
      return;
    }
    if (unsaved.current) window.clearTimeout(unsaved.current.timer);
    unsaved.current = null;
    saveConversationsSafely(conversations);
  }, [conversations, isStreaming]);
  useEffect(() => {
    // The window is closed in the middle of an answer: what is written so far stays.
    const now = () => unsaved.current && saveConversationsSafely(unsaved.current.list);
    window.addEventListener("pagehide", now);
    return () => window.removeEventListener("pagehide", now);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(FILES_KEY, JSON.stringify(studioFiles));
    } catch {
      // Ignore storage error
    }
  }, [studioFiles]);

  // Cmd/Ctrl+K shortcut for new chat
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        handleNewChat();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // The quick window works with the model and the settings of this window.
  const { model, darijaModel, thinkingLevel, effort, planFirst, reviewWork, browserTools, videoTools, enableFunctionTools, systemInstruction } = settings as WorkspaceSettings & { darijaModel?: string };
  useEffect(() => {
    void fetch("/api/phone/prefs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model, darijaModel, thinkingLevel, effort, planFirst, reviewWork, browserTools, videoTools, enableFunctionTools, systemInstruction }) }).catch(() => {});
  }, [model, darijaModel, thinkingLevel, effort, planFirst, reviewWork, browserTools, videoTools, enableFunctionTools, systemInstruction]);
  usePhoneChats(conversations, isStreaming, (id) => setAsked((l) => l.filter((q) => q.id !== id)), (id, ok) => {
    const f = follow.find((x) => x.id === id);
    if (f) answerFollow.current(f, ok);
  });
  // The small window gives its conversation back: the messages made there are added to it, or it is a new one.
  useEffect(() => window.nabihDesktop?.desk?.onAsk(({ id, title, turns, ask, follow: f }) => {
    if (f) setFollow((l) => [...l.filter((x) => x.conv !== id), { ...f, conv: id }]);
    if (turns.length) {
      const now = Date.now(), more: ChatMessage[] = turns.map((m, i) => ({ id: uid("msg"), role: m.role, content: m.content, createdAt: now + i, status: "completed" }));
      setConversations((prev) => {
        const old = prev.find((c) => c.id === id);
        const conv: Conversation = old ? { ...old, updatedAt: now, messages: [...old.messages, ...more] } : { id, title: deriveConversationTitle(title || turns[0].content), createdAt: now, updatedAt: now, messages: more };
        return [conv, ...prev.filter((c) => c.id !== id)];
      });
      if (!isStreaming) setActiveId(id);
    } else if (!isStreaming) handleNewChat();
    if (ask) setInputValue(ask);
  }));
  const toSmall = () => window.nabihDesktop?.desk?.small?.({
    id: activeConversation?.id, title: activeConversation?.title, ask: "", follow: follow.find((f) => f.conv === activeConversation?.id),
    turns: (activeConversation?.messages ?? []).filter((m) => m.status !== "streaming" && m.content.trim() && (m.role === "user" || m.role === "assistant")).slice(-12).map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
  });
  useEffect(() => window.nabihDesktop?.desk?.onFile?.((path) => requestOpenFile(`/files/${path.split("/").map(encodeURIComponent).join("/")}`)), []);

  /** The model is loaded while the user writes the first question: after the splash screen, and only once the window is looked at. */
  const modelNow = useRef(settings.model);
  modelNow.current = settings.model;
  useEffect(() => {
    let off = false;
    const load = () => {
      if (off || document.hidden) return;
      off = true;
      document.removeEventListener("visibilitychange", load);
      void fetch("/api/ready", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: modelNow.current }) }).catch(() => {});
    };
    void splashGone.then(() => { if (!off) document.addEventListener("visibilitychange", load), load(); });
    return () => { off = true; document.removeEventListener("visibilitychange", load); };
  }, []);

  // The chat follows new text by itself (useStickToBottom); a new message or another
  // conversation always goes to the end, even if the user had scrolled up.
  const messageCount = activeConversation?.messages.length ?? 0;
  useEffect(() => {
    followChat();
  }, [messageCount, activeConversation?.id, followChat]);

  const fromBoard = useRef<{ id: string; cards: string[] } | null>(null);
  const updateSettings = useCallback((patch: Partial<WorkspaceSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const openFileInStudio = useCallback((file: StudioFile) => {
    setActiveFileId(file.id);
    if (file.type === "spreadsheet") setWorkspaceTab("spreadsheet");
    else if (file.type === "chart") setWorkspaceTab("charts");
    else if (file.type === "web") setWorkspaceTab("web");
    else setWorkspaceTab("document");
    if (window.innerWidth >= 1024) {
      setShowRightPane(true);
    } else {
      setMobileWorkspaceOpen(true);
    }
  }, []);

  // The slides drawn again in another design take the place of those shown.
  const handleDeck = useCallback((file: StudioFile) => {
    setStudioFiles((prev) => [{ ...file, conv: boardConv.current }, ...prev.filter((f) => f.id !== file.id)]);
    openFileInStudio(file);
  }, [openFileInStudio]);

  // Another conversation, or a new one: the panel leaves the files of the one before.
  const shownConv = useRef(boardOf);
  useEffect(() => {
    if (shownConv.current === boardOf) return;
    shownConv.current = boardOf;
    setActiveFileId(hereFiles[0]?.id ?? null);
    setWorkspaceTab((tab) => (["spreadsheet", "charts", "document", "web"].includes(tab) ? "home" : tab));
    setMobileWorkspaceOpen(false);
  }, [boardOf, hereFiles]);

  // Generated files (chat links and file cards) open here in the side panel.
  useEffect(
    () =>
      onOpenFileRequest(async (url) => {
        try {
          const res = await fetch(`/api/studio-file?path=${encodeURIComponent(workPathOf(url))}`);
          const data = await res.json();
          if (!res.ok) throw new Error(data?.error ?? res.statusText);
          const file = data as StudioFile;
          // "…#page=3": the place an answer comes from.
          const place = /#(page|slide)=\d+$/.exec(url)?.[0];
          if (file.web && place) file.web.url += place;
          const conv = boardConv.current;
          setStudioFiles((prev) => [{ ...file, conv }, ...prev.filter((f) => f.id !== file.id && (f.name !== file.name || f.conv !== conv))]);
          openFileInStudio(file);
        } catch {
          window.open(url, "_blank");
        }
      }),
    [openFileInStudio]
  );

  const handleCreateStudioFile = (type: "spreadsheet" | "chart" | "document") => {
    const now = Date.now();
    let newFile: StudioFile;
    if (type === "spreadsheet") {
      newFile = {
        id: uid("file"),
        name: `workbook-${hereFiles.length + 1}.xlsx`,
        type: "spreadsheet",
        updatedAt: now,
        spreadsheet: {
          sheetName: "Sheet1",
          columns: ["Item", "Q1", "Q2", "Q3", "Q4"],
          rows: [
            ["Category A", 120, 145, 160, 185],
            ["Category B", 80, 92, 110, 128],
            ["Category C", 45, 50, 62, 74],
          ],
        },
      };
    } else if (type === "chart") {
      newFile = {
        id: uid("file"),
        name: `Data Chart ${hereFiles.length + 1}`,
        type: "chart",
        updatedAt: now,
        chart: {
          chartType: "bar",
          subtitle: "Edit values below to update the chart live",
          xKey: "label",
          series: [
            { key: "value", label: "Value", color: PALETTE[0] },
            { key: "target", label: "Target", color: PALETTE[1] },
          ],
          data: [
            { label: "Q1", value: 42, target: 45 },
            { label: "Q2", value: 58, target: 55 },
            { label: "Q3", value: 64, target: 65 },
            { label: "Q4", value: 82, target: 75 },
          ],
        },
      };
    } else {
      newFile = {
        id: uid("file"),
        name: `report-${hereFiles.length + 1}.pdf`,
        type: "document",
        updatedAt: now,
        document: {
          format: "pdf",
          body: `## Overview\n\nSummarize your findings, goals, and key decisions here. Click **Download PDF** to export a clean multi-page report.\n\n## Key Points\n\n- Edit headings, bullet points, and tables live.\n- Click **Embed table** to attach data directly from your active Excel workbook.`,
        },
      };
    }

    setStudioFiles((prev) => [{ ...newFile, conv: boardOf }, ...prev]);
    openFileInStudio(newFile);
  };

  // A table corrected on the board: its Excel file is written again, and the panel shows it.
  useEffect(() => {
    const follow = (e: Event) => {
      void fetch("/api/tables/board", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify((e as CustomEvent).detail) }).then((r) => r.json()).then((r: { items?: Array<{ file: string; spreadsheet?: SpreadsheetData }> }) => {
        const by = new Map((r.items ?? []).filter((x) => x.spreadsheet).map((x) => [x.file, x.spreadsheet!]));
        if (by.size) setStudioFiles((prev) => prev.map((f) => {
          const s = f.spreadsheet?.file ? by.get(f.spreadsheet.file) : undefined, at = f.spreadsheet?.at ?? 0;
          return s ? { ...f, updatedAt: Date.now(), spreadsheet: s.sheets?.[at] ? { ...s, ...s.sheets[at], at } : s } : f;
        }));
      }).catch(() => {});
    };
    window.addEventListener("nabih-board-tables", follow);
    return () => window.removeEventListener("nabih-board-tables", follow);
  }, []);

  const handleUpdateStudioFile = (fileId: string, patch: Partial<StudioFile>) => {
    setStudioFiles((prev) =>
      prev.map((f) => (f.id === fileId ? { ...f, ...patch } : f))
    );
  };

  const handleDeleteStudioFile = (fileId: string) => {
    setStudioFiles((prev) => {
      const next = prev.filter((f) => f.id !== fileId);
      if (activeFileId === fileId) {
        setActiveFileId(next.find((f) => f.conv === boardOf)?.id ?? null);
      }
      return next;
    });
  };

  const handleImportSheet = (name: string, spreadsheet: SpreadsheetData) => {
    const newFile: StudioFile = {
      id: uid("file"),
      name,
      type: "spreadsheet",
      updatedAt: Date.now(),
      spreadsheet,
    };
    setStudioFiles((prev) => [{ ...newFile, conv: boardOf }, ...prev]);
    openFileInStudio(newFile);
  };

  const handleCreateChartFromSheet = (sheetFile: StudioFile) => {
    const sheet = sheetFile.spreadsheet;
    if (!sheet || sheet.columns.length < 2) return;
    const xCol = sheet.columns[0];
    const numericCols = sheet.columns.slice(1).filter((_, idx) => {
      const cIdx = idx + 1;
      return sheet.rows.some((r) => typeof r[cIdx] === "number");
    });
    const chosenCols = numericCols.length > 0 ? numericCols.slice(0, 4) : [sheet.columns[1]];

    const series = chosenCols.map((label, idx) => ({
      key: `s${idx}`,
      label,
      color: CHART_COLORS[idx % CHART_COLORS.length],
    }));

    const data = sheet.rows.map((row) => {
      const obj: Record<string, string | number> = { label: String(row[0] ?? "") };
      chosenCols.forEach((colLabel, sIdx) => {
        const colIdx = sheet.columns.indexOf(colLabel);
        const val = Number(row[colIdx]);
        obj[`s${sIdx}`] = Number.isFinite(val) ? val : 0;
      });
      return obj;
    });

    const chartFile: StudioFile = {
      id: uid("file"),
      name: `${sheetFile.name.replace(/\.xlsx$/i, "")} Chart`,
      type: "chart",
      updatedAt: Date.now(),
      chart: {
        chartType: "bar",
        subtitle: `Generated from ${sheetFile.name} (${xCol})`,
        xKey: "label",
        series,
        data,
      },
    };
    setStudioFiles((prev) => [{ ...chartFile, conv: boardOf }, ...prev]);
    openFileInStudio(chartFile);
  };

  const handleNewChat = () => {
    if (isStreaming) {
      abortRef.current?.abort();
    }
    setActiveId(null);
    setDraftId(uid("conv"));
    setInputValue("");
    setPendingAttachments([]);
    setSidebarOpen(false);
    setIsRightExpanded(false);
    setWorkspaceTab("home");
  };

  const handleSelectConversation = (id: string) => {
    setActiveId(id);
    setSidebarOpen(false);
  };

  const handleDeleteConversation = (id: string) => {
    void fetch("/api/talks/forget", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [id] }) }).catch(() => {});
    setConversations((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (activeId === id) {
        setActiveId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const updateAssistantMessage = useCallback(
    (
      convId: string,
      assistantId: string,
      updater: (msg: ChatMessage) => ChatMessage
    ) => {
      setConversations((prev) =>
        prev.map((conv) => {
          if (conv.id !== convId) return conv;
          return {
            ...conv,
            updatedAt: Date.now(),
            messages: conv.messages.map((m) =>
              m.id === assistantId ? updater(m) : m
            ),
          };
        })
      );
    },
    []
  );

  /** The voice conversation is open: its requests are spoken ones. */
  const spoken = useRef(false);
  const [talking, setTalking] = useState(false);
  /** When the long task that runs now began, and its hours. */
  const [night, setNight] = useState<{ from: number; hours: number } | null>(null);
  const runStream = useCallback(
    async (convId: string, historyForApi: ChatMessage[]) => {
      const assistantId = uid("msg");
      setFollow((l) => l.filter((f) => f.conv !== convId));
      const assistantMessage: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        createdAt: Date.now(),
        reasoning: [],
        toolCalls: [],
        references: [],
        status: "streaming",
        meta: { thinkingLevel: settings.thinkingLevel },
      };

      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                updatedAt: Date.now(),
                messages: [...c.messages, assistantMessage],
              }
            : c
        )
      );

      setIsStreaming(true);
      if (settings.mode === "night" && !spoken.current) setNight({ from: Date.now(), hours: settings.nightHours });
      let words = "";
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            ...(fromBoard.current ? { board: fromBoard.current } : {}),
            session: convId,
            shown: chosenBoard(convId),
            messages: historyForApi.map((m) => ({
              role: m.role,
              content: m.content,
              ...(m.role === "assistant" && m.toolCalls?.length ? { made: [...new Set(m.toolCalls.filter((c) => c.status === "completed").flatMap((c) => (c.result as { files?: string[] } | undefined)?.files ?? []))].slice(-8) } : {}),
              attachments: m.attachments?.map((att) => ({
                id: att.id,
                name: att.name,
                kind: att.kind,
                mimeType: att.mimeType,
                data: att.data,
                ...(att.pcm ? { pcm: att.pcm } : {}),
                ...(att.saved ? { saved: att.saved } : {}),
              })),
            })),
            settings: {
              thinkingLevel: settings.thinkingLevel,
              enableFunctionTools: settings.enableFunctionTools,
              planFirst: settings.planFirst ?? true,
              reviewWork: settings.reviewWork ?? true,
              effort: settings.effort ?? "medium",
              ...(spoken.current ? { mode: "voice" } : settings.mode !== "chat" ? { mode: settings.mode, hours: settings.nightHours, tokens: settings.nightTokens } : {}),
              browserTools: settings.browserTools ?? true,
              videoTools: settings.videoTools ?? true,
              model: settings.model || "",
              darijaModel: settings.darijaModel || "",
              systemInstruction: settings.systemInstruction,
            },
          }),
        });

        if (!res.ok) {
          const errBody = await res.json().catch(() => ({}));
          throw new Error(
            (errBody as { error?: string }).error || `Request failed (${res.status})`
          );
        }

        if (!res.body) {
          throw new Error("Streaming response body is unavailable.");
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";

          for (const chunk of parts) {
            const line = chunk.split("\n").find((l) => l.startsWith("data:"));
            if (!line) continue;
            const rawJson = line.slice(5).trim();
            if (!rawJson) continue;

            let event: StreamEventPayload;
            try {
              event = JSON.parse(rawJson) as StreamEventPayload;
            } catch {
              continue;
            }

            if (event.type === "transcript" && event.text && event.attachmentId) {
              // A voice note sent alone: show what was said in the user's bubble.
              const { text, attachmentId } = event;
              setConversations((prev) =>
                prev.map((conv) =>
                  conv.id !== convId
                    ? conv
                    : {
                        ...conv,
                        messages: conv.messages.map((m) =>
                          m.role === "user" && !m.content.trim() && m.attachments?.some((a) => a.id === attachmentId) ? { ...m, content: text } : m
                        ),
                      }
                )
              );
            } else if (event.type === "text_delta" && event.text) {
              const delta = event.text;
              words += delta;
              updateAssistantMessage(convId, assistantId, (msg) => ({
                ...msg,
                content: msg.content + delta,
              }));
            } else if (event.type === "reasoning_start" && event.stepId) {
              const stepId = event.stepId;
              updateAssistantMessage(convId, assistantId, (msg) => {
                const existing = msg.reasoning ?? [];
                if (existing.some((r) => r.id === stepId)) return msg;
                return {
                  ...msg,
                  reasoning: [...existing, { id: stepId, text: "", status: "thinking" }],
                };
              });
            } else if (event.type === "reasoning_delta" && event.stepId && event.text) {
              const stepId = event.stepId;
              const delta = event.text, gone = event.replace ?? 0;
              updateAssistantMessage(convId, assistantId, (msg) => ({
                ...msg,
                reasoning: (msg.reasoning ?? []).map((r) =>
                  r.id === stepId ? { ...r, text: (gone ? r.text.slice(0, -gone) : r.text) + delta } : r
                ),
              }));
            } else if (event.type === "reasoning_done" && event.stepId) {
              const stepId = event.stepId;
              updateAssistantMessage(convId, assistantId, (msg) => ({
                ...msg,
                reasoning: (msg.reasoning ?? []).map((r) =>
                  r.id === stepId
                    ? { ...r, status: "completed", durationMs: event.durationMs }
                    : r
                ),
              }));
            } else if (event.type === "tool_call" && event.toolCall) {
              const tc = event.toolCall;
              updateAssistantMessage(convId, assistantId, (msg) => {
                const existing = msg.toolCalls ?? [];
                if (existing.some((item) => item.id === tc.id)) return msg;
                return { ...msg, toolCalls: [...existing, tc] };
              });
            } else if (event.type === "tool_status") {
              updateAssistantMessage(convId, assistantId, (msg) => ({
                ...msg,
                toolCalls: (msg.toolCalls ?? []).map((item) => (item.id === event.id ? { ...item, progress: String(event.text ?? "") } : item)),
              }));
            } else if (event.type === "tool_result" && event.toolCall) {
              const tc = event.toolCall;
              updateAssistantMessage(convId, assistantId, (msg) => {
                const existing = msg.toolCalls ?? [];
                const found = existing.some((item) => item.id === tc.id);
                return {
                  ...msg,
                  toolCalls: found
                    ? existing.map((item) =>
                        item.id === tc.id
                          ? {
                              ...item,
                              result: tc.result,
                              status: tc.status,
                              durationMs: tc.durationMs,
                              error: tc.error,
                            }
                          : item
                      )
                    : [...existing, tc],
                };
              });
            } else if (event.type === "follow" && event.id) {
              const f: Follow = { id: event.id, conv: convId, yes: event.yes ?? "Yes", no: event.no ?? "No" };
              setFollow((l) => [...l.filter((x) => x.conv !== convId), f]);
            } else if (event.type === "confirm" && event.id) {
              const q: Asked = { id: event.id, conv: convId, title: event.title ?? "", detail: event.detail ?? "", danger: event.danger, always: event.always, choices: event.choices };
              setAsked((l) => [...l, q]);
            } else if (event.type === "file_created" && event.file) {
              const createdFile = { ...event.file, conv: convId };
              setStudioFiles((prev) => [
                createdFile,
                ...prev.filter((f) => f.id !== createdFile.id),
              ]);
              // A page or a table found meanwhile does not take the designs away before the choice.
              if (boardConv.current === convId && (!pickNow.current || pickNow.current.choice)) openFileInStudio(createdFile);
            } else if (event.type === "templates" && event.id) {
              if (event.quiet) setPick(null);
              else {
                setPick({ id: event.id, conv: convId, choice: event.text });
                if (boardConv.current === convId) {
                  setWorkspaceTab("templates");
                  if (window.innerWidth >= 1024) setShowRightPane(true);
                  else setMobileWorkspaceOpen(true);
                }
              }
            } else if (event.type === "board" && event.id) {
              chooseBoard(convId, event.id);
              // Another conversation is on screen: its board stays.
              if (!event.quiet && boardConv.current === convId && (!pickNow.current || pickNow.current.choice)) {
                setWorkspaceTab("board");
                if (window.innerWidth >= 1024) setShowRightPane(true);
                else setMobileWorkspaceOpen(true);
              }
              // The tab may only be opening now: it reads the board of its conversation by itself.
              window.dispatchEvent(new CustomEvent("nabih:board", { detail: { id: event.id, conv: convId } }));
            } else if (event.type === "references" && event.references) {
              const newRefs = event.references;
              updateAssistantMessage(convId, assistantId, (msg) => {
                const existing = msg.references ?? [];
                const seen = new Set(existing.map((r) => r.url));
                const merged = [
                  ...existing,
                  ...newRefs.filter((r) => !seen.has(r.url)),
                ];
                return { ...msg, references: merged };
              });
            } else if (event.type === "done") {
              updateAssistantMessage(convId, assistantId, (msg) => ({
                ...msg,
                status: "completed",
                reasoning: (msg.reasoning ?? []).map((r) => ({
                  ...r,
                  status: "completed",
                })),
                meta: {
                  ...msg.meta,
                  durationMs: event.durationMs,
                  model: event.model,
                  used: event.used,
                  took: event.took,
                },
              }));
            } else if (event.type === "error") {
              updateAssistantMessage(convId, assistantId, (msg) => ({
                ...msg,
                status: "error",
                error: event.error || "An error occurred while generating a response.",
              }));
            }
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          updateAssistantMessage(convId, assistantId, (msg) => ({
            ...msg,
            status: "stopped",
            reasoning: (msg.reasoning ?? []).map((r) => ({
              ...r,
              status: "completed",
            })),
          }));
        } else {
          updateAssistantMessage(convId, assistantId, (msg) => ({
            ...msg,
            status: "error",
            error:
              err instanceof Error
                ? err.message
                : "Could not reach the server. Please try again.",
          }));
        }
      } finally {
        setIsStreaming(false);
        setNight(null);
        setAsked((l) => l.filter((q) => q.conv !== convId));
        setPick((p) => (p?.conv === convId ? null : p));
        abortRef.current = null;
      }
      return words;
    },
    [settings, updateAssistantMessage, openFileInStudio]
  );

  const sendMessage = useCallback(
    async (text: string, attachmentsToSend: ChatAttachment[], inConv?: string) => {
      const trimmed = text.trim();
      if (!trimmed && attachmentsToSend.length === 0) return "";

      const userMessage: ChatMessage = {
        id: uid("msg"),
        role: "user",
        // A voice note alone is the request itself: the server puts its transcript here.
        content: trimmed || (attachmentsToSend.every((a) => a.kind === "audio" || a.kind === "video") ? "" : "Analyze the attached media."),
        createdAt: Date.now(),
        attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
      };

      let targetConvId = inConv ?? activeId;
      let nextHistory: ChatMessage[] = [];

      if (!targetConvId || !conversations.some((c) => c.id === targetConvId)) {
        const newConv: Conversation = {
          id: draftId,
          title: deriveConversationTitle(trimmed, attachmentsToSend.length > 0),
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: [userMessage],
        };
        targetConvId = newConv.id;
        nextHistory = [userMessage];
        setConversations((prev) => [newConv, ...prev]);
        setActiveId(newConv.id);
        setDraftId(uid("conv"));
      } else {
        const existing = conversations.find((c) => c.id === targetConvId)!;
        nextHistory = [...existing.messages, userMessage];
        setConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? { ...c, updatedAt: Date.now(), messages: nextHistory }
              : c
          )
        );
      }

      setInputValue("");
      setPendingAttachments([]);
      return await runStream(targetConvId, nextHistory);
    },
    [activeId, conversations, draftId, runStream]
  );

  // The conversation goes on while its text changes: each turn is sent with what is there now.
  const sendNow = useRef(sendMessage);
  sendNow.current = sendMessage;
  const openTalk = useCallback(() => {
    if (isStreaming) return;
    spoken.current = true;
    setTalking(true);
  }, [isStreaming]);
  const closeTalk = useCallback(() => {
    spoken.current = false;
    setTalking(false);
  }, []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        if (talking) closeTalk();
        else openTalk();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [talking, openTalk, closeTalk]);

  /** No: the buttons go. Yes, here or on the phone: the work goes on in its conversation. */
  answerFollow.current = (f, ok) => {
    // Said on the phone while another work runs: after it.
    if (ok && isStreaming) return void (yesLater.current = f);
    setFollow((l) => l.filter((x) => x.id !== f.id));
    void fetch("/api/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: f.id, ok }) }).catch(() => {});
    if (ok && conversations.some((c) => c.id === f.conv)) void sendMessage(f.yes, [], f.conv);
  };

  useEffect(() => {
    const f = yesLater.current;
    if (!isStreaming && f) (yesLater.current = null), answerFollow.current(f, true);
  }, [isStreaming]);

  /** Asked from the board: the chat does it, and what is made joins the board. */
  const handleMake = (prompt: string, board: { id: string; cards: string[] }) => {
    if (isStreaming) return;
    fromBoard.current = board;
    void sendMessage(prompt, []).finally(() => (fromBoard.current = null));
  };

  const handleRegenerate = async () => {
    if (!activeConversation || isStreaming) return;
    const msgs = [...activeConversation.messages];
    if (msgs[msgs.length - 1]?.role === "assistant") {
      msgs.pop();
    }
    if (msgs.length === 0) return;

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? { ...c, updatedAt: Date.now(), messages: msgs }
          : c
      )
    );
    await runStream(activeConversation.id, msgs);
  };

  const handleEditResend = async (messageId: string, newText: string) => {
    if (!activeConversation || isStreaming) return;
    const idx = activeConversation.messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return;

    const updatedUser: ChatMessage = {
      ...activeConversation.messages[idx],
      content: newText,
      createdAt: Date.now(),
    };
    const truncated = [...activeConversation.messages.slice(0, idx), updatedUser];

    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConversation.id
          ? { ...c, updatedAt: Date.now(), messages: truncated }
          : c
      )
    );
    await runStream(activeConversation.id, truncated);
  };

  const handleOpenTrace = () => {
    setWorkspaceTab("trace");
    if (window.innerWidth >= 1024) {
      setShowRightPane(true);
    } else {
      setMobileWorkspaceOpen(true);
    }
  };

  // What the agent is doing now: it drives the main page and the light.
  const agentMode: OrbMode = useMemo(() => {
    const last = activeConversation?.messages[activeConversation.messages.length - 1];
    if (!isStreaming || last?.role !== "assistant" || last.status !== "streaming") return "idle";
    if (last.toolCalls?.some((c) => c.status === "running")) return "working";
    if (last.reasoning?.some((r) => r.status === "thinking") || !last.content) return "thinking";
    return "writing";
  }, [activeConversation, isStreaming]);

  /** What it is doing, in a few words: the tool at work. */
  const doing = useMemo(() => {
    const last = activeConversation?.messages[activeConversation.messages.length - 1];
    const call = isStreaming ? last?.toolCalls?.filter((c) => c.status === "running").pop() : undefined;
    return call ? call.progress || call.displayName : "";
  }, [activeConversation, isStreaming]);

  /** The files made in every conversation, for the main page. While an answer is written they are read again at each new step, not at each word. */
  const stepsDone = activeConversation?.messages.at(-1)?.toolCalls?.filter((c) => c.status !== "running").length ?? 0;
  const [deletedMade, setDeletedMade] = useState(0);
  const made = useMemo(() => madeFiles(conversations), [activeConversation?.id, conversations.length, isStreaming, stepsDone, deletedMade]);
  const madeHere = useMemo(() => madeFiles(activeConversation ? [activeConversation] : []), [made]);
  /** To the recycle bin. Gives back what could not be deleted, and why. */
  const deleteMade = async (paths: string[]): Promise<string> => {
    const r = await fetch("/api/made/delete", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paths }) }).then((x) => x.json()).catch(() => null);
    if (!r?.gone) return "Nabih did not answer: nothing was deleted.";
    setConversations((prev) => withoutFiles(prev, r.gone));
    setDeletedMade((n) => n + 1);
    const left = r.left as Array<{ path: string; why: string }>;
    return left.length ? `Not deleted: ${left.slice(0, 3).map((l) => `${l.path.split("/").pop()} (${l.why})`).join(", ")}${left.length > 3 ? ` and ${left.length - 3} more` : ""}.` : "";
  };
  /** The provider that gets the messages, or nothing with a model of this computer. */
  const online = { claude: "Claude", openai: "ChatGPT", xai: "Grok" }[/^(claude|openai|xai):/.exec(settings.model)?.[1] ?? ""] ?? "";

  // The user is speaking: the chat gives its place to the ball, which moves with the voice.
  const [voice, setVoice] = useState<{ cancel: () => void; done: () => void; startedAt: number } | null>(null);
  const loud = useRef(0);
  const voiceLevel = useCallback(() => loud.current, []);
  const handleVoice = useCallback((v: { cancel: () => void; done: () => void; startedAt: number } | number | null) => {
    if (typeof v === "number") loud.current = v;
    else {
      loud.current = 0;
      setVoice(v);
    }
  }, []);

  const lastAssistantId = useMemo(() => {
    const msgs = activeConversation?.messages ?? [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === "assistant") return msgs[i].id;
    }
    return null;
  }, [activeConversation]);

  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={300}>
        <div className="frame relative flex h-screen w-full flex-col overflow-hidden text-foreground">
          <header className="night app-titlebar titlebar-start titlebar-end flex h-16 shrink-0 items-center gap-3 px-3.5 text-foreground">
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className={barButton}
                aria-label="Open conversations"
                title="Conversations"
              >
                <PanelLeft className="h-4 w-4" />
              </button>
              <span className="flex shrink-0 items-center gap-2 font-display text-[19px] font-bold tracking-tight lg:pe-2">
                <BrandMark className="h-7 w-7" />
                Nabih
              </span>
              <div className="hidden min-w-0 lg:block">
                <StudioTabs active={showRightPane ? workspaceTab : null} onTab={(tab) => { setWorkspaceTab(tab); setShowRightPane(true); }} files={hereFiles} conversation={activeConversation} designs={Boolean(pickHere)} />
              </div>
              <span dir="auto" className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground lg:hidden">{activeConversation?.title}</span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <button type="button" onClick={() => setSettingsOpen(true)} className={barButton} aria-label="Customize workspace" title="Customize workspace">
                <SlidersHorizontal className="h-4 w-4" />
              </button>
              {window.nabihDesktop?.desk?.small && (
                <button type="button" onClick={toSmall} className={barButton} aria-label="Small window" title="Go on in the small window">
                  <PictureInPicture2 className="h-4 w-4" />
                </button>
              )}
              {showRightPane && (
                <button type="button" onClick={() => setIsRightExpanded((prev) => !prev)} className={cn(barButton, "hidden lg:inline-flex")} aria-label={isRightExpanded ? "Restore split view" : "Expand studio"} title={isRightExpanded ? "Show the chat again" : "Only the files"}>
                  {isRightExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (window.innerWidth >= 1024) {
                    setShowRightPane((prev) => !prev);
                    setIsRightExpanded(false);
                  } else {
                    setMobileWorkspaceOpen(true);
                  }
                }}
                className={barButton}
                aria-label="Toggle file studio"
                title={showRightPane ? "Only the chat" : "Show the files"}
              >
                <PanelRight className="h-4 w-4" />
              </button>
              <button type="button" onClick={handleNewChat} className="go-pill inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-bold xl:pe-4 xl:ps-3 cursor-pointer" aria-label="New chat" title="New chat (Ctrl+K)">
                <Plus className="h-4 w-4" />
                <span className="hidden whitespace-nowrap xl:inline">New chat</span>
              </button>
            </div>
          </header>

          <div className="flex min-h-0 flex-1 gap-2.5 px-2.5 pb-2.5">
          {/* The paper: the conversation */}
          <div
            className={cn(
              "panel paper flex h-full min-w-0 flex-col",
              isRightExpanded ? "hidden" : showRightPane ? "w-full lg:w-[clamp(400px,38vw,560px)] lg:shrink-0" : "w-full"
            )}
          >
            <div className={cn("flex min-h-0 flex-1 flex-col", !showRightPane && "mx-auto w-full max-w-3xl")}>
            {talking && <VoiceTalk send={(a) => sendNow.current("", [a])} stop={() => abortRef.current?.abort()} question={(asked.find((q) => q.conv === activeId) ?? null) !== null} doing={activeConversation?.messages.at(-1)?.reasoning?.find((r) => r.id === "thought_audio" && r.status === "thinking")?.text.trim().split("\n").slice(1).pop() ?? ""} onClose={closeTalk} />}
            {voice && <VoiceStage level={voiceLevel} onClose={() => voice.cancel()} onDone={() => voice.done()} startedAt={voice.startedAt} />}
            <div ref={chatBoxRef} className={cn("relay-scroll flex-1 overflow-y-auto px-5", activeConversation && "chat-stream-mask", (voice || talking) && "hidden")}>
              <div ref={chatContentRef} className="flex min-h-full flex-col justify-end pb-3 pt-5">
                {!activeConversation ? (
                  <div className="flex flex-1 flex-col">
                    <EmptyState
                      model={settings.model}
                      onSelectStarter={(prompt) => void sendMessage(prompt, [])}
                    />
                  </div>
                ) : (
                  <div>
                    {activeConversation.messages.map((message) => (
                      <Safe key={message.id} what="This message"><MessageItem
                        message={message}
                        settings={settings}
                        isLastAssistant={message.id === lastAssistantId}
                        isStreamingAny={isStreaming}
                        onRegenerate={handleRegenerate}
                        onContinue={() => void sendMessage(/[\u0600-\u06ff]/.test(activeConversation.messages.filter((m) => m.role === "user").at(-1)?.content ?? "") ? "أكمل" : "Continue", [])}
                        follow={message.id === lastAssistantId ? follow.find((f) => f.conv === activeConversation.id) : undefined}
                        onFollow={(f, ok) => answerFollow.current(f, ok)}
                        onEditResend={handleEditResend}
                        onOpenInspector={handleOpenTrace}
                      /></Safe>
                    ))}
                    <div className="h-2 shrink-0" />
                  </div>
                )}
              </div>
            </div>

            <div className={cn("shrink-0 px-4 pb-4 pt-1.5", talking && "hidden")}>
              {night && <NightBar from={night.from} hours={night.hours} onStop={() => abortRef.current?.abort()} />}
              <Composer
                onTalk={openTalk}
                value={inputValue}
                onChange={setInputValue}
                attachments={pendingAttachments}
                onAddAttachments={(items) =>
                  setPendingAttachments((prev) => [...prev, ...items])
                }
                onRemoveAttachment={(id) =>
                  setPendingAttachments((prev) =>
                    prev.filter((item) => item.id !== id)
                  )
                }
                onSubmit={() => void sendMessage(inputValue, pendingAttachments)}
                onStop={() => abortRef.current?.abort()}
                isStreaming={isStreaming}
                settings={settings}
                onUpdateSettings={updateSettings}
                onVoice={handleVoice}
              />
            </div>
            </div>
          </div>

          {/* The light: the files (Excel, Charts, PDF, Files, Trace) */}
          {showRightPane && (
            <div className="hidden min-w-0 flex-1 lg:flex">
              <FileStudioPane
                activeTab={workspaceTab}
                agentMode={voice ? "listening" : agentMode}
                doing={doing}
                made={made}
                madeHere={madeHere}
                onDeleteMade={deleteMade}
                online={online}
                onTabChange={setWorkspaceTab}
                files={hereFiles}
                activeFileId={activeFileId}
                onSelectFile={openFileInStudio}
                onUpdateFile={handleUpdateStudioFile}
                settings={settings}
                onMake={handleMake}
                conversation={{ id: boardOf, title: activeConversation?.title ?? "" }}
                pick={pickHere}
                onPicked={(choice) => setPick((p) => p && { ...p, choice })}
                onDeck={handleDeck}
                onCreateFile={handleCreateStudioFile}
                onImportSheet={handleImportSheet}
                onCreateChartFromSheet={handleCreateChartFromSheet}
                onDeleteFile={handleDeleteStudioFile}
                activeConversation={activeConversation}
              />
            </div>
          )}
          </div>

          {/* Centered Conversations Modal */}
          <ConversationsModal
            open={sidebarOpen}
            onOpenChange={setSidebarOpen}
            conversations={conversations}
            activeId={activeId}
            onSelect={handleSelectConversation}
            onNewChat={handleNewChat}
            onDelete={handleDeleteConversation}
            onOpenSettings={() => setSettingsOpen(true)}
          />

          {/* Mobile File Studio Drawer */}
          <Sheet open={mobileWorkspaceOpen} onOpenChange={setMobileWorkspaceOpen}>
            <SheetContent side="right" className="w-full max-w-[600px] p-0" hideClose>
              <FileStudioPane
                activeTab={workspaceTab}
                agentMode={voice ? "listening" : agentMode}
                doing={doing}
                made={made}
                madeHere={madeHere}
                onDeleteMade={deleteMade}
                online={online}
                onTabChange={setWorkspaceTab}
                files={hereFiles}
                activeFileId={activeFileId}
                onSelectFile={openFileInStudio}
                onUpdateFile={handleUpdateStudioFile}
                settings={settings}
                onMake={handleMake}
                conversation={{ id: boardOf, title: activeConversation?.title ?? "" }}
                pick={pickHere}
                onPicked={(choice) => setPick((p) => p && { ...p, choice })}
                onDeck={handleDeck}
                onCreateFile={handleCreateStudioFile}
                onImportSheet={handleImportSheet}
                onCreateChartFromSheet={handleCreateChartFromSheet}
                onDeleteFile={handleDeleteStudioFile}
                activeConversation={activeConversation}
                onClose={() => setMobileWorkspaceOpen(false)}
              />
            </SheetContent>
          </Sheet>

          <AskUser
            asked={asked[0]}
            onAnswer={(q, ok, always, text) => {
              setAsked((l) => l.filter((x) => x.id !== q.id));
              void fetch("/api/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: q.id, ok, always, text }) }).catch(() => {});
            }}
          />

          {/* Customization Drawer */}
          <SettingsSheet
            open={settingsOpen}
            onOpenChange={setSettingsOpen}
            settings={settings}
            onUpdateSettings={updateSettings}
            onClear={() => abortRef.current?.abort()}
          />
        </div>
      </TooltipProvider>
    </MotionConfig>
  );
}
