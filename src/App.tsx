"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { clearAppData, loadAppData, saveAppData } from "./db";
import { createChat, createDefaultData, makeAutomaticTitle, makeId, normalizeAppData } from "./data";
import { getModel, normalizeEffort } from "./models";
import type { AppData, AppSettings, Chat, ChatMessage, League, ProviderId, ReasoningEffort, SourceLink } from "./types";
import { ChatView } from "./components/ChatView";
import { LeagueDialog } from "./components/LeagueDialog";
import { SettingsPage } from "./components/SettingsPage";
import { Sidebar } from "./components/Sidebar";
import { ConfirmDialog, Toast } from "./components/ui";

type ConfirmState = {
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  action: () => void | Promise<void>;
} | null;

type ToastState = { message: string; kind?: "success" | "error" } | null;

type StreamPayload = {
  type?: string;
  event?: string;
  delta?: string;
  text?: string;
  content?: string;
  title?: string;
  error?: string | { message?: string };
  message?: string;
  sources?: SourceLink[];
  citations?: SourceLink[];
  searchedWeb?: boolean;
  webSearched?: boolean;
};

function normalizeSources(value: unknown): SourceLink[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw): SourceLink[] => {
    if (!raw || typeof raw !== "object") return [];
    const item = raw as Record<string, unknown>;
    const url = String(item.url ?? item.href ?? "");
    if (!url) return [];
    return [{ title: String(item.title ?? item.name ?? url), url, snippet: item.snippet ? String(item.snippet) : undefined }];
  });
}

function parseError(value: StreamPayload["error"], fallback?: string) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && value.message) return String(value.message);
  return fallback || "The provider could not complete this request.";
}

function safeDownloadName() {
  return `the-front-office-backup-${new Date().toISOString().slice(0, 10)}.json`;
}

