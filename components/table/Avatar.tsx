"use client";

import { memo, useEffect, useRef, useState } from "react";
import { T } from "@/config/theme";
import { POWER_CARDS_BY_ID } from "@/config/powerCards";
import { CATEGORY_MOTIF_PALETTE } from "@/components/power/PowerCardMotif";
import { PowerCardFrame } from "@/components/power/PowerCardFrame";
import { AvatarIllustration } from "@/components/ui/Art";
import { useRegisterZone, type ZoneKey } from "@/components/table/zones/ZoneRegistry";
import type { Player, PowerCardId } from "@/types/game";

export interface OpponentPowerSlot {
  /** Renseigné une fois la carte jouée / révélée devant la table. */
  revealedCardId?: PowerCardId;
  used?: boolean;
}

interface AvatarProps {
  p: Player;
  active: boolean;
  seconds: number;
  turnSeconds: number;
  size?: number;
  /** Siège (pour l'enregistrement du handle timer). */
  seatIdx?: number;
  /** Capsule horizontale compacte (idéale pour ton propre siège en portrait ou les dispositions compactes). */
  compactHorizontal?: boolean;
  /** Affiche une pastille discrète du nombre de cartes restantes sur l'avatar adverse. */
  showCardCount?: boolean;
  /** Mode dev temps illimité (affiche ∞ sur le badge timer). */
  unlimitedTime?: boolean;
  /** Mini-cartes pouvoir discrètes des adversaires (dos Ndop ou révélée si jouée). */
  opponentPowers?: OpponentPowerSlot[];
}

type AuraStyle = "shield" | "mask" | "totem" | "lucky";

const AURA_EMOJI: Record<AuraStyle, string> = {
  shield: "🛡️",
  mask: "🎭",
  totem: "🗿",
  lucky: "🍀",
};

/** Formatage compact du solde Nkap sur la table (ex. 12 500 → « 12,5k », 1 200 000 → « 1,2M »). */
export function compactNkap(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "−" : "";
  if (abs >= 1_000_000) {
    const v = (abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1).replace(/\.0$/, "").replace(".", ",");
    return `${sign}${v}M`;
  }
  if (abs >= 10_000) {
    const v = (abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1).replace(/\.0$/, "").replace(".", ",");
    return `${sign}${v}k`;
  }
  return `${sign}${Math.round(abs).toLocaleString("fr-FR")}`;
}

