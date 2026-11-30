"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { normalizeStoredSettings } from "@/lib/settingsStorage";

export type MotionQualityPreference = "auto" | "performance" | "balanced" | "quality";

interface SettingsContextValue {
  animationsOn: boolean;
  setAnimationsOn: (enabled: boolean) => void;
  motionQuality: MotionQualityPreference;
  setMotionQuality: (quality: MotionQualityPreference) => void;
  tableSocialOn: boolean;
  setTableSocialOn: (enabled: boolean) => void;
}

const STORAGE_KEY = "njambo-settings-v1";
const SettingsContext = createContext<SettingsContextValue | null>(null);

function loadSettings(): Pick<SettingsContextValue, "animationsOn" | "motionQuality" | "tableSocialOn"> {
  if (typeof window === "undefined") return { animationsOn: true, motionQuality: "auto", tableSocialOn: true };
  try {
    return normalizeStoredSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"));
  } catch {
    return { animationsOn: true, motionQuality: "auto", tableSocialOn: true };
  }
}

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(loadSettings);

  const update = useCallback((patch: Partial<typeof state>) => {
    setState((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* stockage indisponible */
      }
      return next;
    });
  }, []);

  const setAnimationsOn = useCallback((enabled: boolean) => update({ animationsOn: enabled }), [update]);
  const setMotionQuality = useCallback((quality: MotionQualityPreference) => update({ motionQuality: quality }), [update]);
  const setTableSocialOn = useCallback((enabled: boolean) => update({ tableSocialOn: enabled }), [update]);

  const value = useMemo(
    () => ({
      animationsOn: state.animationsOn,
      setAnimationsOn,
      motionQuality: state.motionQuality,
      setMotionQuality,
      tableSocialOn: state.tableSocialOn,
      setTableSocialOn,
    }),
    [state, setAnimationsOn, setMotionQuality, setTableSocialOn],
  );
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings(): SettingsContextValue {
  const value = useContext(SettingsContext);
  if (!value) throw new Error("useSettings doit être utilisé sous SettingsProvider");
  return value;
}
