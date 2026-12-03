"use client";

import {
  forwardRef,
  memo,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import type { MotionProfileMode } from "@/lib/motion";
import type { TableLayoutVariant } from "@/domain/tableExperience";
import styles from "./TableLayout.module.css";

type TableScreenEffect = "win" | "lose" | null;
export type TableSeatEdge = "bottom" | "top" | "left" | "right";

interface TableLayoutProps {
  children: ReactNode;
  activeFx?: boolean;
  paused?: boolean;
  /** Pré-montage derrière les portes de MatchLoadingScreen : reste peint mais fige les boucles CSS. */
  standby?: boolean;
  motionMode: MotionProfileMode;
  screenEffect?: TableScreenEffect;
  turnEdge?: TableSeatEdge | null;
  finalTrick?: boolean;
  /** Mode GPU léger (supprime blur/drop-shadow lourds sur mobile quand skinTextures est actif). */
  fastGpu?: boolean;
  /** Micro-zoom caméra 1,032× au 5e pli Ngata (`ngataZoom`). */
  ngataZoom?: boolean;
  /** Disposition géométrique temps réel pilotée depuis l'admin. */
  layoutVariant?: TableLayoutVariant;
  /** Largeur (px) du rail tactique droit actif (`octo_pro` desktop) pour recentrer la consigne de tour. */
  proRailWidthPx?: number;
  className?: string;
}

interface TableSurfaceProps extends HTMLAttributes<HTMLDivElement> {
  inset: string;
  ceremony?: boolean;
  finalTrick?: boolean;
  /** Active le plateau texturé WebP sculpté (`skinTextures`) au lieu de l'ovale CSS. */
  textured?: boolean;
  portrait?: boolean;
  skinImageUrl?: string | null;
  /** Inclinaison 2.5D GPU douce (`parallax25D`). */
  parallax25D?: boolean;
  /** Variante géométrique de la table (pilote la forme : ovale, squircle, octogone, 2.5D…). */
  layoutVariant?: TableLayoutVariant;
}

interface TableStatusBarProps {
  children: ReactNode;
  ariaLabel?: string;
}

interface TableStatusMessageProps {
  children: ReactNode;
  urgent?: boolean;
}

interface TableLiveRegionProps {
  message: string;
}

interface TableMenuButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  label: string;
}

interface TableTurnStatusProps {
  children: ReactNode;
  bottomOffset: number;
  motionEnabled: boolean;
}

interface TablePowerTrayProps {
  children: ReactNode;
  ariaLabel?: string;
  bottomOffset?: number;
  curved?: boolean;
}

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

/**
 * Cadre visuel « Salon Royal Épuré » de la table de jeu.
 * Toute la logique, les règles et la synchronisation restent dans TableScreen.
 */
export const TableLayout = forwardRef<HTMLDivElement, TableLayoutProps>(function TableLayout(
  {
    children,
    activeFx = false,
    paused = false,
    standby = false,
    motionMode,
    screenEffect = null,
    turnEdge,
    finalTrick = false,
    fastGpu = false,
    ngataZoom = false,
    layoutVariant = "classic",
    proRailWidthPx = 0,
    className,
  },
  ref,
) {
  const rootStyle =
    proRailWidthPx > 0
      ? ({
          "--nj-pro-rail-w": `${proRailWidthPx}px`,
          "--nj-pro-rail-half": `${Math.round(proRailWidthPx / 2)}px`,
        } as CSSProperties)
      : undefined;
  return (
    <main
      ref={ref}
      style={rootStyle}
      className={cx(
        styles.root,
        activeFx && "nj-table-active-fx",
        paused && "nj-table-paused",
        !paused && standby && "nj-table-standby",
        finalTrick && styles.finalTrickScene,
        fastGpu && styles.fastGpu,
        finalTrick && ngataZoom && styles.ngataZoomActive,
        className,
      )}
      aria-label="Table de jeu"
      aria-hidden={paused || undefined}
      inert={paused || undefined}
      data-motion-level={motionMode}
      data-screen-effect={screenEffect ?? undefined}
      data-turn-edge={turnEdge ?? undefined}
      data-fast-gpu={fastGpu ? "true" : undefined}
      data-ngata-zoom={finalTrick && ngataZoom ? "true" : undefined}
      data-layout-variant={layoutVariant}
    >
      {/* Filigrane discret des 4 enseignes dans les angles de la salle */}
      <div className={styles.roomWatermarks} aria-hidden="true">
        <span className={styles.wmTL}>♠</span>
        <span className={styles.wmTR}>♥</span>
        <span className={styles.wmBL}>♦</span>
        <span className={styles.wmBR}>♣</span>
      </div>

      {/* Projecteur de tour doré qui bascule vers le joueur actif (piloté par prop ou par TableTurnSpotlight externe) */}
      {turnEdge !== undefined && (
        <div
          className={cx(
            styles.turnSpotlight,
            turnEdge && styles[`spot_${turnEdge}`],
          )}
          aria-hidden="true"
        />
      )}

      {children}
    </main>
  );
});

