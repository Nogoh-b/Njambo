"use client";

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { EventLifecycle } from "@/domain";
import styles from "./AdminConsole.module.css";

/** Message postMessage entre l'éditeur et l'iframe /admin/apercu. */
export const PREVIEW_MESSAGE = "njambo:event-preview";

export const LIFECYCLE_LABELS: Record<EventLifecycle, string> = {
  draft: "Brouillon",
  scheduled: "Programmé",
  live: "En ligne",
  ended: "Terminé",
  archived: "Archivé",
};

export function LifecycleBadge({ lifecycle }: { lifecycle: EventLifecycle }) {
  return <span className={`${styles.status} ${styles[`status_${lifecycle}`]}`}>{LIFECYCLE_LABELS[lifecycle]}</span>;
}

const dateTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });

export function formatDateTime(ms: number | null | undefined) {
  if (!ms || !Number.isFinite(ms)) return "—";
  return dateTime.format(ms);
}

/* ═══════════════ Section pliable unifiée (toutes les pages admin) ═══════════════ */

export interface AdminPanelProps {
  title: ReactNode;
  subtitle?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  defaultCollapsed?: boolean;
  id?: string;
  testId?: string;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}

export function AdminPanel({
  title,
  subtitle,
  badge,
  actions,
  defaultCollapsed = false,
  id,
  testId,
  className,
  style,
  children,
}: AdminPanelProps) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const toggle = () => setCollapsed((prev) => !prev);

  return (
    <section
      id={id}
      data-testid={testId}
      className={`${styles.panel} ${collapsed ? styles.panelCollapsed : ""}${className ? ` ${className}` : ""}`}
      style={style}
    >
      <div className={`${styles.panelHead} ${collapsed ? styles.panelHeadCollapsed : ""}`}>
        <div className={styles.panelHeadMain}>
          <button
            type="button"
            className={styles.panelToggle}
            aria-expanded={!collapsed}
            onClick={toggle}
          >
            <span className={styles.panelChevron} aria-hidden="true">
              {collapsed ? "▸" : "▾"}
            </span>
            <h2 className={styles.panelTitle}>{title}</h2>
            {badge && <span className={styles.panelBadge}>{badge}</span>}
          </button>
          {subtitle && !collapsed && <p className={styles.panelSubtitle}>{subtitle}</p>}
        </div>
        <div className={styles.panelHeadRight}>
          {actions && <div className={styles.panelActions}>{actions}</div>}
          <button
            type="button"
            className={styles.panelCollapseBtn}
            aria-expanded={!collapsed}
            onClick={toggle}
            title={collapsed ? "Déplier cette section" : "Réduire cette section"}
          >
            {collapsed ? "Déplier" : "Réduire"}
          </button>
        </div>
      </div>
      {!collapsed && <div className={styles.panelBody}>{children}</div>}
    </section>
  );
}

/* ═══════════════ Modale unifiée (création & modification dans tout l'admin) ═══════════════ */

let openModalCount = 0;

export interface AdminModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  subtitle?: ReactNode;
  size?: "md" | "lg" | "xl" | "full";
  headerActions?: ReactNode;
  footer?: ReactNode;
  preventClose?: boolean;
  children: ReactNode;
}

export function AdminModal({
  open,
  onClose,
  title,
  subtitle,
  size = "xl",
  headerActions,
  footer,
  preventClose = false,
  children,
}: AdminModalProps) {
  useEffect(() => {
    if (!open) return;
    openModalCount += 1;
    const prevOverflow = document.body.style.overflow;
    if (openModalCount === 1) {
      document.body.style.overflow = "hidden";
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !preventClose) {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = prevOverflow;
      }
    };
  }, [open, onClose, preventClose]);

  if (!open) return null;

  return (
    <div
      className={styles.modalBackdrop}
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !preventClose) {
          onClose();
        }
      }}
    >
      <div className={`${styles.modalShell} ${styles[`modalSize_${size}`]}`}>
        <div className={styles.modalHead}>
          <div className={styles.modalHeadMain}>
            <h2 className={styles.modalTitle}>{title}</h2>
            {subtitle && <p className={styles.modalSubtitle}>{subtitle}</p>}
          </div>
          <div className={styles.modalHeadActions}>
            {headerActions}
            <button
              type="button"
              className={styles.modalCloseBtn}
              aria-label="Fermer"
              disabled={preventClose}
              onClick={onClose}
            >
              ✕
            </button>
          </div>
        </div>
        <div className={styles.modalBody}>{children}</div>
        {footer && <div className={styles.modalFoot}>{footer}</div>}
      </div>
    </div>
  );
}
