"use client";

import { useEffect, useRef, useState } from "react";
import {
  Archive,
  Bot,
  Check,
  ChevronRight,
  Clipboard,
  Clock3,
  ExternalLink,
  FileCheck2,
  Globe2,
  Menu,
  MessageSquarePlus,
  Pencil,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Trophy,
  Users,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { getModel, getProvider, normalizeEffort } from "../models";
import type { Chat, ChatMessage, League, ReasoningEffort } from "../types";
import { ModelControls, ProviderMark } from "./ui";

function MessageBubble({ message }: { message: ChatMessage }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(message.content);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  if (message.role === "user") {
    return (
      <article className="message message-user">
        <div className="message-content"><p>{message.content}</p></div>
      </article>
    );
  }

  const provider = message.provider ? getProvider(message.provider) : undefined;
  return (
    <article className={`message message-assistant ${message.error ? "message-error" : ""}`}>
      <div className="assistant-avatar">
        {message.provider ? <ProviderMark provider={message.provider} /> : <Bot size={18} />}
      </div>
      <div className="assistant-message-body">
        <div className="message-meta">
          <strong>{message.modelName ?? "AI assistant"}</strong>
          {provider && <span>{provider.name}</span>}
          {message.effort && <span className="meta-pill">{message.effort} reasoning</span>}
          {message.searchedWeb && <span className="meta-pill meta-search"><Globe2 size={11} /> web searched</span>}
        </div>
        <div className="markdown-body">
          {message.content ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown> : (
            <span className="thinking-line"><i /><i /><i /> Researching your question</span>
          )}
          {message.streaming && message.content && <span className="streaming-caret" />}
        </div>
        {message.sources && message.sources.length > 0 && (
          <section className="sources-block" aria-label="Sources">
            <h4><Search size={13} /> Research sources</h4>
            <div className="source-links">
              {message.sources.map((source, index) => (
                <a href={source.url} target="_blank" rel="noreferrer" key={`${source.url}-${index}`}>
                  <span>{index + 1}</span><strong>{source.title || new URL(source.url).hostname}</strong><ExternalLink size={11} />
                </a>
              ))}
            </div>
          </section>
        )}
        {message.content && (
          <div className="message-actions">
            <button type="button" onClick={copy} aria-label="Copy answer">{copied ? <Check size={13} /> : <Clipboard size={13} />}{copied ? "Copied" : "Copy"}</button>
          </div>
        )}
      </div>
    </article>
  );
}

function EmptyLeagueWorkspace({ league, onSuggestion, onEditLeague }: { league: League; onSuggestion: (prompt: string) => void; onEditLeague: () => void }) {
  const rosterCount = league.roster?.players.length ?? 0;
  const prompts = [
    { icon: "01", title: "Set my lineup", text: `Build the strongest starting lineup${league.seasonEnabled && league.week ? ` for ${league.week}` : ""} and explain every close call.` },
    { icon: "02", title: "Work the wire", text: "Research the best available waiver targets and tell me who I can safely drop." },
    { icon: "03", title: "Evaluate a trade", text: "Help me evaluate a fantasy trade using my league format and current roster construction." },
    { icon: "04", title: "Audit my roster", text: "Analyze my roster's strengths, weaknesses, depth, and the next move I should make." },
  ];
  return (
    <div className="empty-workspace">
      <div className="empty-oracle-mark"><Sparkles size={25} /><span /></div>
      <p className="eyebrow">Your league war room</p>
      <h1>What are we solving for <em>{league.teamName}</em>?</h1>
      <p className="empty-lead">Every answer is grounded in your league rules, saved roster, and live native web research from the model you choose.</p>

      <div className="context-ribbon">
        <span><Trophy size={15} /><strong>{league.name}</strong></span>
        <span><Users size={15} />{league.teamCount} teams · {league.scoring === "Standard" ? "No PPR" : league.scoring}</span>
        <span>{league.leagueType} · {league.format}</span>
        <button type="button" onClick={onEditLeague}><Pencil size={12} /> Edit</button>
      </div>

      <div className="starter-grid">
        {prompts.map((prompt) => (
          <button type="button" key={prompt.title} onClick={() => onSuggestion(prompt.text)}>
            <span>{prompt.icon}</span><div><strong>{prompt.title}</strong><p>{prompt.text}</p></div><ChevronRight size={15} />
          </button>
        ))}
      </div>

      <div className={`roster-readiness ${rosterCount ? "ready" : "needs-roster"}`}>
        {rosterCount ? <FileCheck2 size={18} /> : <ShieldCheck size={18} />}
        <div>
          <strong>{rosterCount ? `${rosterCount}-player roster ready` : "Add a roster for personal recommendations"}</strong>
          <small>{rosterCount ? "Your confirmed lineup is attached to every request." : "Upload a screenshot from your league settings and review the extracted lineup."}</small>
        </div>
        <button type="button" onClick={onEditLeague}>{rosterCount ? "Review roster" : "Upload roster"}</button>
      </div>
    </div>
  );
}

export function ChatView({
  league,
  chat,
  streaming,
  onOpenMenu,
  onNewLeague,
  onNewChat,
  onEditLeague,
  onArchive,
  onDelete,
  onModelChange,
  onEffortChange,
  onSend,
  onStop,
}: {
  league?: League;
  chat?: Chat;
  streaming: boolean;
  onOpenMenu: () => void;
  onNewLeague: () => void;
  onNewChat: () => void;
  onEditLeague: () => void;
  onArchive: () => void;
  onDelete: () => void;
  onModelChange: (modelId: string) => void;
  onEffortChange: (effort: ReasoningEffort) => void;
  onSend: (message: string) => void;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (chat?.messages.length) endRef.current?.scrollIntoView({ behavior: chat.messages.at(-1)?.streaming ? "auto" : "smooth", block: "end" });
  }, [chat?.messages]);

  const submit = () => {
    const value = draft.trim();
    if (!value || streaming) return;
    onSend(value);
    setDraft("");
    if (textRef.current) textRef.current.style.height = "auto";
  };

  const suggest = (prompt: string) => {
    setDraft(prompt);
    window.setTimeout(() => textRef.current?.focus(), 0);
  };

  if (!league) {
    return (
      <main className="main-panel">
        <header className="mobile-topbar"><button className="icon-button" type="button" onClick={onOpenMenu}><Menu size={20} /><span className="sr-only">Open navigation</span></button><strong>The Front Office</strong></header>
        <div className="first-run">
          <div className="first-run-card">
            <span className="first-run-crown"><Trophy size={27} /></span>
            <p className="eyebrow">One command center. Every league.</p>
            <h1>Build your fantasy football war room.</h1>
            <p>Start with a league, add its rules and roster, then put six frontier AI providers to work with current web research.</p>
            <button className="button button-primary button-large" type="button" onClick={onNewLeague}><Trophy size={17} /> Add your first league</button>
            <div className="first-run-points"><span><Check size={14} /> Per-league memory</span><span><Check size={14} /> Screenshot roster import</span><span><Check size={14} /> Native web search</span></div>
          </div>
        </div>
      </main>
    );
  }

  const modelId = chat?.selectedModelId ?? "gpt-5.6-sol";
  const model = getModel(modelId);
  const effort = chat?.effort ?? normalizeEffort(model.id, "high");
  const hasMessages = Boolean(chat?.messages.length);

  return (
    <main className="main-panel chat-panel">
      <header className="chat-topbar">
        <div className="chat-title-group">
          <button className="mobile-menu-button" type="button" onClick={onOpenMenu} aria-label="Open navigation"><Menu size={20} /></button>
          <div><p>{league.name}</p><h2>{chat?.title ?? "New conversation"}</h2></div>
        </div>
        <div className="chat-header-actions">
          <div className="header-context"><span>{league.teamName}</span><small>{league.leagueType} · {league.format}</small></div>
          {chat && <button className="icon-button" type="button" onClick={onArchive} title="Archive chat" aria-label="Archive chat"><Archive size={17} /></button>}
          {chat && <button className="icon-button danger-hover" type="button" onClick={onDelete} title="Delete chat" aria-label="Delete chat"><Trash2 size={17} /></button>}
          <button className="button button-secondary new-chat-top" type="button" onClick={onNewChat}><MessageSquarePlus size={15} /> New chat</button>
        </div>
      </header>

      <section className={`conversation-scroll ${hasMessages ? "has-messages" : ""}`}>
        {!hasMessages ? (
          <EmptyLeagueWorkspace league={league} onSuggestion={suggest} onEditLeague={onEditLeague} />
        ) : (
          <div className="message-list">
            {chat?.messages.map((message) => <MessageBubble message={message} key={message.id} />)}
            <div ref={endRef} />
          </div>
        )}
      </section>

      <footer className="composer-dock">
        <div className="composer">
          <textarea
            ref={textRef}
            value={draft}
            rows={1}
            onChange={(event) => {
              setDraft(event.target.value);
              event.target.style.height = "auto";
              event.target.style.height = `${Math.min(event.target.scrollHeight, 180)}px`;
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
            placeholder={`Ask about ${league.teamName}…`}
            aria-label="Message your fantasy football assistant"
          />
          <div className="composer-toolbar">
            <ModelControls modelId={model.id} effort={effort} onModelChange={onModelChange} onEffortChange={onEffortChange} compact />
            <div className="composer-status">
              <span title="Native provider web search is used for each request"><Globe2 size={12} /> Search on</span>
              {streaming ? (
                <button className="send-button stop-button" type="button" onClick={onStop} aria-label="Stop generating"><Square size={13} fill="currentColor" /></button>
              ) : (
                <button className="send-button" type="button" onClick={submit} disabled={!draft.trim()} aria-label="Send message"><Send size={16} /></button>
              )}
            </div>
          </div>
        </div>
        <p className="composer-disclaimer"><Clock3 size={11} /> Responses use live web research when supported. Verify breaking injury news before kickoff.</p>
      </footer>
    </main>
  );
}
