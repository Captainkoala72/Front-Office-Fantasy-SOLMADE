"use client";

import { useMemo, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronRight,
  History,
  MessageSquarePlus,
  Pencil,
  Plus,
  Settings,
  ShieldCheck,
  Trash2,
  Trophy,
  X,
} from "lucide-react";
import { formatRelativeDate } from "../data";
import type { Chat, League } from "../types";

export function Sidebar({
  leagues,
  chats,
  activeLeagueId,
  activeChatId,
  page,
  mobileOpen,
  onMobileClose,
  onSelectLeague,
  onSelectChat,
  onNewChat,
  onNewLeague,
  onEditLeague,
  onArchiveChat,
  onDeleteChat,
  onSettings,
}: {
  leagues: League[];
  chats: Chat[];
  activeLeagueId?: string;
  activeChatId?: string;
  page: "chat" | "settings";
  mobileOpen: boolean;
  onMobileClose: () => void;
  onSelectLeague: (leagueId: string) => void;
  onSelectChat: (chatId: string) => void;
  onNewChat: () => void;
  onNewLeague: () => void;
  onEditLeague: (league: League) => void;
  onArchiveChat: (chat: Chat) => void;
  onDeleteChat: (chat: Chat) => void;
  onSettings: () => void;
}) {
  const [showArchived, setShowArchived] = useState(false);
  const activeLeague = leagues.find((league) => league.id === activeLeagueId);
  const leagueChats = useMemo(
    () => chats.filter((chat) => chat.leagueId === activeLeagueId).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [chats, activeLeagueId],
  );
  const currentChats = leagueChats.filter((chat) => !chat.archived);
  const archivedChats = leagueChats.filter((chat) => chat.archived);

  const chatButton = (chat: Chat) => (
    <div className={`chat-row ${chat.id === activeChatId && page === "chat" ? "active" : ""}`} key={chat.id}>
      <button className="chat-row-main" type="button" onClick={() => { onSelectChat(chat.id); onMobileClose(); }}>
        <span>{chat.title}</span>
        <small>{formatRelativeDate(chat.updatedAt)}</small>
      </button>
      <span className="chat-row-actions">
        {!chat.archived && (
          <button type="button" onClick={() => onArchiveChat(chat)} title="Archive chat" aria-label={`Archive ${chat.title}`}><Archive size={13} /></button>
        )}
        {chat.archived && (
          <button type="button" onClick={() => onArchiveChat(chat)} title="Restore chat" aria-label={`Restore ${chat.title}`}><ArchiveRestore size={13} /></button>
        )}
        <button type="button" onClick={() => onDeleteChat(chat)} title="Delete chat" aria-label={`Delete ${chat.title}`}><Trash2 size={13} /></button>
      </span>
    </div>
  );

  return (
    <>
      <button className={`sidebar-scrim ${mobileOpen ? "visible" : ""}`} type="button" aria-label="Close navigation" onClick={onMobileClose} />
      <aside className={`sidebar ${mobileOpen ? "mobile-open" : ""}`}>
        <div className="brand-lockup">
          <div className="brand-emblem"><span>FO</span></div>
          <div><strong>The Front Office</strong><small>AI Fantasy Football</small></div>
          <button className="mobile-close icon-button-dark" type="button" onClick={onMobileClose} aria-label="Close navigation"><X size={19} /></button>
        </div>

        <div className="league-switcher-block">
          <p className="sidebar-label">Active league</p>
          {activeLeague ? (
            <div className="league-switcher">
              <Trophy size={17} />
              <label>
                <span className="sr-only">Choose active league</span>
                <select value={activeLeague.id} onChange={(event) => onSelectLeague(event.target.value)}>
                  {leagues.map((league) => <option value={league.id} key={league.id}>{league.name}</option>)}
                </select>
                <small>{activeLeague.teamName}</small>
              </label>
              <ChevronDown size={15} />
            </div>
          ) : (
            <button className="empty-league-button" type="button" onClick={onNewLeague}>
              <Plus size={17} /> Add your first league
            </button>
          )}
          <div className="league-quick-actions">
            <button type="button" onClick={onNewLeague}><Plus size={13} /> Add league</button>
            {activeLeague && <button type="button" onClick={() => onEditLeague(activeLeague)}><Pencil size={12} /> Edit setup</button>}
          </div>
        </div>

        <button className="new-chat-button" type="button" onClick={() => { onNewChat(); onMobileClose(); }} disabled={!activeLeague}>
          <MessageSquarePlus size={17} />
          Create new chat
          <span aria-hidden="true">＋</span>
        </button>

        <nav className="chat-history" aria-label="Chat history">
          <div className="history-heading"><span><History size={14} /> Chat history</span><small>{currentChats.length}</small></div>
          <div className="chat-list">
            {currentChats.map(chatButton)}
            {!currentChats.length && activeLeague && (
              <div className="sidebar-empty"><span>No conversations yet.</span><button type="button" onClick={onNewChat}>Ask your first question</button></div>
            )}
            {!activeLeague && <div className="sidebar-empty"><span>Your conversations will live here by league.</span></div>}
          </div>
          {archivedChats.length > 0 && (
            <div className="archive-section">
              <button className="archive-toggle" type="button" onClick={() => setShowArchived((value) => !value)} aria-expanded={showArchived}>
                {showArchived ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                Archived <span>{archivedChats.length}</span>
              </button>
              {showArchived && <div className="chat-list archived-list">{archivedChats.map(chatButton)}</div>}
            </div>
          )}
        </nav>

        <div className="sidebar-footer">
          <button className={`settings-nav ${page === "settings" ? "active" : ""}`} type="button" onClick={() => { onSettings(); onMobileClose(); }}>
            <Settings size={17} /><span>Settings</span><ChevronRight size={14} />
          </button>
          <div className="local-trust"><ShieldCheck size={15} /><span><strong>Local-first workspace</strong><small>Saved privately on this device</small></span></div>
        </div>
      </aside>
    </>
  );
}
