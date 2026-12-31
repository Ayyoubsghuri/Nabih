export type MessageRole = "user" | "assistant";

export type AttachmentKind = "image" | "video" | "audio" | "document";

export interface ChatAttachment {
  id: string;
  name: string;
  kind: AttachmentKind;
  mimeType: string;
  size: number;
  /** Raw base64 data without the data: URI prefix */
  data: string;
  /** A big recording: its name in Nabih's folder of uploads (data is then empty) */
  saved?: string;
  /** Data URL or object URL for inline rendering */
  previewUrl?: string;
  /** Audio / video only: the sound as 16 kHz mono 16-bit PCM (base64), for speech to text */
  pcm?: string;
}

export interface ReasoningStep {
  id: string;
  text: string;
  status: "thinking" | "completed";
  durationMs?: number;
}

export interface ToolCallStep {
  id: string;
  name: string;
  displayName: string;
  kind: "function" | "search" | "url_context";
  arguments: Record<string, unknown>;
  result?: unknown;
  status: "running" | "completed" | "error";
  startedAt: number;
  durationMs?: number;
  error?: string;
  /** What it is doing now, when it takes time. */
  progress?: string;
}

export interface ReferenceItem {
  id: string;
  url: string;
  title: string;
  domain: string;
  snippet?: string;
}

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  createdAt: number;
  attachments?: ChatAttachment[];
  reasoning?: ReasoningStep[];
  toolCalls?: ToolCallStep[];
  references?: ReferenceItem[];
  status?: "streaming" | "completed" | "error" | "stopped";
  error?: string;
  meta?: {
    durationMs?: number;
    thinkingLevel?: ThinkingLevel;
    model?: string;
    used?: TokensUsed;
    /** Where the seconds went, in one line. */
    took?: string;
  };
}

/** What an answer used at Claude, ChatGPT or Grok, all its calls together. */
export interface TokensUsed {
  /** All that was sent. */
  read: number;
  /** The part of it that the provider still had: much cheaper. */
  cached: number;
  wrote: number;
  calls: number;
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
}

export type ThemeMode = "light" | "dark" | "system";
export type AccentPreset = "ember" | "horizon" | "cobalt" | "emerald" | "slate" | "amber";
export type ChatDensity = "comfortable" | "compact";
export type ContentWidth = "focused" | "wide";
/** low: a draft at once. medium: planned, made, checked. max: each page planned, written and checked one by one. */
export type Effort = "low" | "medium" | "max";
export type ThinkingLevel = "minimal" | "low" | "medium" | "high";
export type WorkspaceTab = "home" | "board" | "files" | "spreadsheet" | "charts" | "document" | "web" | "templates" | "trace";

export type StudioFileType = "spreadsheet" | "chart" | "document" | "web";
export type ChartKind = "bar" | "line" | "area" | "pie";

export interface SpreadsheetData {
  sheetName: string;
  columns: string[];
  rows: Array<Array<string | number>>;
  /** Words the user keeps as they are: "word", or "word@row:column". */
  keep?: string[];
  /** A table read from a scan: the figures read in two ways. Its columns are checked too. */
  twice?: Array<{ row: string; now: string; other: string }>;
  /** All the sheets of the file, when it has several. The one that is shown (number `at`) is the data above. */
  sheets?: Array<Omit<SpreadsheetData, "sheets" | "at" | "file">>;
  at?: number;
  /** Tables taken from a document: what is changed here is saved in this file of the work folder. */
  file?: string;
}

export interface ChartSeries {
  key: string;
  label: string;
  color: string;
}

export interface ChartData {
  chartType: ChartKind;
  subtitle?: string;
  xKey: string;
  series: ChartSeries[];
  data: Array<Record<string, string | number>>;
  /** Dashboard: figures chosen for the top row (worked out from the data when empty). */
  kpis?: ChartKpi[];
  /** Dashboard: a ranked list and a split of a whole, under the main chart. */
  ranking?: ChartList;
  share?: ChartList;
}

export interface ChartKpi {
  label: string;
  value: string;
  /** Change against the period before, e.g. "+2.5%". */
  change?: string;
  /** false when a rise is bad news (failures, delays). */
  upIsGood?: boolean;
  note?: string;
  trend?: number[];
}

export interface ChartList {
  title: string;
  subtitle?: string;
  items: Array<{ label: string; value: number; note?: string }>;
}

export interface DocumentData {
  subtitle?: string;
  format: "pdf" | "markdown";
  body: string;
  tableColumns?: string[];
  tableRows?: Array<Array<string | number>>;
}

