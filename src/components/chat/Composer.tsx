import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Layers,
  Mic,
  Plus,
  Square,
} from "lucide-react";
import {
  ChatAttachment,
  LocalModel,
  ModelProvider,
  Effort,
  ThinkingLevel,
  WorkspaceSettings,
} from "@/src/types/chat";
import {
  cn,
  detectAttachmentKind,
  fileToBase64,
  uid,
} from "@/src/lib/utils";
import { EFFORTS } from "@/src/lib/effort";
import { ModeMenu } from "./ModeMenu";
import { fileToPcm16k } from "@/src/lib/audio";
import { explainMic, followLevel, listMics, openMic, saveMic, savedMic, type MicProblem } from "@/src/lib/mic";
import { GgufDialog, openGguf } from "./GgufDialog";
import { MODELS_CHANGED, ModelsDialog, openModels } from "./ModelsDialog";
import { AttachmentPreview } from "./AttachmentPreview";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/src/components/ui/tooltip";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  attachments: ChatAttachment[];
  onAddAttachments: (items: ChatAttachment[]) => void;
  onRemoveAttachment: (id: string) => void;
  onSubmit: () => void;
  onStop: () => void;
  isStreaming: boolean;
  settings: WorkspaceSettings;
  onUpdateSettings: (patch: Partial<WorkspaceSettings>) => void;
  /** The user speaks (how to stop), how loud, or has finished (null). */
  onTalk: () => void;
  onVoice?: (v: { cancel: () => void; done: () => void; startedAt: number } | number | null) => void;
}

const MAX_FILE_BYTES = 20 * 1024 * 1024;
/** Recordings of meetings, lessons, interviews. */
const MAX_SOUND_BYTES = 200 * 1024 * 1024;
/** A bigger sound is sent once, by itself: the messages only name it. */
const IN_MESSAGE_BYTES = 25e6;

const THINKING_LEVELS: Array<{
  value: ThinkingLevel;
  label: string;
  description: string;
}> = [
  { value: "low", label: "Low", description: "Fastest answers for simple questions" },
  { value: "medium", label: "Medium", description: "Balanced depth and speed" },
  { value: "high", label: "High", description: "Deep multi-step planning" },
];

const gb = (n: number) => (n ? `${(n / 1024 ** 3).toFixed(n > 10 * 1024 ** 3 ? 0 : 1)} GB` : "");
const ADD_GGUF = "__add_gguf__";
const ADD_KEY = "__add_key__";
const isApi = (name: string) => /^(claude|openai|xai):/.test(name);
const bareName = (n: string) => n.replace(/:latest$/, "");

/** The models of this computer and of the API keys (refreshed when the menu opens). */
function useModels() {
  const [providers, setProviders] = useState<ModelProvider[]>([]);
  const [models, setModels] = useState<LocalModel[]>([]);
  const [defaultModel, setDefaultModel] = useState("");
  const refresh = React.useCallback(() => {
    fetch("/api/models")
      .then((r) => r.json())
      .then((d) => {
        setModels(Array.isArray(d?.models) ? d.models : []);
        setProviders(Array.isArray(d?.providers) ? d.providers : []);
        setDefaultModel(typeof d?.default === "string" ? d.default : "");
      })
      .catch(() => setModels([]));
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener(MODELS_CHANGED, refresh);
    return () => window.removeEventListener(MODELS_CHANGED, refresh);
  }, [refresh]);
  return { models, providers, refresh, defaultModel };
}

function modelLabel(name: string, models: LocalModel[]) {
  const m = models.find((x) => x.name === name || bareName(x.name) === bareName(name));
  if (m) return m.label;
  return bareName(isApi(name) ? name.replace(/^\w+:/, "") : name);
}

