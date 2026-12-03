"use client";

/* ═══════════════ TableChat — Chat de table, bulles de siège & ticker ═══════════════
   Composant social isolé pour la table de jeu :
   - Phrases rapides Njambo en 1 tap + texte libre uniquement si autorisé par l'admin.
   - Bulles flottantes ancrées près des sièges (cliquables pour liker si `allowLikes`).
   - Flux ticker translucide (`pointer-events: none`) si `showTicker`. */

import { memo, useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import styles from "./TableChat.module.css";

export interface TableChatLogItem {
  key: string;
  seatIdx: number;
  fromName: string;
  text: string;
  mine: boolean;
}

export interface TableSpeechBubble {
  key: string;
  seatIdx: number;
  fromName: string;
  text: string;
  likes: number;
}

interface TableChatProps {
  messages: readonly TableChatLogItem[];
  bubbles: readonly TableSpeechBubble[];
  quickPhrases: readonly string[];
  allowFreeText: boolean;
  maxLength: number;
  cooldownMs: number;
  showTicker?: boolean;
  allowLikes?: boolean;
  bottomOffset?: number;
  /** Décalage horizontal (px) quand EmoteLauncher est affiché juste à gauche. */
  leftOffsetPx?: number;
  /** Contrôle externe optionnel (utilisé par le bouton Social unifié). */
  externalOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideToggle?: boolean;
  seatPosition: (uiIdx: number) => { left: string; top: string };
  onSend: (text: string, quick: boolean) => void;
  onLikeBubble?: (key: string) => void;
}

export const TableChat = memo(function TableChat({
  messages,
  bubbles,
  quickPhrases,
  allowFreeText,
  maxLength,
  cooldownMs,
  showTicker = false,
  allowLikes = false,
  bottomOffset,
  leftOffsetPx = 0,
  externalOpen,
  onOpenChange,
  hideToggle = false,
  seatPosition,
  onSend,
  onLikeBubble,
}: TableChatProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = externalOpen !== undefined ? externalOpen : internalOpen;
  const setOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === "function" ? next(open) : next;
    if (externalOpen === undefined) setInternalOpen(resolved);
    onOpenChange?.(resolved);
  };
  const [draft, setDraft] = useState("");
  const [seenCount, setSeenCount] = useState(messages.length);
  const [coolingUntil, setCoolingUntil] = useState(0);
  const [now, setNow] = useState(0);
  const historyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setSeenCount(messages.length);
      if (historyRef.current) {
        historyRef.current.scrollTop = historyRef.current.scrollHeight;
      }
    }
  }, [open, messages.length]);

  useEffect(() => {
    if (coolingUntil <= Date.now()) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(40, coolingUntil - Date.now() + 20));
    return () => clearTimeout(timer);
  }, [coolingUntil, now]);

  const isCooling = coolingUntil > now && coolingUntil > Date.now();
  const unread = open ? 0 : Math.max(0, messages.length - seenCount);

  const dispatchMessage = (text: string, quick: boolean) => {
    const clean = text.trim();
    if (!clean || isCooling) return;
    onSend(clean.slice(0, maxLength), quick);
    const current = Date.now();
    setNow(current);
    setCoolingUntil(current + Math.max(500, cooldownMs));
    setDraft("");
    setOpen(false);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!allowFreeText) return;
    dispatchMessage(draft, false);
  };

  const dockStyle = {
    ...(bottomOffset !== undefined ? { "--nj-chat-dock-bottom": `${bottomOffset}px` } : {}),
    "--nj-chat-dock-left-offset": `${leftOffsetPx}px`,
  } as CSSProperties;

  return (
    <>
      {/* Bulles de parole flottantes ancrées près des sièges */}
      {bubbles.map((bubble) => {
        const pos = seatPosition(bubble.seatIdx);
        return (
          <div
            key={bubble.key}
            role="status"
            aria-live="polite"
            className={`${styles.speechBubble} ${allowLikes ? styles.speechBubbleClickable : styles.speechBubblePassive}`}
            style={{ left: pos.left, top: pos.top }}
            onClick={allowLikes && onLikeBubble ? () => onLikeBubble(bubble.key) : undefined}
            title={allowLikes ? "Tapote pour réagir 🔥" : undefined}
          >
            <span>{bubble.text}</span>
            {bubble.likes > 0 && <span className={styles.likePill}>🔥 {bubble.likes}</span>}
          </div>
        );
      })}

      {/* Flux ticker translucide compact (1 dernier message sans encombrer le bas d'écran) */}
      {showTicker && !open && bubbles.length > 0 && (
        <div className={styles.ticker} style={dockStyle} aria-hidden="true">
          {bubbles.slice(-1).map((item) => (
            <div key={`tk-${item.key}`} className={styles.tickerLine}>
              <strong>{item.fromName} :</strong>
              <span>{item.text}</span>
            </div>
          ))}
        </div>
      )}

      {/* Tiroir compact de chat */}
      {open && (
        <div
          className={styles.drawer}
          style={dockStyle}
          role="dialog"
          aria-label="Chat de table"
          data-table-chat-drawer="true"
        >
          <div className={styles.drawerHead}>
            <strong>Chat de table</strong>
            <button
              data-nj-skin="none"
              type="button"
              className={styles.closeBtn}
              aria-label="Fermer le chat"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </div>

          <div ref={historyRef} className={styles.history}>
            {messages.length === 0 ? (
              <div className={styles.emptyLog}>Envoie une phrase rapide à la table.</div>
            ) : (
              messages.slice(-10).map((msg) => (
                <div key={msg.key} className={`${styles.msgRow}${msg.mine ? ` ${styles.msgRowMine}` : ""}`}>
                  {!msg.mine && <span className={styles.msgAuthor}>{msg.fromName} :</span>}
                  <span>{msg.text}</span>
                </div>
              ))
            )}
          </div>

          <div className={styles.quickRow}>
            {quickPhrases.map((phrase) => (
              <button
                key={phrase}
                data-nj-skin="none"
                type="button"
                disabled={isCooling}
                className={styles.quickBtn}
                onClick={() => dispatchMessage(phrase, true)}
              >
                {phrase}
              </button>
            ))}
          </div>

          {allowFreeText && (
            <form className={styles.inputForm} onSubmit={handleSubmit}>
              <input
                type="text"
                className={styles.textInput}
                maxLength={maxLength}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Écris un message court…"
                aria-label="Message de table"
              />
              <button
                data-nj-skin="none"
                type="submit"
                className={styles.sendBtn}
                disabled={isCooling || !draft.trim()}
              >
                Envoyer
              </button>
            </form>
          )}
        </div>
      )}

      {/* Bouton 💬 discret (masqué lorsque le bouton Social unifié le pilote) */}
      {!hideToggle && (
        <div className={styles.dock} style={dockStyle} data-table-chat-dock="true">
          <button
            data-nj-skin="none"
            type="button"
            className={styles.toggleBtn}
            aria-expanded={open}
            aria-label={open ? "Fermer le chat de table" : "Ouvrir le chat de table"}
            onClick={() => setOpen((v) => !v)}
          >
            <span>💬</span>
            {unread > 0 && <span className={styles.unreadBadge}>{unread > 9 ? "9+" : unread}</span>}
          </button>
        </div>
      )}
    </>
  );
});