export default function App() {
  const [data, setData] = useState<AppData>(createDefaultData);
  const [hydrated, setHydrated] = useState(false);
  const [page, setPage] = useState<"chat" | "settings">("chat");
  const [leagueDialog, setLeagueDialog] = useState<{ open: boolean; league?: League }>({ open: false });
  const [confirm, setConfirm] = useState<ConfirmState>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [mobileSidebar, setMobileSidebar] = useState(false);
  const [streamingChatId, setStreamingChatId] = useState<string>();
  const abortRef = useRef<AbortController | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;

  useEffect(() => {
    let active = true;
    loadAppData()
      .then((saved) => {
        if (active && saved) setData(normalizeAppData(saved));
      })
      .catch(() => {
        if (active) setToast({ kind: "error", message: "Local storage is unavailable. Changes may not persist." });
      })
      .finally(() => active && setHydrated(true));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      void saveAppData(data).catch(() => setToast({ kind: "error", message: "Could not save your latest changes locally." }));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [data, hydrated]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const activeLeague = data.leagues.find((league) => league.id === data.activeLeagueId);
  const activeChat = data.chats.find((chat) => chat.id === data.activeChatId && chat.leagueId === data.activeLeagueId);

  const mutateChat = useCallback((chatId: string, updater: (chat: Chat) => Chat) => {
    setData((current) => ({ ...current, chats: current.chats.map((chat) => chat.id === chatId ? updater(chat) : chat) }));
  }, []);

  const showToast = (message: string, kind: "success" | "error" = "success") => setToast({ message, kind });

  const selectLeague = (leagueId: string) => {
    const chat = data.chats
      .filter((item) => item.leagueId === leagueId && !item.archived)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
    setData((current) => ({ ...current, activeLeagueId: leagueId, activeChatId: chat?.id }));
    setPage("chat");
  };

  const selectChat = (chatId: string) => {
    const selected = data.chats.find((chat) => chat.id === chatId);
    if (!selected) return;
    setData((current) => ({ ...current, activeLeagueId: selected.leagueId, activeChatId: selected.id }));
    setPage("chat");
  };

  const newChat = () => {
    if (!data.activeLeagueId) {
      setLeagueDialog({ open: true });
      return;
    }
    const chat = createChat(data.activeLeagueId, data.settings.defaultModelId, data.settings.defaultEffort);
    setData((current) => ({ ...current, chats: [chat, ...current.chats], activeChatId: chat.id }));
    setPage("chat");
  };

  const saveLeague = (league: League) => {
    setData((current) => {
      const exists = current.leagues.some((item) => item.id === league.id);
      return {
        ...current,
        leagues: exists ? current.leagues.map((item) => item.id === league.id ? league : item) : [...current.leagues, league],
        activeLeagueId: league.id,
        activeChatId: exists && current.activeLeagueId === league.id ? current.activeChatId : current.chats.find((chat) => chat.leagueId === league.id && !chat.archived)?.id,
      };
    });
    setLeagueDialog({ open: false });
    setPage("chat");
    showToast(activeLeague?.id === league.id ? "League settings saved." : "League workspace created.");
  };

  const requestDeleteLeague = (league: League) => {
    setLeagueDialog({ open: false });
    const linkedChats = data.chats.filter((chat) => chat.leagueId === league.id).length;
    setConfirm({
      title: `Delete ${league.name}?`,
      description: `This permanently removes the league, roster screenshot, and ${linkedChats} ${linkedChats === 1 ? "chat" : "chats"} from this browser. Export a backup first if you may need them later.`,
      confirmLabel: "Delete league",
      action: () => {
        setData((current) => {
          const leagues = current.leagues.filter((item) => item.id !== league.id);
          const nextLeagueId = leagues[0]?.id;
          return {
            ...current,
            leagues,
            chats: current.chats.filter((chat) => chat.leagueId !== league.id),
            activeLeagueId: nextLeagueId,
            activeChatId: current.chats.find((chat) => chat.leagueId === nextLeagueId && !chat.archived)?.id,
          };
        });
        showToast("League deleted.");
      },
    });
  };

  const toggleArchiveChat = (chat: Chat) => {
    const archived = !chat.archived;
    setData((current) => {
      const chats = current.chats.map((item) => item.id === chat.id ? { ...item, archived, updatedAt: new Date().toISOString() } : item);
      const replacement = archived && current.activeChatId === chat.id
        ? chats.find((item) => item.leagueId === chat.leagueId && !item.archived && item.id !== chat.id)?.id
        : current.activeChatId;
      return { ...current, chats, activeChatId: archived ? replacement : chat.id };
    });
    showToast(archived ? "Chat archived." : "Chat restored.");
  };

  const requestDeleteChat = (chat: Chat) => setConfirm({
    title: "Delete this chat?",
    description: `“${chat.title}” and its full message history will be permanently removed from this browser.`,
    confirmLabel: "Delete chat",
    action: () => {
      setData((current) => {
        const chats = current.chats.filter((item) => item.id !== chat.id);
        const replacement = current.activeChatId === chat.id
          ? chats.find((item) => item.leagueId === chat.leagueId && !item.archived)?.id
          : current.activeChatId;
        return { ...current, chats, activeChatId: replacement };
      });
      showToast("Chat deleted.");
    },
  });

  const updateSettings = (settings: AppSettings) => setData((current) => ({ ...current, settings }));

  const updateChatModel = (modelId: string) => {
    if (!activeChat) return;
    const model = getModel(modelId);
    mutateChat(activeChat.id, (chat) => ({ ...chat, selectedModelId: model.id, effort: normalizeEffort(model.id, chat.effort), updatedAt: new Date().toISOString() }));
  };

  const updateChatEffort = (effort: ReasoningEffort) => {
    if (!activeChat) return;
    mutateChat(activeChat.id, (chat) => ({ ...chat, effort: normalizeEffort(chat.selectedModelId, effort), updatedAt: new Date().toISOString() }));
  };

  const ensureActiveChat = (): Chat | undefined => {
    if (activeChat) return activeChat;
    if (!activeLeague) return undefined;
    const chat = createChat(activeLeague.id, data.settings.defaultModelId, data.settings.defaultEffort);
    setData((current) => ({ ...current, chats: [chat, ...current.chats], activeChatId: chat.id }));
    return chat;
  };

  const sendMessage = async (content: string) => {
    const league = activeLeague;
    const chat = ensureActiveChat();
    if (!league || !chat || streamingChatId) return;

    const model = getModel(chat.selectedModelId);
    const now = new Date().toISOString();
    const userMessage: ChatMessage = { id: makeId("message"), role: "user", content, createdAt: now };
    const assistantId = makeId("message");
    const assistantMessage: ChatMessage = {
      id: assistantId,
      role: "assistant",
      content: "",
      createdAt: now,
      modelId: model.id,
      modelName: model.displayName,
      provider: model.provider,
      effort: chat.effort,
      streaming: true,
      searchedWeb: false,
    };
    const priorMessages = chat.messages.filter((message) => !message.streaming && !message.error);
    const automaticTitle = chat.messages.length === 0 ? makeAutomaticTitle(content) : chat.title;
    const nextMessages = [...chat.messages, userMessage, assistantMessage];
    setData((current) => ({
      ...current,
      activeChatId: chat.id,
      chats: current.chats.map((item) => item.id === chat.id ? { ...item, title: automaticTitle, messages: nextMessages, updatedAt: now } : item),
    }));

    const controller = new AbortController();
    abortRef.current = controller;
    setStreamingChatId(chat.id);

    const patchAssistant = (patch: Partial<ChatMessage>) => {
      mutateChat(chat.id, (current) => ({
        ...current,
        messages: current.messages.map((message) => message.id === assistantId ? { ...message, ...patch } : message),
        updatedAt: new Date().toISOString(),
      }));
    };
    const appendAssistant = (delta: string) => {
      if (!delta) return;
      mutateChat(chat.id, (current) => ({
        ...current,
        messages: current.messages.map((message) => message.id === assistantId ? { ...message, content: `${message.content}${delta}` } : message),
        updatedAt: new Date().toISOString(),
      }));
    };

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        signal: controller.signal,
        body: JSON.stringify({
          chatId: chat.id,
          model: model.id,
          effort: chat.effort,
          systemPrompt: data.settings.systemPrompt,
          league: {
            id: league.id,
            name: league.name,
            teamName: league.teamName,
            teamCount: league.teamCount,
            scoring: league.scoring,
            leagueType: league.leagueType,
            format: league.format,
            specialInstructions: league.specialInstructions,
            season: league.seasonEnabled ? league.season : undefined,
            week: league.seasonEnabled ? league.week : undefined,
          },
          roster: league.roster?.confirmedAt ? {
            players: league.roster.players,
            rawText: league.roster.rawText,
            confirmedAt: league.roster.confirmedAt,
          } : undefined,
          messages: [...priorMessages, userMessage].map(({ role, content: messageContent }) => ({ role, content: messageContent })),
        }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as StreamPayload;
        throw new Error(parseError(payload.error, payload.message || `Request failed (${response.status}).`));
      }

      if (!response.body) {
        const payload = await response.json().catch(() => ({})) as StreamPayload;
        appendAssistant(payload.content || payload.text || payload.message || "");
        patchAssistant({ sources: normalizeSources(payload.sources ?? payload.citations), searchedWeb: payload.searchedWeb ?? payload.webSearched ?? true });
      } else {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let eventName = "message";
        const processEvent = (rawEvent: string) => {
          const lines = rawEvent.split(/\r?\n/);
          const dataLines: string[] = [];
          lines.forEach((line) => {
            if (line.startsWith("event:")) eventName = line.slice(6).trim();
            if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
          });
          const value = dataLines.join("\n");
          if (!value || value === "[DONE]") return;
          let payload: StreamPayload;
          try { payload = JSON.parse(value) as StreamPayload; } catch { payload = { delta: value }; }
          const type = payload.type || payload.event || eventName;
          if (type === "error" || payload.error) throw new Error(parseError(payload.error, payload.message));
          if (type === "title" && payload.title) mutateChat(chat.id, (current) => ({ ...current, title: payload.title || current.title }));
          if (type === "source") {
            const incoming = normalizeSources([payload]);
            if (incoming.length) {
              mutateChat(chat.id, (current) => ({
                ...current,
                messages: current.messages.map((message) => {
                  if (message.id !== assistantId) return message;
                  const sources = [...(message.sources ?? [])];
                  incoming.forEach((source) => {
                    if (!sources.some((item) => item.url === source.url)) sources.push(source);
                  });
                  return { ...message, sources };
                }),
              }));
            }
          }
          if (type === "sources" || payload.sources || payload.citations) patchAssistant({ sources: normalizeSources(payload.sources ?? payload.citations) });
          if (payload.searchedWeb !== undefined || payload.webSearched !== undefined) patchAssistant({ searchedWeb: payload.searchedWeb ?? payload.webSearched });
          if (type === "done") patchAssistant({ searchedWeb: true });
          const delta = type === "delta"
            ? (payload.delta ?? payload.text ?? payload.content)
            : type === "content" || type === "message"
              ? payload.content
              : undefined;
          if (delta) appendAssistant(delta);
        };

        while (true) {
          const { done, value } = await reader.read();
          buffer += decoder.decode(value, { stream: !done });
          const events = buffer.split(/\r?\n\r?\n/);
          buffer = events.pop() ?? "";
          for (const event of events) processEvent(event);
          if (done) break;
        }
        if (buffer.trim()) processEvent(buffer);
      }
      patchAssistant({ streaming: false });
    } catch (error) {
      if (controller.signal.aborted) {
        patchAssistant({ streaming: false });
      } else {
        const message = error instanceof Error ? error.message : "The provider could not complete this request.";
        mutateChat(chat.id, (current) => ({
          ...current,
          messages: current.messages.map((item) => item.id === assistantId ? {
            ...item,
            content: item.content || `I couldn't complete that request. ${message}`,
            streaming: false,
            error: true,
          } : item),
        }));
        showToast(message, "error");
      }
    } finally {
      abortRef.current = null;
      setStreamingChatId(undefined);
    }
  };

  const stopStreaming = () => abortRef.current?.abort();

  const exportData = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = href;
    anchor.download = safeDownloadName();
    anchor.click();
    URL.revokeObjectURL(href);
    showToast("Workspace backup downloaded.");
  };

  const importData = (file: File) => {
    setConfirm({
      title: "Replace this workspace?",
      description: `Importing “${file.name}” will replace all leagues, rosters, settings, and chats currently saved in this browser.`,
      confirmLabel: "Import backup",
      destructive: false,
      action: async () => {
        try {
          const input = JSON.parse(await file.text()) as unknown;
          if (!input || typeof input !== "object" || !Array.isArray((input as Partial<AppData>).leagues) || !Array.isArray((input as Partial<AppData>).chats)) {
            throw new Error("This is not a valid Front Office backup file.");
          }
          const imported = normalizeAppData(input);
          setData(imported);
          await saveAppData(imported);
          setPage("chat");
          showToast("Workspace imported successfully.");
        } catch (error) {
          showToast(error instanceof Error ? error.message : "The backup could not be imported.", "error");
        }
      },
    });
  };

  const requestReset = () => setConfirm({
    title: "Reset the entire workspace?",
    description: "This permanently erases every local league, roster image, chat, and custom setting. This action cannot be undone unless you exported a backup.",
    confirmLabel: "Reset everything",
    action: async () => {
      abortRef.current?.abort();
      await clearAppData();
      const defaults = createDefaultData();
      setData(defaults);
      setPage("chat");
      showToast("Workspace reset.");
    },
  });

  const leagueDialogKey = `${leagueDialog.league?.id ?? "new"}-${leagueDialog.open ? "open" : "closed"}`;

  return (
    <div className={`app-shell ${hydrated ? "hydrated" : "loading"}`}>
      <Sidebar
        leagues={data.leagues}
        chats={data.chats}
        activeLeagueId={data.activeLeagueId}
        activeChatId={data.activeChatId}
        page={page}
        mobileOpen={mobileSidebar}
        onMobileClose={() => setMobileSidebar(false)}
        onSelectLeague={selectLeague}
        onSelectChat={selectChat}
        onNewChat={newChat}
        onNewLeague={() => setLeagueDialog({ open: true })}
        onEditLeague={(league) => setLeagueDialog({ open: true, league })}
        onArchiveChat={toggleArchiveChat}
        onDeleteChat={requestDeleteChat}
        onSettings={() => setPage("settings")}
      />

      {page === "settings" ? (
        <SettingsPage
          settings={data.settings}
          data={data}
          onOpenMenu={() => setMobileSidebar(true)}
          onSettingsChange={updateSettings}
          onExport={exportData}
          onImport={importData}
          onReset={requestReset}
        />
      ) : (
        <ChatView
          league={activeLeague}
          chat={activeChat}
          streaming={streamingChatId === activeChat?.id}
          onOpenMenu={() => setMobileSidebar(true)}
          onNewLeague={() => setLeagueDialog({ open: true })}
          onNewChat={newChat}
          onEditLeague={() => activeLeague && setLeagueDialog({ open: true, league: activeLeague })}
          onArchive={() => activeChat && toggleArchiveChat(activeChat)}
          onDelete={() => activeChat && requestDeleteChat(activeChat)}
          onModelChange={(modelId) => {
            if (!activeChat) {
              const chat = ensureActiveChat();
              if (chat) mutateChat(chat.id, (item) => ({ ...item, selectedModelId: modelId, effort: normalizeEffort(modelId, item.effort) }));
            } else updateChatModel(modelId);
          }}
          onEffortChange={(effort) => {
            if (!activeChat) {
              const chat = ensureActiveChat();
              if (chat) mutateChat(chat.id, (item) => ({ ...item, effort: normalizeEffort(item.selectedModelId, effort) }));
            } else updateChatEffort(effort);
          }}
          onSend={(message) => void sendMessage(message)}
          onStop={stopStreaming}
        />
      )}

      {leagueDialog.open && (
        <LeagueDialog
          key={leagueDialogKey}
          open={leagueDialog.open}
          initialLeague={leagueDialog.league}
          extractionModelId={data.settings.extractionModelId}
          onClose={() => setLeagueDialog({ open: false })}
          onSave={saveLeague}
          onRequestDelete={requestDeleteLeague}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title ?? "Confirm action"}
        description={confirm?.description ?? ""}
        confirmLabel={confirm?.confirmLabel}
        destructive={confirm?.destructive}
        onClose={() => setConfirm(null)}
        onConfirm={() => {
          const action = confirm?.action;
          setConfirm(null);
          if (action) void action();
        }}
      />
      {toast && <Toast message={toast.message} kind={toast.kind} />}
      {!hydrated && <div className="app-loader"><div className="brand-emblem"><span>FO</span></div><p>Opening your front office…</p></div>}
    </div>
  );
}