export const TableTurnSpotlight = memo(function TableTurnSpotlight({
  edge,
}: {
  edge: TableSeatEdge | null;
}) {
  return (
    <div
      className={cx(styles.turnSpotlight, edge && styles[`spot_${edge}`])}
      data-turn-edge={edge ?? undefined}
      aria-hidden="true"
    />
  );
});

export const TableSurface = memo(forwardRef<HTMLDivElement, TableSurfaceProps>(function TableSurface(
  {
    inset,
    ceremony = false,
    finalTrick = false,
    textured = false,
    portrait = false,
    skinImageUrl,
    parallax25D = false,
    layoutVariant = "classic",
    className,
    style,
    children,
    ...props
  },
  ref,
) {
  if (textured) {
    const resolvedSrc =
      skinImageUrl?.trim() || (portrait ? "/assets/njambo/table-portrait.webp" : "/assets/njambo/table-oval.webp");
    return (
      <div
        {...props}
        ref={ref}
        data-table-skin="textured"
        data-layout-variant={layoutVariant}
        data-parallax-25d={parallax25D || layoutVariant === "perspective_25d" ? "true" : undefined}
        className={cx(
          styles.surfaceTextured,
          ceremony && "nj-table-image-ceremony",
          finalTrick && styles.surfaceTexturedFinal,
          (parallax25D || layoutVariant === "perspective_25d") && styles.surfaceParallax25D,
          className,
        )}
        style={{ ...style, inset }}
        aria-hidden="true"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- texture WebP sculptée pré-cuite 60 fps */}
        <img src={resolvedSrc} alt="" decoding="async" draggable={false} className={styles.surfaceTextureImg} />
        <span className={styles.surfaceTextureRim} />
        {layoutVariant === "diamond_sabot" && <span className={styles.arenaCenterRing} />}
        {finalTrick && <span className={styles.surfaceTextureNgata} />}
        {children}
      </div>
    );
  }

  return (
    <div
      {...props}
      ref={ref}
      data-layout-variant={layoutVariant}
      data-parallax-25d={parallax25D || layoutVariant === "perspective_25d" ? "true" : undefined}
      className={cx(
        styles.surface,
        ceremony && "nj-table-image-ceremony",
        finalTrick && styles.surfaceFinal,
        (parallax25D || layoutVariant === "perspective_25d") && styles.surfaceParallax25D,
        className,
      )}
      style={{ ...style, inset }}
      aria-hidden="true"
    >
      {/* Filet laiton + 4 rivets sur le rebord en acajou */}
      <span className={styles.railBevel} />
      <span className={cx(styles.rivet, styles.rivetTL)} />
      <span className={cx(styles.rivet, styles.rivetTR)} />
      <span className={cx(styles.rivet, styles.rivetBL)} />
      <span className={cx(styles.rivet, styles.rivetBR)} />

      {/* Feutre émeraude profond + couture or + reflet doux */}
      <div className={styles.feltBed}>
        <span className={styles.feltStitch} />
        {layoutVariant === "diamond_sabot" && <span className={styles.arenaCenterRing} />}
        <span className={styles.feltSheen} />
        {children}
      </div>
    </div>
  );
}));

export const TableStatusBar = memo(function TableStatusBar({ children, ariaLabel = "État de la manche" }: TableStatusBarProps) {
  return (
    <header className={styles.statusBar} aria-label={ariaLabel}>
      {children}
    </header>
  );
});

export const TableStatusMessage = memo(function TableStatusMessage({ children, urgent = false }: TableStatusMessageProps) {
  return (
    <div
      className={styles.statusMessage}
      role={urgent ? "alert" : "status"}
      aria-live={urgent ? "assertive" : "polite"}
      aria-atomic="true"
    >
      {children}
    </div>
  );
});

/** Une seule sortie vocale pour les moments transitoires, même si les effets sont coupés. */
export const TableLiveRegion = memo(function TableLiveRegion({ message }: TableLiveRegionProps) {
  return (
    <p className={styles.liveRegion} role="status" aria-live="polite" aria-atomic="true">
      {message}
    </p>
  );
});

export const TableMenuButton = memo(function TableMenuButton({ label, className, children, ...props }: TableMenuButtonProps) {
  return (
    <button
      {...props}
      data-nj-skin="none"
      type="button"
      className={cx(styles.menuButton, className)}
      aria-label={label}
    >
      {children}
    </button>
  );
});

export const TableTurnStatus = memo(function TableTurnStatus({ children, bottomOffset, motionEnabled }: TableTurnStatusProps) {
  return (
    <div
      className={cx(styles.turnStatus, "nj-turn-prompt", motionEnabled && styles.turnStatusMotion)}
      style={{ "--nj-table-turn-offset": `${bottomOffset}px` } as CSSProperties}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {children}
    </div>
  );
});

export const TablePowerTray = memo(function TablePowerTray({
  children,
  ariaLabel = "Cartes pouvoir",
  bottomOffset,
  curved = false,
}: TablePowerTrayProps) {
  return (
    <div
      className={cx(styles.powerTray, curved && styles.powerTrayCurved)}
      role="group"
      aria-label={ariaLabel}
      style={
        bottomOffset !== undefined
          ? ({ "--nj-power-tray-bottom": `${bottomOffset}px` } as CSSProperties)
          : undefined
      }
    >
      {children}
    </div>
  );
});
