import { useEffect, useRef } from "react";
import { about } from "@/src/lib/about";
import { filesOf } from "@/src/lib/madeFiles";
import type { ChatMessage, Conversation } from "@/src/types/chat";

/** Where a work is: its steps one after the other, and the plan when it made one. */
function trail(m: ChatMessage, live: boolean) {
  const calls = m.toolCalls ?? [], plan = calls.filter((t) => t.name === "show_plan").at(-1)?.arguments?.steps;
  return {
    steps: calls.filter((t) => t.name !== "show_plan").slice(-60).map((t) => ({ text: t.displayName, about: about(t.arguments), state: t.status === "error" ? "error" : t.status === "running" && live ? "doing" : "done", ...(t.status === "running" && live && t.progress ? { at: t.progress } : {}) })),
    plan: Array.isArray(plan) ? plan.map((s: any) => ({ text: String(s?.text ?? s?.step ?? s?.content ?? s ?? ""), state: String(s?.state ?? s?.status ?? "todo") })) : [],
  };
}
const brief = (c: Conversation, live: boolean) => ({
  id: c.id, title: c.title, at: c.updatedAt,
  messages: c.messages.map((m) => {
    if (m.role === "user") return { role: m.role, text: m.content, sent: m.attachments?.map((a) => a.name) };
    const working = live && m.status === "streaming", step = working ? m.toolCalls?.filter((t) => t.status === "running").at(-1) : undefined;
    return {
      role: m.role, text: [m.content, m.error].filter(Boolean).join("\n\n"), files: [...new Set((m.toolCalls ?? []).flatMap((t) => filesOf(t.result)))],
      state: working ? "working" : m.status === "error" ? "error" : m.status === "stopped" ? "stopped" : "done", doing: step?.progress || step?.displayName || (working ? (m.content ? "Writing the answer" : m.reasoning?.at(-1)?.status === "thinking" ? "Thinking" : "Getting ready") : ""),
      ...trail(m, working), since: m.createdAt,
    };
  }),
});

/** The conversations of this window, shown on the phone of the user while one is connected. `answered`: a question was answered there. `followed`: the one at the end of an answer. */
export function usePhoneChats(list: Conversation[], live: boolean, answered: (id: string) => void, followed: (id: string, ok: boolean) => void) {
  const now = useRef({ list, live, answered, followed });
  now.current = { list, live, answered, followed };
  const on = useRef(false), sent = useRef(new Map<string, Conversation>()), wasLive = useRef(false), timer = useRef(0);
  const push = async () => {
    timer.current = 0;
    if (!on.current) return;
    const { list, live } = now.current, had = sent.current;
    // The end of an answer changes its state, also when no word came.
    const chats = list.filter((c) => had.get(c.id) !== c || (wasLive.current !== live && c.messages.at(-1)?.status === "streaming"));
    if (!chats.length && had.size === list.length) return void (wasLive.current = live);
    const r = await fetch("/api/phone/chats", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: list.map((c) => c.id), chats: chats.map((c) => brief(c, live)) }) }).then((x) => x.json()).catch(() => null);
    if (r?.on) (sent.current = new Map(list.map((c) => [c.id, c]))), (wasLive.current = live);
    else if (r) (on.current = false), sent.current.clear();
  };
  const soon = () => { timer.current ||= window.setTimeout(() => void push(), 700); };
  useEffect(() => { if (on.current) soon(); }, [list, live]);
  useEffect(() => {
    const news = new EventSource("/api/phone/news");
    news.onmessage = (m) => {
      const e = JSON.parse(m.data);
      if (e.type === "phone_ready") (on.current = true), sent.current.clear(), soon();
      else if (e.type === "phone_answer") now.current.answered(String(e.id));
      else if (e.type === "phone_follow") now.current.followed(String(e.id), e.ok === true);
    };
    return () => news.close();
  }, []);
}