export interface StudioFile {
  id: string;
  name: string;
  type: StudioFileType;
  updatedAt: number;
  spreadsheet?: SpreadsheetData;
  chart?: ChartData;
  document?: DocumentData;
  /** A work-folder file shown in a frame: 3D map (HTML), SVG map, PDF, image, text. */
  web?: { url: string; path: string; kind: string };
  /** The conversation it belongs to: another one does not show it. */
  conv?: string;
}

export interface WorkspaceSettings {
  theme: ThemeMode;
  accent: AccentPreset;
  /** The main window is glass: what is behind it shines through, blurred (Windows 11). */
  glass: boolean;
  density: ChatDensity;
  width: ContentWidth;
  thinkingLevel: ThinkingLevel;
  enableSearch: boolean;
  enableUrlContext: boolean;
  enableFunctionTools: boolean;
  /** The agent writes a JSON plan (shown in the thinking panel) before acting. */
  planFirst: boolean;
  /** The work is reviewed against the request and quality standards before it is shown. */
  reviewWork: boolean;
  /** A model of Ollama, or "claude:…", "openai:…", "xai:…" with an API key; empty = the first one of this computer. */
  model: string;
  /** The model that puts the Darija of a recording into standard Arabic; empty = the same one. */
  darijaModel?: string;
  autoExpandReasoning: boolean;
  autoExpandToolCalls: boolean;
  systemInstruction: string;
  /** The agent may open and use web pages in the side panel. */
  /** How much work goes into a request (not how long the model thinks). */
  effort: Effort;
  browserTools: boolean;
  /** The agent may make videos. */
  videoTools: boolean;
  /** How the next requests are worked on. Voice is not kept: it is a conversation that is opened. */
  mode: WorkMode;
  /** Run overnight: hours at most, and tokens of an online model at most (0 = no limit). */
  nightHours: number;
  nightTokens: number;
  /** Version of the colours the settings were saved with. */
  look: number;
}

export type WorkMode = "chat" | "goal" | "night";

export const DEFAULT_SETTINGS: WorkspaceSettings = {
  theme: "light",
  accent: "ember",
  glass: false,
  density: "comfortable",
  width: "focused",
  thinkingLevel: "medium",
  enableSearch: false,
  enableUrlContext: false,
  enableFunctionTools: true,
  planFirst: true,
  reviewWork: true,
  model: "",
  autoExpandReasoning: false,
  autoExpandToolCalls: false,
  systemInstruction: "",
  effort: "medium",
  browserTools: true,
  videoTools: true,
  mode: "chat",
  nightHours: 8,
  nightTokens: 2_000_000,
  look: 4,
};

export interface StreamEventPayload {
  type:
    | "start"
    | "text_delta"
    | "reasoning_start"
    | "reasoning_delta"
    | "reasoning_done"
    | "tool_call"
    | "tool_result"
    | "tool_status"
    | "file_created"
    | "references"
    | "done"
    | "error"
    | "board"
    | "templates"
    | "transcript"
    | "confirm"
    | "follow";
  /** confirm: the question, and what a yes for good covers */
  title?: string;
  detail?: string;
  danger?: boolean;
  always?: string; choices?: string[];
  /** follow: the two buttons under an answer that ends with a question */
  yes?: string; no?: string;
  /** board: changed without opening its tab */
  quiet?: boolean;
  /** reasoning_delta: how many letters of the end it takes the place of (a progress) */
  replace?: number;
  /** tool_status: the tool call it speaks of */
  id?: string;
  text?: string;
  /** transcript: the voice note it belongs to */
  attachmentId?: string;
  stepId?: string;
  durationMs?: number;
  toolCall?: ToolCallStep;
  file?: StudioFile;
  references?: ReferenceItem[];
  error?: string;
  model?: string;
  /** done: the tokens of an online model */
  used?: TokensUsed;
  took?: string;
}

/** An installed Ollama model, as listed by /api/models. */
export interface ModelProvider {
  id: "claude" | "openai" | "xai";
  name: string;
  company: string;
  /** Page where a key is made. */
  keyPage: string;
  hint: string;
  variable: string;
  key: "saved" | "env" | null;
  error: string;
}

export interface LocalModel {
  name: string;
  label: string;
  size: number;
  family: string;
  parameterSize: string;
  quantization: string;
  tools: boolean | null;
  thinking: boolean | null;
  vision: boolean | null;
  isDefault: boolean;
  /** Used through an API; absent for a model of this computer. */
  provider?: ModelProvider["id"];
  older?: { year: number; newer: string };
}
