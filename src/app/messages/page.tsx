"use client";

import { MessageCircle, Plus, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/components/providers/AppProviders";
import { formatRunDateTime } from "@/components/runs/RunCard";
import type { DmThread, PublicProfile } from "@/lib/types";

export default function MessagesInboxPage() {
  const router = useRouter();
  const { repo, user, loadingUser, isTabVisible, resumeTick, refreshUnreadDmCount } = useApp();

  const [threads, setThreads] = useState<DmThread[]>([]);
  const [loadedForUid, setLoadedForUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // New message modal
  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [candidates, setCandidates] = useState<PublicProfile[]>([]);
  const [loadedQueryKey, setLoadedQueryKey] = useState<string | null>(null);
  const [startingThread, setStartingThread] = useState(false);

  const loading = Boolean(user && loadedForUid !== user.id);
  const queryKey = `${user?.id ?? ""}:${searchQuery}`;
  const loadingCandidates = Boolean(pickerOpen && user && loadedQueryKey !== queryKey);

  const refreshThreads = useCallback(async () => {
    if (!user) return;
    try {
      const list = await repo.messaging.listDmThreads();
      setThreads(list);
      setLoadedForUid(user.id);
      await refreshUnreadDmCount();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load messages.");
      setLoadedForUid(user.id);
    }
  }, [repo, user, refreshUnreadDmCount]);

  useEffect(() => {
    if (!user) return;
    let active = true;
    void repo.messaging
      .listDmThreads()
      .then((list) => {
        if (!active) return;
        setThreads(list);
        setLoadedForUid(user.id);
        void refreshUnreadDmCount();
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Could not load messages.");
        setLoadedForUid(user.id);
      });
    return () => {
      active = false;
    };
  }, [repo, user, resumeTick, refreshUnreadDmCount]);

  useEffect(() => {
    if (!user || !isTabVisible) return;
    return repo.subscribe("dm-inbox", () => {
      void refreshThreads();
    });
  }, [user, isTabVisible, repo, refreshThreads]);

  useEffect(() => {
    if (!pickerOpen || !user) return;
    let active = true;
    const key = `${user.id}:${searchQuery}`;
    void repo.messaging
      .listDmCandidates(searchQuery, 30)
      .then((res) => {
        if (active) {
          setCandidates(res);
          setLoadedQueryKey(key);
        }
      })
      .catch(() => {
        if (active) {
          setCandidates([]);
          setLoadedQueryKey(key);
        }
      });
    return () => {
      active = false;
    };
  }, [pickerOpen, searchQuery, user, repo]);

  async function handleStartConversation(targetUserId: string) {
    setStartingThread(true);
    setError(null);
    try {
      const thread = await repo.messaging.getOrCreateDmThread(targetUserId);
      setPickerOpen(false);
      router.push(`/messages/${thread.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to start direct message.");
    } finally {
      setStartingThread(false);
    }
  }

  if (loadingUser) {
    return (
      <div className="card card--padded">
        <p className="muted">Loading inbox...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="empty-state">
        <h1 className="page-title" style={{ fontSize: 24 }}>
          Sign in to View Direct Messages
        </h1>
        <p className="muted" style={{ maxWidth: 440 }}>
          Coordinate pace meetups, bag drops, or weekend long runs with fellow runners.
        </p>
        <Link href="/auth?next=/messages" className="btn btn--primary">
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="stack-md" style={{ maxWidth: 760, margin: "0 auto" }}>
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Direct Messages</h1>
          <p className="page-subtitle">
            Privacy-respecting 1-to-1 chat with your running buddies, clubmates, and run hosts.
          </p>
        </div>
        <button type="button" className="btn btn--primary" onClick={() => setPickerOpen(true)}>
          <Plus size={16} /> New Message
        </button>
      </div>

      {error && <div className="banner banner--danger">{error}</div>}

      {loading ? (
        <div className="card card--padded muted">Loading conversations...</div>
      ) : threads.length === 0 ? (
        <div className="empty-state">
          <MessageCircle size={28} color="var(--text-muted)" />
          <strong>No direct messages yet</strong>
          <p className="muted" style={{ fontSize: 14 }}>
            Start a conversation with a runner whose privacy settings allow messaging.
          </p>
          <button type="button" className="btn btn--primary" onClick={() => setPickerOpen(true)}>
            Start a Conversation
          </button>
        </div>
      ) : (
        <div className="stack-sm">
          {threads.map((t) => (
            <Link
              key={t.id}
              href={`/messages/${t.id}`}
              className="card card--interactive card--padded row-between"
            >
              <div className="row" style={{ minWidth: 0 }}>
                <span className="avatar">
                  {t.peer.avatarUrl ? (
                    <img src={t.peer.avatarUrl} alt={t.peer.displayName} />
                  ) : (
                    t.peer.displayName.slice(0, 2).toUpperCase()
                  )}
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="row-wrap" style={{ gap: 6 }}>
                    <strong style={{ fontSize: 15 }}>{t.peer.displayName}</strong>
                    <span className="muted mono" style={{ fontSize: 12 }}>
                      @{t.peer.handle}
                    </span>
                  </div>
                  <p
                    className="muted"
                    style={{
                      fontSize: 13,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      maxWidth: 440,
                    }}
                  >
                    {t.lastMessagePreview || "No messages yet — say hello!"}
                  </p>
                </div>
              </div>
              <div className="stack-xs" style={{ alignItems: "flex-end", flexShrink: 0 }}>
                <span className="muted" style={{ fontSize: 12 }}>
                  {formatRunDateTime(t.lastMessageAt)}
                </span>
                {t.unreadCount > 0 && (
                  <span className="badge badge--club">{t.unreadCount} unread</span>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* Privacy-Filtered New Message Picker Modal */}
      {pickerOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setPickerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Start new direct message"
        >
          <div className="modal-panel stack-md" onClick={(e) => e.stopPropagation()}>
            <div className="row-between">
              <h2 style={{ fontSize: 18 }}>New Direct Message</h2>
              <button
                type="button"
                className="btn btn--ghost btn--icon"
                onClick={() => setPickerOpen(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <p className="muted" style={{ fontSize: 13 }}>
              Only runners whose DM privacy allows you to message them appear below.
            </p>
            <div style={{ position: "relative" }}>
              <Search
                size={15}
                style={{
                  position: "absolute",
                  left: 11,
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--text-muted)",
                  pointerEvents: "none",
                }}
              />
              <input
                type="search"
                className="input"
                style={{ paddingLeft: 34 }}
                placeholder="Search by name or @handle..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                autoFocus
              />
            </div>

            {loadingCandidates ? (
              <p className="muted" style={{ fontSize: 13 }}>
                Searching eligible runners...
              </p>
            ) : candidates.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>
                No matching runners available to message. Join a run or club together or follow each other to unlock connections DMs.
              </p>
            ) : (
              <div className="stack-xs" style={{ maxHeight: 320, overflowY: "auto" }}>
                {candidates.map((cand) => (
                  <button
                    key={cand.id}
                    type="button"
                    className="pace-group-card"
                    disabled={startingThread}
                    onClick={() => void handleStartConversation(cand.id)}
                  >
                    <div className="row">
                      <span className="avatar">
                        {cand.avatarUrl ? (
                          <img src={cand.avatarUrl} alt={cand.displayName} />
                        ) : (
                          cand.displayName.slice(0, 2).toUpperCase()
                        )}
                      </span>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 14 }}>{cand.displayName}</div>
                        <div className="muted mono" style={{ fontSize: 12 }}>
                          @{cand.handle} · {cand.homeArea || "Singapore"}
                        </div>
                      </div>
                    </div>
                    <span className="btn btn--outline btn--sm">Message</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
