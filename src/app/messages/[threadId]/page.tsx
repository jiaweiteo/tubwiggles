"use client";

import { ArrowLeft, Ban, Flag, Lock, Send } from "lucide-react";
import Link from "next/link";
import { use, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useApp } from "@/components/providers/AppProviders";
import { formatRunDateTime } from "@/components/runs/RunCard";
import { ReportModal } from "@/components/safety/ReportModal";
import type { DmMessage, DmThread } from "@/lib/types";

export default function MessageThreadPage({
  params,
}: {
  params: Promise<{ threadId: string }>;
}) {
  const { threadId } = use(params);
  const { repo, user, loadingUser, isTabVisible, resumeTick, refreshUnreadDmCount } = useApp();

  const [thread, setThread] = useState<DmThread | null>(null);
  const [messages, setMessages] = useState<DmMessage[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [viewerBlockedPeer, setViewerBlockedPeer] = useState(false);
  const [readOnlyNotice, setReadOnlyNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const expectedKey = `${user?.id ?? ""}:${threadId}`;
  const loading = Boolean(user && loadedKey !== expectedKey);

  const fetchThreadData = useCallback(async () => {
    if (!user) return;
    const [threads, msgs, blocked] = await Promise.all([
      repo.messaging.listDmThreads(),
      repo.messaging.listDmMessages(threadId),
      repo.auth.listBlockedUsers(),
    ]);
    const found = threads.find((t) => t.id === threadId) ?? null;
    return { found, msgs, blocked };
  }, [repo, user, threadId]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    const key = `${user.id}:${threadId}`;
    void fetchThreadData()
      .then((res) => {
        if (!active || !res) return;
        setThread(res.found);
        setMessages(res.msgs);
        if (res.found) {
          const isBlocked = res.blocked.some((b) => b.id === res.found!.peer.id);
          setViewerBlockedPeer(isBlocked);
          if (!isBlocked) setReadOnlyNotice(null);
          void repo.messaging
            .markThreadRead(threadId)
            .then(() => refreshUnreadDmCount())
            .catch(() => undefined);
        }
        setLoadedKey(key);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load conversation.");
        setLoadedKey(key);
      });
    return () => {
      active = false;
    };
  }, [user, threadId, resumeTick, fetchThreadData, repo, refreshUnreadDmCount]);

  useEffect(() => {
    if (!user || !isTabVisible) return;
    return repo.subscribe(`dm:${threadId}`, () => {
      void fetchThreadData()
        .then((res) => {
          if (!res) return;
          setThread(res.found);
          setMessages(res.msgs);
          if (res.found) {
            void repo.messaging
              .markThreadRead(threadId)
              .then(() => refreshUnreadDmCount())
              .catch(() => undefined);
          }
        })
        .catch(() => undefined);
    });
  }, [user, isTabVisible, repo, threadId, fetchThreadData, refreshUnreadDmCount]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    if (!body.trim() || viewerBlockedPeer || readOnlyNotice) return;
    setSending(true);
    setError(null);
    try {
      const msg = await repo.messaging.sendDmMessage(threadId, body.trim());
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      setBody("");
    } catch {
      // Switch to generic read-only notice without exposing whether the peer blocked the viewer
      setReadOnlyNotice("You can no longer send messages in this conversation.");
    } finally {
      setSending(false);
    }
  }

  async function handleToggleBlock() {
    if (!thread) return;
    setError(null);
    if (
      !viewerBlockedPeer &&
      !window.confirm(
        `Block @${thread.peer.handle}? This disables messaging, removes follows, and cancels shared upcoming casual runs.`
      )
    ) {
      return;
    }
    try {
      if (viewerBlockedPeer) {
        await repo.social.unblockUser(thread.peer.id);
        setViewerBlockedPeer(false);
        setReadOnlyNotice(null);
      } else {
        await repo.social.blockUser(thread.peer.id);
        setViewerBlockedPeer(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update block status.");
    }
  }

  if (loadingUser) {
    return (
      <div className="card card--padded muted">Loading conversation...</div>
    );
  }

  if (!user) {
    return (
      <div className="empty-state">
        <h1 className="page-title" style={{ fontSize: 24 }}>
          Sign in to View Conversation
        </h1>
        <Link href={`/auth?next=/messages/${threadId}`} className="btn btn--primary">
          Sign In
        </Link>
      </div>
    );
  }

  if (!loading && !thread) {
    return (
      <div className="empty-state">
        <strong>Conversation not found</strong>
        <p className="muted">This thread does not exist or you do not have access to it.</p>
        <Link href="/messages" className="btn btn--primary">
          Back to Inbox
        </Link>
      </div>
    );
  }

  const composerLockedReason = viewerBlockedPeer
    ? "You blocked this runner. Unblock them to send messages again."
    : readOnlyNotice;

  return (
    <div className="stack-md" style={{ maxWidth: 760, margin: "0 auto" }}>
      <div className="card card--padded row-between" style={{ flexWrap: "wrap" }}>
        <div className="row">
          <Link href="/messages" className="btn btn--ghost btn--icon" aria-label="Back to inbox">
            <ArrowLeft size={18} />
          </Link>
          {thread && (
            <>
              <span className="avatar">
                {thread.peer.avatarUrl ? (
                  <img src={thread.peer.avatarUrl} alt={thread.peer.displayName} />
                ) : (
                  thread.peer.displayName.slice(0, 2).toUpperCase()
                )}
              </span>
              <div>
                <Link href={`/runners/${thread.peer.handle}`} style={{ fontWeight: 700, fontSize: 16 }}>
                  {thread.peer.displayName}
                </Link>
                <div className="muted mono" style={{ fontSize: 12 }}>
                  @{thread.peer.handle}
                </div>
              </div>
            </>
          )}
        </div>

        {thread && (
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn--outline btn--sm"
              onClick={() => void handleToggleBlock()}
            >
              <Ban size={14} /> {viewerBlockedPeer ? "Unblock" : "Block"}
            </button>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => setReportOpen(true)}
            >
              <Flag size={14} /> Report
            </button>
          </div>
        )}
      </div>

      {error && <div className="banner banner--danger">{error}</div>}

      <div className="card card--padded stack-md" style={{ minHeight: 380 }}>
        {loading ? (
          <p className="muted">Loading messages...</p>
        ) : messages.length === 0 ? (
          <p className="muted" style={{ textAlign: "center", padding: "36px 0" }}>
            No messages yet. Say hi and coordinate your next run!
          </p>
        ) : (
          <div className="chat-list">
            {messages.map((m) => {
              const own = m.senderId === user.id;
              return (
                <div
                  key={m.id}
                  className={`dm-bubble ${own ? "dm-bubble--own" : ""}`}
                >
                  <p style={{ fontSize: 14, whiteSpace: "pre-wrap" }}>{m.body}</p>
                  <div
                    style={{
                      fontSize: 11,
                      marginTop: 4,
                      opacity: 0.78,
                      textAlign: own ? "right" : "left",
                    }}
                  >
                    {formatRunDateTime(m.createdAt)}
                  </div>
                </div>
              );
            })}
            <div ref={bottomRef} />
          </div>
        )}

        <hr className="divider" />

        {composerLockedReason ? (
          <div className="banner banner--info" role="status">
            <div className="row">
              <Lock size={15} />
              <span>{composerLockedReason}</span>
            </div>
          </div>
        ) : (
          <form className="row" onSubmit={(e) => void handleSend(e)}>
            <input
              className="input"
              maxLength={2000}
              placeholder="Write a message..."
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={sending}
            />
            <button
              type="submit"
              className="btn btn--primary"
              disabled={sending || !body.trim()}
            >
              <Send size={15} /> Send
            </button>
          </form>
        )}
      </div>

      {thread && (
        <ReportModal
          open={reportOpen}
          targetType="user"
          targetId={thread.peer.id}
          targetLabel={`${thread.peer.displayName} (@${thread.peer.handle})`}
          onClose={() => setReportOpen(false)}
        />
      )}
    </div>
  );
}
