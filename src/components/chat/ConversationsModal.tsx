import { useMemo, useState } from "react";
import {
  MessageSquare,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { Conversation } from "@/src/types/chat";
import { cn, formatRelativeDate, formatTimestamp } from "@/src/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/src/components/ui/dialog";
import { BrandMark } from "@/src/components/brand/Brand";
import { Button } from "@/src/components/ui/button";

interface ConversationsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDelete: (id: string) => void;
  onOpenSettings: () => void;
}

const GROUP_ORDER = ["Today", "Yesterday", "Previous 7 days", "Earlier"];

export function ConversationsModal({
  open,
  onOpenChange,
  conversations,
  activeId,
  onSelect,
  onNewChat,
  onDelete,
  onOpenSettings,
}: ConversationsModalProps) {
  const [query, setQuery] = useState("");

  const grouped = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    const filtered = trimmed
      ? conversations.filter((c) => {
          if (c.title.toLowerCase().includes(trimmed)) return true;
          return c.messages.some((m) =>
            m.content.toLowerCase().includes(trimmed)
          );
        })
      : conversations;

    const map = new Map<string, Conversation[]>();
    for (const conv of filtered) {
      const group = formatRelativeDate(conv.updatedAt);
      const list = map.get(group) ?? [];
      list.push(conv);
      map.set(group, list);
    }

    return GROUP_ORDER.filter((g) => map.has(g)).map((g) => ({
      label: g,
      items: (map.get(g) ?? []).sort((a, b) => b.updatedAt - a.updatedAt),
    }));
  }, [conversations, query]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-lg overflow-hidden rounded-2xl border border-border-strong bg-surface p-0 shadow-2xl"
        hideClose
      >
        <div className="sr-only">
          <DialogTitle>Conversations</DialogTitle>
          <DialogDescription>
            Search, switch between, create, or delete saved conversations.
          </DialogDescription>
        </div>

        {/* Top header with brand + search + New button */}
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5">
          <div className="flex items-center gap-2 font-display text-sm font-semibold text-foreground">
            <BrandMark className="h-[18px] w-[18px]" />
            <span>Conversations</span>
            <span className="font-mono text-xs font-normal text-subtle-foreground tabular-nums">
              {conversations.length}
            </span>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              onOpenChange(false);
              onNewChat();
            }}
            className="h-8 gap-1.5 px-2.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New chat</span>
          </Button>
        </div>

        {/* Search bar */}
        <div className="border-b border-border px-4 py-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-subtle-foreground" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search chats or message text…"
              autoFocus
              className="h-9 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-[13px] text-foreground placeholder:text-subtle-foreground focus:border-border-strong focus:outline-none focus:ring-2 focus:ring-ring/20"
              aria-label="Search conversations"
            />
          </div>
        </div>

        {/* Scrollable grouped list */}
        <div className="relay-scroll max-h-[380px] overflow-y-auto px-3 py-3">
          {grouped.length === 0 ? (
            <div className="py-12 text-center">
              <MessageSquare className="mx-auto mb-2 h-5 w-5 text-subtle-foreground/60" />
              <p className="text-xs text-subtle-foreground">
                {query
                  ? "No matching conversations."
                  : "No saved conversations yet."}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {grouped.map((group) => (
                <div key={group.label}>
                  <p className="mb-1.5 px-2.5 text-[11px] font-medium text-subtle-foreground">
                    {group.label}
                  </p>
                  <div className="space-y-1">
                    {group.items.map((conv) => {
                      const active = conv.id === activeId;
                      return (
                        <div
                          key={conv.id}
                          className={cn(
                            "group flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-colors",
                            active
                              ? "border-border-strong bg-surface-muted text-foreground"
                              : "border-transparent text-muted-foreground hover:border-border hover:bg-surface-hover/50 hover:text-foreground"
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelect(conv.id);
                              onOpenChange(false);
                            }}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <p className="truncate font-display text-[13px] font-semibold text-foreground">
                              {conv.title}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-subtle-foreground tabular-nums">
                              <span>
                                {conv.messages.length}{" "}
                                {conv.messages.length === 1 ? "message" : "messages"}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">
                                {formatTimestamp(conv.updatedAt)}
                              </span>
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDelete(conv.id);
                            }}
                            className="rounded-md p-1.5 text-subtle-foreground opacity-0 transition-opacity hover:bg-surface-hover hover:text-danger focus-visible:opacity-100 group-hover:opacity-100 cursor-pointer"
                            aria-label={`Delete ${conv.title}`}
                            title="Delete conversation"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Clean footer */}
        <div className="flex items-center justify-between gap-2 border-t border-border bg-surface-elevated px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-border bg-surface">
              <BrandMark className="h-4 w-4" />
            </span>
            <span className="truncate text-xs text-muted-foreground">
              Workspace · Saved locally
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden font-mono text-[10.5px] text-subtle-foreground sm:inline">
              Esc to close
            </span>
            <button
              type="button"
              onClick={() => {
                onOpenChange(false);
                onOpenSettings();
              }}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-muted cursor-pointer"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>Customize</span>
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
