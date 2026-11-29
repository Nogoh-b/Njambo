"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useMotionProfile } from "@/lib/motion";
import { registerModalBackHandler } from "@/lib/navigation";
import { playGameSound } from "@/lib/audio/audioCatalogStore";
import styles from "./GameModal.module.css";

export type GameModalTone = "gold" | "teal" | "pink" | "palm";
export type GameModalSize = "sm" | "md" | "lg";

const openModalStack: string[] = [];
const stackListeners = new Set<() => void>();

function emitStack() {
  stackListeners.forEach((listener) => listener());
}

function subscribeStack(listener: () => void) {
  stackListeners.add(listener);
  return () => {
    stackListeners.delete(listener);
  };
}

function pushModal(id: string) {
  if (!openModalStack.includes(id)) {
    openModalStack.push(id);
    emitStack();
  }
}

function popModal(id: string) {
  const idx = openModalStack.indexOf(id);
  if (idx !== -1) {
    openModalStack.splice(idx, 1);
    emitStack();
  }
}

interface GameModalProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  kicker?: ReactNode;
  tone?: GameModalTone;
  size?: GameModalSize;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

/** Durée de la sortie (doit suivre `modalOut` / `backdropOut` dans GameModal.module.css). */
const EXIT_MS = 170;

/* ANIMATION : entrée et sortie en CSS (opacité + transform), jouées par la carte graphique.
   Auparavant un ressort Framer Motion recalculait la fenêtre à chaque image sur le fil principal :
   à l'ouverture, ce fil est justement occupé à construire le contenu, d'où une fenêtre qui
   « hésitait » avant d'apparaître sur téléphone. L'animation CSS démarre à la première image,
   quoi qu'il se passe côté JavaScript. */
export function GameModal({
  open,
  onClose,
  title,
  kicker,
  tone = "gold",
  size = "sm",
  children,
  footer,
  className,
}: GameModalProps) {
  const titleId = `game-modal-${useId().replaceAll(":", "")}`;
  const motionProfile = useMotionProfile();
  const animateOn = motionProfile.enabled;
  const onCloseRef = useRef(onClose);
  const wasOpenRef = useRef(false);
  onCloseRef.current = onClose;

  // Sortie animée : la fenêtre reste affichée EXIT_MS après la fermeture, avec son dernier contenu
  // (le parent vide souvent ses données en fermant).
  const [prevOpen, setPrevOpen] = useState(open);
  const [closing, setClosing] = useState(false);
  if (prevOpen !== open) {
    setPrevOpen(open);
    setClosing(!open && animateOn);
  }
  useEffect(() => {
    if (!closing) return;
    const id = window.setTimeout(() => setClosing(false), EXIT_MS);
    return () => window.clearTimeout(id);
  }, [closing]);
  const lastContent = useRef({ title, kicker, children, footer });
  if (open) lastContent.current = { title, kicker, children, footer };
  const shown = open ? { title, kicker, children, footer } : lastContent.current;

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      playGameSound("ui_modal_open");
    } else if (!open && wasOpenRef.current) {
      playGameSound("ui_modal_close");
    }
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    pushModal(titleId);
    const unregisterBack = registerModalBackHandler(titleId, () => onCloseRef.current());
    return () => {
      unregisterBack();
      popModal(titleId);
    };
  }, [open, titleId]);

  const stackIndex = useSyncExternalStore(
    subscribeStack,
    () => openModalStack.indexOf(titleId),
    () => -1,
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (openModalStack.length > 0 && openModalStack[openModalStack.length - 1] !== titleId) return;
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose, titleId]);

  if (typeof document === "undefined" || (!open && !closing)) return null;

  const zIndex = 300 + Math.max(0, stackIndex) * 12;
  const motionClass = !animateOn ? ` ${styles.still}` : closing ? ` ${styles.leaving}` : "";

  return createPortal(
    <div
      key={titleId}
      className={`${styles.backdrop}${motionClass}`}
      style={{ zIndex }}
      role="presentation"
      onClick={(event) => {
        if (!closing && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`${styles.dialog} ${styles[`tone_${tone}`]} ${styles[`size_${size}`]}${className ? ` ${className}` : ""}`}
      >
        <div className={styles.innerFrame} aria-hidden="true" />
        {animateOn && <span className={styles.openSheen} aria-hidden="true" />}
        <header className={styles.header}>
          <div className={styles.heading}>
            {shown.kicker !== undefined && <span className={styles.kicker}>{shown.kicker}</span>}
            <h2 id={titleId} className={styles.title}>{shown.title}</h2>
          </div>
          <button
            data-nj-skin="none"
            data-sound="off"
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            disabled={closing}
            aria-label="Fermer"
          >
            <span aria-hidden="true">✕</span>
          </button>
        </header>

        <div className={styles.body}>{shown.children}</div>

        {shown.footer !== undefined && <footer className={styles.footer}>{shown.footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
