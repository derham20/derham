import { useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { User } from "@/actions/auth";
import type { Message } from "@/components/ai-chat/types";

/**
 * Saved AI chats. The backend doesn't store conversations yet (GitHub
 * issue #24), so they live in this browser, one key per
 * user. When the endpoints ship, only this file changes.
 */

export interface ChatThread {
  id: string;
  title: string;
  contractId?: string;
  updatedAt: number;
  messages: Message[];
}

const KEY_PREFIX = "derham:chat-threads:";
/** Keeps localStorage bounded; the oldest chats drop off first. */
const MAX_THREADS = 30;
const EMPTY: ChatThread[] = [];

const cache = new Map<string, ChatThread[]>();
const listeners = new Set<() => void>();

function read(userId: string): ChatThread[] {
  let threads = cache.get(userId);
  if (!threads) {
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem(KEY_PREFIX + userId) ?? "[]");
      threads = Array.isArray(parsed) ? (parsed as ChatThread[]) : EMPTY;
    } catch {
      threads = EMPTY;
    }
    cache.set(userId, threads);
  }
  return threads;
}

function write(userId: string, threads: ChatThread[]) {
  const next = [...threads].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_THREADS);
  cache.set(userId, next);
  try {
    localStorage.setItem(KEY_PREFIX + userId, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the chat still works, it just isn't kept.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Wipes every user's saved chats in this browser (on logout). */
export function clearChatThreads() {
  cache.clear();
  Object.keys(localStorage)
    .filter((key) => key.startsWith(KEY_PREFIX))
    .forEach((key) => localStorage.removeItem(key));
  listeners.forEach((listener) => listener());
}

export function useChatThreads() {
  // The (app) route loads the current user before any page renders.
  const userId = useQueryClient().getQueryData<User>(["auth", "me"])?.id ?? "";
  const threads = useSyncExternalStore(subscribe, () => (userId ? read(userId) : EMPTY));

  return {
    threads,
    /** Adds or updates a thread; a name the user gave it is kept. */
    saveThread: (thread: ChatThread) => {
      const existing = read(userId).find((t) => t.id === thread.id);
      const saved = existing ? { ...thread, title: existing.title } : thread;
      write(userId, [saved, ...read(userId).filter((t) => t.id !== thread.id)]);
    },
    renameThread: (id: string, title: string) =>
      write(userId, read(userId).map((t) => (t.id === id ? { ...t, title } : t))),
    deleteThread: (id: string) => write(userId, read(userId).filter((t) => t.id !== id)),
  };
}
