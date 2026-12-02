"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { doc, onSnapshot } from "@/lib/firestoreClient";
import { calculateEnergy, rankTier, type PlayerEconomy, type StoredPack } from "@/domain";
import { generateSecureId } from "@/lib/cryptoUtils";
import { db } from "@/lib/firebase";
import { backendCallable } from "@/lib/backendCallable";
import { subscribePlayerDoc } from "@/lib/playerDocStore";
import { useAuth } from "@/hooks/useAuth";

interface PublicEconomy {
  nkap: number;
  cauris: number;
  energy: ReturnType<typeof calculateEnergy>;
  daily: PlayerEconomy["daily"];
  debtCauris: number;
  spendingBlocked: boolean;
  minigames: NonNullable<PlayerEconomy["minigames"]>;
  minigameSession: PlayerEconomy["minigameSession"] | null;
}

interface PlayerRank {
  crowns: number;
  badge: ReturnType<typeof rankTier>;
  placementMatchesRemaining: number;
}

export interface InventoryState {
  tickets?: Partial<Record<"bronze" | "argent" | "or", number>>;
  cards?: Record<string, { unlockedAt?: number; rarity?: string }>;
  boosterBooks?: Record<string, number>;
  energyPasses?: Record<string, number>;
  packs?: StoredPack[];
  equippedCards?: string[];
  cosmetics?: string[];
  [key: string]: unknown;
}

interface EconomyContextValue {
  economy: PublicEconomy | null;
  inventory: InventoryState;
  rank: PlayerRank;
  pendingBoosterOpening: { openingId: string; boosterId: string; positions: number[] } | null;
  clearPendingBoosterOpening: () => void;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  command: <T = unknown>(name: string, payload?: Record<string, unknown>) => Promise<T>;
}

const EconomyContext = createContext<EconomyContextValue | null>(null);
const InventoryContext = createContext<InventoryState | null>(null);

function idempotencyKey(prefix: string) {
  return `${prefix}_${generateSecureId(24)}`;
}

export function sameAvailableEnergy(
  a: ReturnType<typeof calculateEnergy>,
  b: ReturnType<typeof calculateEnergy>,
): boolean {
  return (
    a.available === b.available &&
    a.unlimited === b.unlimited &&
    a.unlimitedUntil === b.unlimitedUntil &&
    a.nextUnitAt === b.nextUnitAt
  );
}