export function Composer({
  value,
  onChange,
  attachments,
  onAddAttachments,
  onRemoveAttachment,
  onSubmit,
  onStop,
  isStreaming,
  settings,
  onUpdateSettings,
  onVoice,
  onTalk,
}: ComposerProps) {
  const { models, providers, refresh: refreshModels, defaultModel } = useModels();
  const currentModel = settings.model || defaultModel;
  const useNew = React.useCallback((model: string) => {
    refreshModels();
    onUpdateSettings({ model });
  }, [refreshModels, onUpdateSettings]);
  const current = models.find((m) => m.name === currentModel || bareName(m.name) === bareName(currentModel));
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [micProblem, setMicProblem] = useState<MicProblem | null>(null);
  const [mics, setMics] = useState<Array<{ id: string; label: string }>>([]);
  const [mic, setMic] = useState(savedMic);
  const droppedRef = useRef<MediaRecorder | null>(null);
  const startingRef = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [value]);

  useEffect(() => {
    if (!isRecording) {
      setRecordSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3500);
  };

  const processFiles = async (fileList: FileList | File[]) => {
    // The PDF reader gets ready while the question is written.
    if ([...fileList].some((f) => /\.pdf$/i.test(f.name))) void fetch("/api/docling", { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"action":"warm"}' }).catch(() => {});
    let files = Array.from(fileList);
    // A model is not a document: it goes to the list of models.
    const model = files.find((f) => /\.gguf$/i.test(f.name) && !/mmproj/i.test(f.name)) ?? files.find((f) => /\.gguf$/i.test(f.name));
    if (model) {
      openGguf(window.nabihDesktop?.pathOf?.(model) ?? "");
      files = files.filter((f) => !/\.gguf$/i.test(f.name));
    }
    if (files.length === 0) return;

    const results: ChatAttachment[] = [];
    for (const file of files) {
      const sound = ["audio", "video"].includes(detectAttachmentKind(file.type || "application/octet-stream", file.name));
      // Sent beside the message, as it is on the disk.
      const big = /\.(zip|rar|7z|tar|t?gz|t?xz|iso|cab|pdf|docx|pptx|xlsx)$/i.test(file.name);
      if (file.size > (sound || big ? MAX_SOUND_BYTES : MAX_FILE_BYTES)) {
        showNotice(`${file.name} exceeds the ${sound || big ? 200 : 20} MB upload limit.`);
        continue;
      }
      try {
        const mimeType = file.type || "application/octet-stream";
        if ((sound && file.size >= IN_MESSAGE_BYTES) || (big && file.size > MAX_FILE_BYTES)) {
          showNotice(`Adding ${file.name}…`);
          const r = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
          const { saved, error } = await r.json();
          if (!saved) throw new Error(error);
          results.push({ id: uid("att"), name: saved, kind: detectAttachmentKind(mimeType, file.name), mimeType, size: file.size, data: "", saved, previewUrl: URL.createObjectURL(file) });
          continue;
        }
        const { data, dataUrl } = await fileToBase64(file);
        const kind = detectAttachmentKind(mimeType, file.name);
        // Voice notes and audio / video files are decoded here for the speech-to-text.
        // A big file, a long one or an unusual format goes without it: the server reads the sound itself.
        const pcm = sound ? await fileToPcm16k(file) : null;
        results.push({
          id: uid("att"),
          name: file.name,
          kind,
          mimeType,
          size: file.size,
          data,
          previewUrl: dataUrl,
          ...(pcm ? { pcm } : {}),
        });
      } catch {
        showNotice(`Could not read ${file.name}.`);
      }
    }

    if (results.length > 0) {
      onAddAttachments(results);
    }
  };

  const chooseMic = (id: string) => {
    saveMic(id);
    setMic(id);
    setMicProblem(null);
    // Start again with the new one.
    if (recorderRef.current?.state === "recording") {
      droppedRef.current = recorderRef.current;
      recorderRef.current.stop();
      setIsRecording(false);
    }
    void startRecording();
  };

  const handleToggleRecording = async () => {
    if (isRecording && recorderRef.current) {
      recorderRef.current.stop();
      setIsRecording(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMicProblem({ text: "This browser cannot record here: open Nabih on this computer (localhost) or use the desktop app." });
      return;
    }
    await startRecording();
  };

  const startRecording = async () => {
    if (startingRef.current) return;
    startingRef.current = true;
    setMicProblem(null);
    try {
      const stream = await openMic();
      void listMics().then(setMics);
      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      const chunks: Blob[] = [];
      // The level is shown while speaking; a microphone that gives nothing is reported at once.
      const started = Date.now();
      let loudest = 0;
      const stopLevel = followLevel(stream, (peak) => {
        loudest = Math.max(loudest, peak);
        setLevel(peak);
        onVoice?.(peak);
        if (loudest >= 0.004) setMicProblem((p) => (p ? null : p));
        else if (Date.now() - started > 3000)
          setMicProblem((p) => p ?? { text: "No sound comes from this microphone. Check that it is not muted, or choose another one.", settings: Boolean(window.nabihDesktop?.mic) });
      });
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        stopLevel();
        setLevel(0);
        onVoice?.(null);
        stream.getTracks().forEach((track) => track.stop());
        if (droppedRef.current === recorder) return;
        const mimeType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size > 0) {
          const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : "webm";
          const file = new File(
            [blob],
            `voice-note-${new Date().toISOString().slice(11, 19).replace(/:/g, "-")}.${ext}`,
            { type: mimeType.split(";")[0] }
          );
          await processFiles([file]);
        }
      };

      recorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      const end = (keep: boolean) => {
        if (!keep) droppedRef.current = recorder;
        if (recorder.state !== "inactive") recorder.stop();
        setIsRecording(false);
      };
      onVoice?.({ cancel: () => end(false), done: () => end(true), startedAt: started });
    } catch (e) {
      setMicProblem(await explainMic(e));
    } finally {
      startingRef.current = false;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isStreaming && (value.trim() || attachments.length > 0)) {
        onSubmit();
      }
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      void processFiles(e.dataTransfer.files);
    }
  };

  const canSend = (value.trim().length > 0 || attachments.length > 0) && !isStreaming;

  const formatTimer = (total: number) => {
    const mins = Math.floor(total / 60);
    const secs = total % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  return (
    <div className="w-full">
      {notice && (
        <p className="mb-2 text-center text-xs font-medium text-danger" role="alert">
          {notice}
        </p>
      )}
      {micProblem && (
        <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-foreground" role="alert">
          <span className="min-w-[180px] flex-1">{micProblem.text}</span>
          {mics.length > 1 && (
            <select value={mics.some((m) => m.id === mic) ? mic : mics[0].id} onChange={(e) => chooseMic(e.target.value)} aria-label="Microphone" className="h-7 max-w-[200px] rounded-md border border-border bg-background px-1.5">
              {mics.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          )}
          {micProblem.settings && window.nabihDesktop?.mic && (
            <button type="button" onClick={() => window.nabihDesktop?.mic?.openSettings()} className="h-7 rounded-md bg-foreground px-2.5 font-medium text-background cursor-pointer">
              Open microphone settings
            </button>
          )}
          <button type="button" onClick={() => setMicProblem(null)} className="h-7 rounded-md px-2 text-subtle-foreground hover:text-foreground cursor-pointer">
            Close
          </button>
        </div>
      )}

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={cn(
          "night composer @container flex min-h-[124px] flex-col justify-between rounded-[26px] transition-[border-color,box-shadow] duration-200",
          isDragging
            ? "border-white/60! ring-4 ring-white/20"
            : ""
        )}
      >
        {attachments.length > 0 && (
          <div className="border-b border-border px-3.5 pt-3.5 pb-2.5">
            <AttachmentPreview
              attachments={attachments}
              onRemove={onRemoveAttachment}
              editable
            />
          </div>
        )}

        <div className="px-[18px] pt-4 pb-1">
          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            rows={1}
            placeholder={
              isDragging
                ? "Déposez vos fichiers Excel, CSV, Word ou PDF… / ضع ملفاتك هنا"
                : settings.mode === "goal"
                ? "Your list, one thing on each line (Shift+Enter)"
                : settings.mode === "night"
                ? "One long task: say what must be there at the end"
                : "اسأل Nabih… / Posez votre question ou joignez un fichier Excel, Word, PDF"
            }
            dir="auto"
            className="max-h-[160px] min-h-[26px] w-full resize-none bg-transparent text-[14.5px] leading-relaxed text-foreground placeholder:text-subtle-foreground focus:outline-none"
            aria-label="Message input"
          />
        </div>

        {/* Exact reference bottom utility bar */}
        <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-2">
          <div className="flex min-w-0 items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="audio/*,video/*,.mp3,.wav,.m4a,.ogg,.opus,.flac,.aac,.wma,.amr,.mp4,.mov,.mkv,.webm,.gguf,.xlsx,.xls,.xlsm,.ods,.csv,.tsv,.docx,.pdf,.txt,.md,.json,.geojson,.topojson,.kml,.kmz,.gpx,.shp,.gpkg,.zip,.rar,.7z,.tar,.gz,.tgz,.xz,.iso,.cab,.docm,.pptx,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  void processFiles(e.target.files);
                }
                e.target.value = "";
              }}
            />

            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-muted text-foreground transition-colors hover:bg-surface-hover cursor-pointer"
                  aria-label="Attach files"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Joindre un fichier (Excel, CSV, Word, PDF)</TooltipContent>
            </Tooltip>

            <ModeMenu settings={settings} online={isApi(currentModel)} busy={isStreaming} onUpdate={onUpdateSettings} onTalk={onTalk} />
            <GgufDialog onReady={useNew} />
            <ModelsDialog onModel={useNew} />
            <Select
              value={currentModel}
              onOpenChange={(open) => open && refreshModels()}
              onValueChange={(val) => (val === ADD_GGUF ? openGguf() : val === ADD_KEY ? openModels() : val && onUpdateSettings({ model: val }))}
            >
              <SelectTrigger aria-label="Model" title={currentModel || "Choose a model"} className="h-9 min-w-0 shrink rounded-full bg-surface-muted px-3 text-foreground hover:bg-surface-hover [&>span]:truncate">
                <SelectValue placeholder="Choose a model">{currentModel ? modelLabel(currentModel, models) : "Choose a model"}</SelectValue>
              </SelectTrigger>
              <SelectContent side="top" align="start" className="w-[300px]">
                {currentModel && !current && (
                  <SelectItem value={currentModel}>
                    <span className="font-display text-[12.5px] font-semibold text-foreground">{modelLabel(currentModel, models)}</span>
                    <span className="ml-1.5 text-[11px] text-subtle-foreground">
                      {!isApi(currentModel) ? "not installed" : providers.find((p) => currentModel.startsWith(`${p.id}:`))?.key ? "" : "needs an API key"}
                    </span>
                  </SelectItem>
                )}
                {[{ id: undefined, title: "On this computer (Ollama)" }, ...providers.filter((p) => p.key).map((p) => ({ id: p.id, title: `${p.name} (API)` }))].map((group) => {
                  const mine = models.filter((m) => m.provider === group.id);
                  return (
                    <SelectGroup key={group.title}>
                      <SelectLabel>{group.title}</SelectLabel>
                      {mine.map((m) => (
                        <SelectItem key={m.name} value={m.name}>
                          <div className="flex flex-col gap-0.5">
                            <span className="font-display text-[12.5px] font-semibold text-foreground">
                              {m.label}
                              {m.isDefault && <span className="ml-1.5 text-[10.5px] font-medium text-accent-text">default</span>}
                            </span>
                            {m.older && <span className="text-[11px] font-normal text-subtle-foreground">older model ({m.older.year}), {m.older.newer} does better</span>}
                            {!m.provider && (
                              <span className="text-[11px] font-normal text-subtle-foreground">
                                {[m.family, m.parameterSize, gb(m.size)].filter(Boolean).join(" · ")}
                                {m.tools === false && " · no tools"}
                                {m.thinking && " · thinking"}
                                {m.vision && " · vision"}
                              </span>
                            )}
                          </div>
                        </SelectItem>
                      ))}
                      {!mine.length && (
                        <div className="px-2 py-1.5 text-[11px] text-subtle-foreground">
                          {group.id ? "No list: write the name of a model in “API keys”." : "No model found. Ollama is free: ollama.com"}
                        </div>
                      )}
                    </SelectGroup>
                  );
                })}
                <SelectItem value={ADD_KEY} className="mt-1 border-t border-border">
                  <span className="text-[12.5px] font-medium text-accent-text">Claude, ChatGPT, Grok: API keys…</span>
                </SelectItem>
                <SelectItem value={ADD_GGUF}>
                  <span className="text-[12.5px] font-medium text-accent-text">Add a GGUF model…</span>
                </SelectItem>
              </SelectContent>
            </Select>

            {/* A long task shows its limits in this place. */}
            {settings.mode !== "night" && <Select
              value={settings.thinkingLevel}
              onValueChange={(val) =>
                onUpdateSettings({
                  thinkingLevel: val as ThinkingLevel,
                })
              }
            >
              <SelectTrigger aria-label="Reasoning depth" className="h-9 shrink-0 rounded-full px-2 [&>svg]:hidden" disabled={current?.thinking === false}>
                <SelectValue>
                  {current?.thinking === false
                    ? "No thinking"
                    : THINKING_LEVELS.find((l) => l.value === settings.thinkingLevel)?.label ?? "Medium"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent side="top" align="start" className="w-[240px]">
                <SelectGroup>
                  <SelectLabel>Reasoning depth</SelectLabel>
                  {THINKING_LEVELS.map((lvl) => (
                    <SelectItem key={lvl.value} value={lvl.value}>
                      <div className="flex flex-col gap-0.5">
                        <span className="font-display text-[12.5px] font-semibold text-foreground">
                          {lvl.label}
                        </span>
                        <span className="text-[11px] font-normal text-subtle-foreground">
                          {lvl.description}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>}

            {settings.mode !== "night" && <Select value={settings.effort} onValueChange={(val) => onUpdateSettings({ effort: val as Effort })}>
              <SelectTrigger aria-label="Effort" title="Effort: how much work goes into it" className={cn("h-9 shrink-0 gap-1 rounded-full px-2 [&>svg:last-child]:hidden", settings.effort === "max" && "border-transparent bg-white/90 text-[#111]")}>
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <SelectValue>
                  <span className="hidden @min-[410px]:inline">Effort: </span>{EFFORTS.find((e) => e.value === settings.effort)?.label ?? "Medium"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent side="top" align="start" className="w-[260px]">
                <SelectGroup>
                  <SelectLabel>Effort</SelectLabel>
                  {EFFORTS.map((e) => (
                    <SelectItem key={e.value} value={e.value}>
                      <div className="flex flex-col gap-0.5">
                        <span className="font-display text-[12.5px] font-semibold text-foreground">{e.label}</span>
                        <span className="whitespace-normal text-[11px] font-normal text-subtle-foreground">{e.description}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {(isRecording || canSend || isStreaming) && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => void handleToggleRecording()}
                    className={cn(
                      "inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-full px-2 text-[11px] font-medium transition-colors cursor-pointer",
                      isRecording ? "bg-danger/15 text-danger" : "text-muted-foreground hover:bg-surface-muted hover:text-foreground"
                    )}
                    aria-label={isRecording ? "Stop recording" : "Record audio clip"}
                  >
                    {isRecording ? (
                      <>
                        <Square className="h-2.5 w-2.5 fill-current" />
                        <span className="font-mono tabular-nums">{formatTimer(recordSeconds)}</span>
                        <span className="flex h-3.5 items-center gap-[2px]" aria-hidden="true">
                          {[0.5, 0.8, 1, 0.7].map((k, i) => (
                            <span key={i} className="w-[2px] rounded-full bg-current transition-[height] duration-75" style={{ height: `${Math.max(15, Math.min(100, Math.sqrt(level) * 130 * k))}%` }} />
                          ))}
                        </span>
                      </>
                    ) : (
                      <Mic className="h-4 w-4" />
                    )}
                  </button>
                </TooltipTrigger>
                <TooltipContent>{isRecording ? "Stop & attach voice clip" : "Record audio clip"}</TooltipContent>
              </Tooltip>
            )}

            {isStreaming ? (
              <button type="button" onClick={onStop} className="fire-button inline-flex h-10 w-10 items-center justify-center rounded-full cursor-pointer" aria-label="Stop generating">
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : canSend ? (
              <button type="button" onClick={onSubmit} className="fire-button inline-flex h-10 w-10 items-center justify-center rounded-full cursor-pointer" aria-label="Send message">
                <ArrowUp className="h-[18px] w-[18px]" />
              </button>
            ) : (
              !isRecording && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button type="button" onClick={() => void handleToggleRecording()} className="fire-button inline-flex h-10 w-10 items-center justify-center rounded-full cursor-pointer" aria-label="Record audio clip">
                      <Mic className="h-[18px] w-[18px]" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Record audio clip</TooltipContent>
                </Tooltip>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
