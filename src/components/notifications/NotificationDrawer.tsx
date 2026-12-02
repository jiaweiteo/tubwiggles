"use client";

import { Bell, CheckCheck, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useApp } from "@/components/providers/AppProviders";

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
}

export function NotificationDrawer({ open, onClose }: NotificationDrawerProps) {
  const { repo, notifications, refreshNotifications } = useApp();
  const router = useRouter();

  if (!open) return null;

  async function handleItemClick(id: string, linkUrl: string, read: boolean) {
    if (!read) {
      await repo.notifications.markNotificationRead(id).catch(() => undefined);
      await refreshNotifications();
    }
    onClose();
    router.push(linkUrl || "/");
  }

  async function handleMarkAll() {
    await repo.notifications.markAllNotificationsRead().catch(() => undefined);
    await refreshNotifications();
  }

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="Notifications">
      <aside className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div
          className="row-between"
          style={{ padding: "16px 18px", borderBottom: "1px solid var(--border-default)" }}
        >
          <div className="row">
            <Bell size={18} />
            <h2 style={{ fontSize: 17 }}>Notifications</h2>
          </div>
          <div className="row">
            {notifications.some((n) => !n.read) && (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => void handleMarkAll()}
              >
                <CheckCheck size={15} /> Mark all read
              </button>
            )}
            <button
              type="button"
              className="btn btn--ghost btn--icon"
              onClick={onClose}
              aria-label="Close notifications"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: 14 }} className="stack-sm">
          {notifications.length === 0 ? (
            <div className="empty-state">
              <Bell size={24} className="muted" />
              <p className="muted" style={{ fontSize: 14 }}>
                No notifications yet. Waitlist promotions, club approvals, and announcements appear here.
              </p>
            </div>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => void handleItemClick(n.id, n.linkUrl, n.read)}
                className="card card--padded"
                style={{
                  textAlign: "left",
                  width: "100%",
                  borderColor: n.read ? "var(--border-default)" : "var(--accent-primary)",
                  background: n.read ? "var(--bg-surface)" : "var(--accent-primary-bg)",
                }}
              >
                <div className="row-between">
                  <strong style={{ fontSize: 14 }}>{n.title}</strong>
                  {!n.read && <span className="badge badge--club">New</span>}
                </div>
                <p className="muted" style={{ fontSize: 13, marginTop: 4 }}>
                  {n.body}
                </p>
                <span className="muted mono" style={{ fontSize: 11, marginTop: 6, display: "block" }}>
                  {new Date(n.createdAt).toLocaleString()}
                </span>
              </button>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