export const Avatar = memo(function Avatar({
  p,
  active,
  seconds,
  turnSeconds,
  size = 54,
  seatIdx,
  compactHorizontal = false,
  showCardCount = false,
  unlimitedTime = false,
  opponentPowers,
}: AvatarProps) {
  const S = compactHorizontal ? Math.min(size, 44) : size;
  const ringStrokeW = compactHorizontal ? 3.6 : 4.2;
  const R = S / 2 - ringStrokeW / 2 - 0.5;
  const C = 2 * Math.PI * R;
  const totalTurnSec = Math.max(1, turnSeconds);
  const frac = active
    ? unlimitedTime
      ? 1
      : Math.max(0, Math.min(1, seconds / totalTurnSec))
    : 0;

  const [flash, setFlash] = useState<"gain" | "loss" | null>(null);
  const [floatDiff, setFloatDiff] = useState<number | null>(null);
  const prevBalance = useRef(p.balance);

  /* ── Effets pilotés par le handle timer (moteur des pouvoirs) ── */
  const rootRef = useRef<HTMLDivElement>(null);
  const [frozen, setFrozen] = useState(false);
  const [timerDelta, setTimerDelta] = useState<{ key: string; seconds: number } | null>(null);
  const [aura, setAura] = useState<AuraStyle | null>(null);
  const freezeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deltaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const balancePulseRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* ── Contour minuteur fluide (réduit en continu autour de l'icône sans gel d'1 s au départ) ── */
  const progressCircleRef = useRef<SVGCircleElement>(null);
  const prevTickRef = useRef<{ active: boolean; seconds: number }>({ active: false, seconds });
  useEffect(() => {
    const circle = progressCircleRef.current;
    const prev = prevTickRef.current;
    prevTickRef.current = { active, seconds };
    if (!active || !circle) return;

    const currentOffset = C * (1 - frac);
    if (unlimitedTime || frozen || seconds <= 0) {
      circle.style.transition = "stroke 260ms ease";
      circle.style.strokeDashoffset = `${currentOffset}`;
      return;
    }

    const nextFrac = Math.max(0, (seconds - 1) / totalTurnSec);
    const nextOffset = C * (1 - nextFrac);
    const isFreshTurn = !prev.active || seconds > prev.seconds || seconds === totalTurnSec;
    if (isFreshTurn) {
      circle.style.transition = "none";
      circle.style.strokeDashoffset = `${currentOffset}`;
      // Force le navigateur à prendre le point de départ avant la transition continue.
      circle.getBoundingClientRect();
    }
    const raf = requestAnimationFrame(() => {
      if (!progressCircleRef.current) return;
      progressCircleRef.current.style.transition = "stroke-dashoffset 1000ms linear, stroke 260ms ease";
      progressCircleRef.current.style.strokeDashoffset = `${nextOffset}`;
    });
    return () => cancelAnimationFrame(raf);
  }, [active, seconds, totalTurnSec, unlimitedTime, frozen, C, frac]);

  useRegisterZone(seatIdx !== undefined ? (`timer:${seatIdx}` as ZoneKey) : undefined, {
    getRect: () => rootRef.current?.getBoundingClientRect() ?? null,
    getElement: () => rootRef.current,
    showFreeze: (durationMs: number) => {
      setFrozen(true);
      if (freezeTimerRef.current) clearTimeout(freezeTimerRef.current);
      freezeTimerRef.current = setTimeout(() => setFrozen(false), durationMs);
    },
    showDelta: (deltaSeconds: number) => {
      setTimerDelta({ key: `delta-${Date.now()}`, seconds: deltaSeconds });
      if (deltaTimerRef.current) clearTimeout(deltaTimerRef.current);
      deltaTimerRef.current = setTimeout(() => setTimerDelta(null), 1600);
    },
    showAura: (style: AuraStyle | null) => setAura(style),
    // Modèles d'animation : même éclat que lors d'un gain réel.
    pulseBalance: (durationMs: number) => {
      setFlash("gain");
      if (balancePulseRef.current) clearTimeout(balancePulseRef.current);
      balancePulseRef.current = setTimeout(() => setFlash(null), durationMs);
    },
  });

  useEffect(() => {
    return () => {
      if (freezeTimerRef.current) clearTimeout(freezeTimerRef.current);
      if (deltaTimerRef.current) clearTimeout(deltaTimerRef.current);
      if (balancePulseRef.current) clearTimeout(balancePulseRef.current);
    };
  }, []);

  useEffect(() => {
    if (p.balance !== prevBalance.current) {
      const diff = p.balance - prevBalance.current;
      if (diff > 0) setFlash("gain");
      else if (diff < 0) setFlash("loss");
      prevBalance.current = p.balance;
      setFloatDiff(diff);
      const t = setTimeout(() => {
        setFlash(null);
        setFloatDiff(null);
      }, 800);
      return () => clearTimeout(t);
    }
  }, [p.balance]);

  const urgent = active && !unlimitedTime && seconds <= 5 && !frozen;
  const ringStroke = frozen
    ? "#7fd6ff"
    : urgent
      ? "#ff4772"
      : !unlimitedTime && frac <= 0.55
        ? "#ffcf40"
        : "#1de4be";
  const iconInset = Math.ceil(ringStrokeW);

  const avatarOrb = (
    <div
      title={active ? (unlimitedTime ? "Temps illimité" : `Temps restant : ${seconds}s`) : undefined}
      style={{ position: "relative", width: S, height: S, flex: "0 0 auto" }}
    >
      <span style={{ position: "absolute", inset: iconInset }}>
        <AvatarIllustration seed={p.emoji || p.name} size={S - iconInset * 2} active={active} />
      </span>
      <svg
        width={S}
        height={S}
        data-avatar-timer-ring="true"
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 2,
          transform: "rotate(-90deg)",
          pointerEvents: "none",
          overflow: "visible",
        }}
      >
        <circle
          cx={S / 2}
          cy={S / 2}
          r={R}
          fill="none"
          stroke={active ? ringStroke : "rgba(255, 240, 195, 0.22)"}
          strokeOpacity={active ? 0.22 : 1}
          strokeWidth={active ? ringStrokeW : 2}
          style={active ? { transition: "stroke .26s ease" } : undefined}
        />
        {active && (
          <circle
            ref={progressCircleRef}
            cx={S / 2}
            cy={S / 2}
            r={R}
            fill="none"
            stroke={ringStroke}
            strokeWidth={ringStrokeW}
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - frac)}
            style={{ transition: "stroke-dashoffset 1s linear, stroke .26s ease" }}
          />
        )}
      </svg>

      {/* Cosmétiques (phase 5) : cadre par-dessus l'avatar, badge en bas à droite. */}
      {p.cosmetics?.avatarFrame?.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- image uploadée depuis l'admin (URL du VPS)
        <img src={p.cosmetics.avatarFrame.imageUrl} alt="" aria-hidden="true" className="nj-avatar-frame" />
      )}
      {p.cosmetics?.badge?.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={p.cosmetics.badge.imageUrl} alt={p.cosmetics.badge.name} title={p.cosmetics.badge.name} className="nj-avatar-badge" />
      )}

      {/* Gel du timer (Sable du Temps) */}
      {frozen && (
        <span className="nj-timer-frozen" aria-label="Timer gelé">
          ❄️
        </span>
      )}

      {/* Aura persistante (bouclier, masque, totem, chance) */}
      {aura && (
        <>
          <span className={`nj-avatar-aura-field nj-avatar-aura-field-${aura}`} aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className={`nj-avatar-aura nj-avatar-aura-${aura}`} aria-label={`Protection ${aura}`}>
            {AURA_EMOJI[aura]}
          </span>
        </>
      )}

      {/* Delta de temps flottant (+8s / −3s) */}
      {timerDelta && (
        <span
          key={timerDelta.key}
          className="float-up nj-timer-delta"
          style={{ color: timerDelta.seconds >= 0 ? T.good : T.bad }}
        >
          {timerDelta.seconds >= 0 ? `+${timerDelta.seconds}s` : `${timerDelta.seconds}s`}
        </span>
      )}

      {showCardCount && !p.isYou && p.hand.length > 0 && (
        <span
          aria-label={`${p.hand.length} carte(s) en main`}
          style={{
            position: "absolute",
            right: -3,
            bottom: -3,
            minWidth: 16,
            height: 16,
            padding: "0 3px",
            borderRadius: 999,
            background: "#081c17",
            border: "1px solid #1de4be",
            color: "#78ffdf",
            fontSize: 9,
            fontWeight: 950,
            display: "grid",
            placeItems: "center",
            boxShadow: "0 2px 6px rgba(0, 0, 0, 0.55)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {p.hand.length}
        </span>
      )}

      {/* Indicateur discret de réflexion (•••) quand c'est le tour d'un adversaire / IA */}
      {active && !p.isYou && !frozen && (
        <span
          aria-hidden="true"
          data-thinking-dots="true"
          style={{
            position: "absolute",
            top: -5,
            right: -6,
            zIndex: 4,
            display: "inline-flex",
            alignItems: "center",
            gap: 2,
            padding: "3px 5px",
            borderRadius: 999,
            background: "rgba(8, 22, 18, 0.94)",
            border: `1px solid ${ringStroke}`,
            boxShadow: "0 2px 6px rgba(0, 0, 0, 0.55)",
          }}
        >
          {[0, 1, 2].map((dot) => (
            <span
              key={dot}
              style={{
                width: 3.5,
                height: 3.5,
                borderRadius: "50%",
                background: ringStroke,
                animation: `njThinkDot 1.1s ease-in-out ${dot * 180}ms infinite`,
              }}
            />
          ))}
        </span>
      )}

      {/* Alerte numérique discrète uniquement dans les 5 dernières secondes (sinon le contour suffit) */}
      {urgent && !compactHorizontal && (
        <div
          aria-label={`Temps restant : ${seconds}s`}
          style={{
            position: "absolute",
            bottom: -6,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 4,
            minWidth: 22,
            textAlign: "center",
            background: "#7d102b",
            color: "#fff9e6",
            border: "1.5px solid #ff4772",
            fontSize: 9.5,
            fontWeight: 950,
            borderRadius: 999,
            padding: "0 5px",
            boxShadow: "0 2px 8px rgba(0, 0, 0, 0.6), 0 0 10px rgba(255, 71, 114, 0.5)",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {seconds}
        </div>
      )}
    </div>
  );

  if (compactHorizontal) {
    return (
      <div
        ref={rootRef}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 7,
          padding: "3px 9px 3px 3px",
          borderRadius: 999,
          border: `1.5px solid ${active ? ringStroke : "rgba(255, 214, 96, 0.34)"}`,
          background: active
            ? "linear-gradient(125deg, rgba(46, 30, 14, 0.95), rgba(9, 20, 16, 0.95))"
            : "rgba(8, 19, 16, 0.92)",
          boxShadow: active
            ? `0 6px 18px rgba(0, 0, 0, 0.56), 0 0 16px ${ringStroke}42`
            : "0 6px 14px rgba(0, 0, 0, 0.44)",
          transition: "border-color 220ms ease",
        }}
      >
        {avatarOrb}
        <div style={{ display: "grid", gap: 1, lineHeight: 1.05, position: "relative" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <span
              style={{
                maxWidth: 74,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                fontSize: 11,
                fontWeight: 900,
                color: "#fffaf0",
              }}
            >
              {p.name}
            </span>
            {urgent && (
              <span
                aria-label={`Temps restant : ${seconds}s`}
                style={{
                  padding: "0 5px",
                  borderRadius: 999,
                  background: "#8a1230",
                  border: "1px solid #ff4772",
                  fontSize: 9.5,
                  fontWeight: 950,
                  color: "#ffd0dc",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {seconds}s
              </span>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <div
              style={{
                fontSize: 10,
                color: "#ffe27a",
                fontWeight: 850,
                fontVariantNumeric: "tabular-nums",
                animation:
                  flash === "gain"
                    ? "balanceFlashGain 0.6s ease both"
                    : flash === "loss"
                      ? "balanceFlashLoss 0.6s ease both"
                      : "none",
              }}
            >
              {compactNkap(p.balance)}
            </div>
            {opponentPowers && opponentPowers.length > 0 && (
              <span
                aria-label={`${p.name} : ${opponentPowers.filter((s) => !s.used).length} pouvoir(s) en réserve`}
                style={{ display: "inline-flex", alignItems: "center" }}
              >
                {opponentPowers.map((slot, idx) => (
                  <span
                    key={idx}
                    style={{
                      width: 10,
                      height: 14,
                      marginLeft: idx === 0 ? 0 : -2,
                      borderRadius: 2.5,
                      border: "1px solid rgba(255, 214, 96, 0.58)",
                      background: slot.used
                        ? "rgba(18, 71, 60, 0.72)"
                        : "linear-gradient(165deg, #2b1a42, #100918)",
                      opacity: slot.used ? 0.55 : 0.96,
                      display: "grid",
                      placeItems: "center",
                      fontSize: 7,
                      color: "#78ffdf",
                      fontWeight: 950,
                    }}
                  >
                    {slot.used ? "✓" : ""}
                  </span>
                ))}
              </span>
            )}
          </div>
          {floatDiff != null && floatDiff !== 0 && (
            <div
              className="float-up"
              style={{
                position: "absolute",
                left: "50%",
                top: -14,
                transform: "translateX(-50%)",
                fontSize: 10,
                fontWeight: 900,
                whiteSpace: "nowrap",
                color: floatDiff > 0 ? T.good : T.bad,
              }}
            >
              {floatDiff > 0 ? "+" : ""}
              {compactNkap(floatDiff)}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 3,
        minWidth: S + 24,
      }}
    >
      {avatarOrb}
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          padding: "2px 8px",
          borderRadius: 999,
          border: `1px solid ${active ? "rgba(255, 214, 96, 0.56)" : "rgba(255, 240, 195, 0.16)"}`,
          background: "rgba(8, 18, 15, 0.84)",
          boxShadow: "0 4px 10px rgba(0, 0, 0, 0.44)",
        }}
      >
        <div
          style={{
            maxWidth: 82,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            fontSize: 10.5,
            fontWeight: 850,
            color: "#fffaf0",
            lineHeight: 1.15,
          }}
        >
          {p.name}
        </div>
        <div
          style={{
            fontSize: 9.5,
            color: "#ffe27a",
            fontWeight: 850,
            lineHeight: 1.1,
            fontVariantNumeric: "tabular-nums",
            animation:
              flash === "gain"
                ? "balanceFlashGain 0.6s ease both"
                : flash === "loss"
                  ? "balanceFlashLoss 0.6s ease both"
                  : "none",
          }}
        >
          {compactNkap(p.balance)}
        </div>
        {floatDiff != null && floatDiff !== 0 && (
          <div
            className="float-up"
            style={{
              position: "absolute",
              left: "50%",
              top: -12,
              transform: "translateX(-50%)",
              fontSize: 10,
              fontWeight: 900,
              whiteSpace: "nowrap",
              color: floatDiff > 0 ? T.good : T.bad,
            }}
          >
            {floatDiff > 0 ? "+" : ""}
            {compactNkap(floatDiff)}
          </div>
        )}
      </div>

      {/* Mini cartes Pouvoir discrètes des adversaires (dos Ndop ou révélée si déjà jouée) */}
      {opponentPowers && opponentPowers.length > 0 && (
        <div
          aria-label={`${p.name} : ${opponentPowers.filter((s) => !s.used).length} pouvoir(s) en réserve`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            marginTop: 1,
          }}
        >
          {opponentPowers.map((slot, idx) => {
            const def = slot.revealedCardId ? POWER_CARDS_BY_ID[slot.revealedCardId] : undefined;
            const pal = def ? CATEGORY_MOTIF_PALETTE[def.category] : null;
            const mid = (opponentPowers.length - 1) / 2;
            const rot = (idx - mid) * 8;
            return (
              <span
                key={idx}
                title={def ? `${def.name} (utilisée)` : "Carte pouvoir cachée"}
                style={{
                  position: "relative",
                  width: 15,
                  height: 21,
                  marginLeft: idx === 0 ? 0 : -3,
                  borderRadius: 3.5,
                  overflow: "hidden",
                  transform: `rotate(${rot}deg)`,
                  opacity: slot.used ? 0.56 : 0.94,
                  background: pal
                    ? `linear-gradient(170deg, ${pal.clothTop}, ${pal.clothBot})`
                    : "linear-gradient(165deg, #271a3a, #100918)",
                  border: pal ? "0" : "1px solid rgba(255, 214, 96, 0.45)",
                  boxShadow: pal
                    ? `0 2px 6px rgba(0, 0, 0, 0.55), 0 0 6px ${pal.glow}`
                    : "0 2px 6px rgba(0, 0, 0, 0.55)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                {def ? (
                  <>
                    <PowerCardFrame
                      category={def.category}
                      rarity={def.rarity}
                      art={def.art}
                      cardBorder={def.border}
                      className="nj-opp-power-motif"
                      compact
                      disableParticles
                    />
                    {slot.used && (
                      <span
                        style={{
                          position: "absolute",
                          inset: 0,
                          background: "rgba(5, 10, 9, 0.42)",
                          display: "grid",
                          placeItems: "center",
                          color: "#78ffdf",
                          fontSize: 9,
                          fontWeight: 950,
                        }}
                      >
                        ✓
                      </span>
                    )}
                  </>
                ) : (
                  <svg viewBox="0 0 24 34" width="100%" height="100%" aria-hidden="true">
                    <path
                      d="M3 6 L8 2 L12 6 L16 2 L21 6 M3 28 L8 32 L12 28 L16 32 L21 28"
                      fill="none"
                      stroke="#ffcf40"
                      strokeWidth="1.2"
                      opacity="0.72"
                    />
                    <polygon
                      points="12,9 18,17 12,25 6,17"
                      fill="rgba(255, 207, 64, 0.22)"
                      stroke="#ffe573"
                      strokeWidth="1.2"
                    />
                  </svg>
                )}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
});
