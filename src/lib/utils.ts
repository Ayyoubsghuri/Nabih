import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(ms?: number): string {
  if (!ms || ms < 0) return "";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function formatTimestamp(ts: number): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(ts));
}

export function formatRelativeDate(ts: number): string {
  const now = new Date();
  const date = new Date(ts);
  const diffDays = Math.floor(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) /
      86_400_000
  );
  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Yesterday";
  if (diffDays < 7) return "Previous 7 days";
  return "Earlier";
}

export function uid(prefix = "id"): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function deriveConversationTitle(text: string, hasAttachments = false): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) {
    return hasAttachments ? "Media analysis" : "New conversation";
  }
  return cleaned.length > 52 ? `${cleaned.slice(0, 52).trim()}…` : cleaned;
}

export function fileToBase64(file: File): Promise<{ data: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = dataUrl.indexOf(",");
      resolve({
        data: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
        dataUrl,
      });
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export function detectAttachmentKind(
  mimeType: string,
  fileName: string
): "image" | "video" | "audio" | "document" {
  const mime = mimeType.toLowerCase();
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) {
    return "image";
  }
  // Audio first: a voice note is "audio/webm", and .webm is also a video extension.
  if (mime.startsWith("audio/") || ["mp3", "wav", "ogg", "oga", "opus", "m4a", "aac", "flac", "wma", "amr"].includes(ext)) {
    return "audio";
  }
  if (mime.startsWith("video/") || ["mp4", "webm", "mov", "mpeg", "mkv", "avi", "3gp"].includes(ext)) {
    return "video";
  }
  return "document";
}