export function EconomyProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [economy, setEconomy] = useState<PublicEconomy | null>(null);
  const [rawEnergy, setRawEnergy] = useState<PlayerEconomy["energy"] | null>(null);
  const [inventory, setInventory] = useState<InventoryState>({});
  const [rank, setRank] = useState<PlayerRank>({ crowns: 1_000, badge: rankTier(1_000), placementMatchesRemaining: 5 });
  const [pendingBoosterOpening, setPendingBoosterOpening] = useState<EconomyContextValue["pendingBoosterOpening"]>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const clearPendingBoosterOpening = useCallback(() => setPendingBoosterOpening(null), []);

  const command = useCallback(async <T,>(name: string, payload: Record<string, unknown> = {}) => {
    const call = backendCallable<Record<string, unknown>, T>(name);
    const result = await call({ ...payload, idempotencyKey: payload.idempotencyKey ?? idempotencyKey(name) });
    const data = result.data as Record<string, unknown> | null | undefined;
    if (name === "chooseBoosterCard") setPendingBoosterOpening(null);
    if (name === "openBoosterBook" && data && typeof data.openingId === "string" && data.status === "awaiting_choice") {
      setPendingBoosterOpening({
        openingId: data.openingId,
        boosterId: String(payload.boosterId ?? ""),
        positions: Array.isArray(data.positions) ? (data.positions as number[]) : Array.from({ length: 9 }, (_, i) => i),
      });
    }
    if (data && typeof data === "object") {
      const maybeEco = data.economy as Record<string, unknown> | undefined;
      if (
        maybeEco &&
        typeof maybeEco === "object" &&
        "nkap" in maybeEco &&
        maybeEco.energy &&
        typeof maybeEco.energy === "object" &&
        "available" in (maybeEco.energy as object)
      ) {
        setEconomy(maybeEco as unknown as PublicEconomy);
      }
      if (data.inventory && typeof data.inventory === "object") {
        setInventory(data.inventory as InventoryState);
      }
    }
    return result.data;
  }, []);

  const refresh = useCallback(async () => {
    if (!user || user.isAnonymous) return;
    setLoading(true);
    setError(null);
    try {
      await command("ensurePlayerProfile", { name: user.name, emoji: user.emoji });
      const result = await command<{ economy: PublicEconomy; inventory: InventoryState; player: { crowns?: number; placementMatchesRemaining?: number }; pendingBoosterOpening: EconomyContextValue["pendingBoosterOpening"] }>("getPlayerEconomy");
      setEconomy(result.economy);
      setInventory(result.inventory);
      setPendingBoosterOpening(result.pendingBoosterOpening);
      const crowns = Number(result.player.crowns ?? 1_000);
      setRank({ crowns, badge: rankTier(crowns), placementMatchesRemaining: Number(result.player.placementMatchesRemaining ?? 5) });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ECONOMY_UNAVAILABLE");
    } finally {
      setLoading(false);
    }
  }, [command, user]);

  useEffect(() => {
    if (!user || user.isAnonymous) {
      setEconomy(null); setRawEnergy(null); setInventory({});
      return;
    }
    void refresh();
    const unsubEconomy = onSnapshot(doc(db, "economies", user.uid), (snapshot) => {
      if (!snapshot.exists()) return;
      const value = snapshot.data() as PlayerEconomy;
      setRawEnergy(value.energy);
      setEconomy({
        nkap: value.nkap, cauris: value.cauris, energy: calculateEnergy(value.energy), daily: value.daily,
        debtCauris: value.debtCauris ?? 0, spendingBlocked: value.spendingBlocked === true,
        minigames: value.minigames ?? { day: null, plays: {} }, minigameSession: value.minigameSession ?? null,
      });
    });
    const unsubInventory = onSnapshot(doc(db, "inventories", user.uid), (snapshot) => setInventory((snapshot.data() ?? {}) as InventoryState));
    const unsubPlayer = subscribePlayerDoc(user.uid, (snapshot) => {
      const crowns = Number(snapshot.get("crowns") ?? 1_000);
      const placementMatchesRemaining = Number(snapshot.get("placementMatchesRemaining") ?? 5);
      setRank((prev) =>
        prev.crowns === crowns && prev.placementMatchesRemaining === placementMatchesRemaining
          ? prev
          : { crowns, badge: rankTier(crowns), placementMatchesRemaining },
      );
    });
    return () => { unsubEconomy(); unsubInventory(); unsubPlayer(); };
  }, [refresh, user]);

  useEffect(() => {
    if (!rawEnergy) return;
    const timer = setInterval(() => {
      setEconomy((current) => {
        if (!current) return current;
        const nextEnergy = calculateEnergy(rawEnergy);
        if (sameAvailableEnergy(current.energy, nextEnergy)) return current;
        return { ...current, energy: nextEnergy };
      });
    }, 15_000);
    return () => clearInterval(timer);
  }, [rawEnergy]);

  const value = useMemo(
    () => ({ economy, inventory, rank, pendingBoosterOpening, clearPendingBoosterOpening, loading, error, refresh, command }),
    [economy, inventory, rank, pendingBoosterOpening, clearPendingBoosterOpening, loading, error, refresh, command],
  );
  return (
    <EconomyContext.Provider value={value}>
      <InventoryContext.Provider value={inventory}>{children}</InventoryContext.Provider>
    </EconomyContext.Provider>
  );
}

export function useEconomy() {
  const value = useContext(EconomyContext);
  if (!value) throw new Error("useEconomy doit être utilisé sous <EconomyProvider>");
  return value;
}

/** Variante tolérante pour les écrans ou tests montés hors <EconomyProvider>. */
export function useOptionalEconomy() {
  return useContext(EconomyContext);
}

export function useInventory() {
  const value = useContext(InventoryContext);
  if (!value) throw new Error("useInventory doit être utilisé sous <EconomyProvider>");
  return value;
}
