import type { Conversation } from "@/src/types/chat";

export interface MadeFile { path: string; name: string; at: number }

/** The files a tool gives back. */
export const filesOf = (r: unknown) => { const f = (r as { files?: unknown } | undefined)?.files; return Array.isArray(f) ? f.map(String) : []; };

/** The conversations without these files: they were deleted. A file made again under the same name comes back by itself. */
export function withoutFiles(list: Conversation[], paths: string[]): Conversation[] {
  const gone = new Set(paths);
  const has = (r: unknown) => filesOf(r).some((f) => gone.has(f.replace(/\\/g, "/")));
  return list.map((c) => !c.messages.some((m) => m.toolCalls?.some((t) => has(t.result))) ? c : {
    ...c, messages: c.messages.map((m) => !m.toolCalls?.some((t) => has(t.result)) ? m : {
      ...m, toolCalls: m.toolCalls.map((t) => !has(t.result) ? t : { ...t, result: { ...(t.result as object), files: filesOf(t.result).filter((f) => !gone.has(f.replace(/\\/g, "/"))) } as typeof t.result }),
    }),
  });
}

/** The files of the panel, each with its conversation: those kept by an older version get the one that speaks of them. */
export function withConversation<T extends { name: string; conv?: string }>(files: T[], list: Conversation[]): T[] {
  if (files.every((f) => f.conv)) return files;
  const said = list.map((c) => ({ id: c.id, text: JSON.stringify(c.messages.map((m) => [m.content, m.attachments?.map((a) => a.name), m.toolCalls?.map((t) => t.result)])) }));
  return files.map((f) => (f.conv ? f : { ...f, conv: said.find((c) => c.text.includes(JSON.stringify(f.name).slice(1, -1)))?.id ?? "none" }));
}

/** The files made in the conversations, the last one first, each one once. */
export function madeFiles(list: Conversation[]): MadeFile[] {
  const last = new Map<string, number>();
  for (const c of list)
    for (const m of c.messages)
      for (const t of m.toolCalls ?? [])
        for (const f of filesOf(t.result)) {
          const path = f.replace(/\\/g, "/"), at = m.createdAt || c.updatedAt;
          if (at > (last.get(path) ?? 0)) last.set(path, at);
        }
  return [...last].map(([path, at]) => ({ path, name: path.split("/").pop()!, at })).sort((a, b) => b.at - a.at);
}
