"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";

export type ToastType = "success" | "error";

export type ToastAction = { label: string; testId?: string; onPress: () => void };

export type Toast = {
  id: number;
  message: string;
  type: ToastType;
  leaving: boolean;
  /** One thing that can be done about it, for as long as it is there. */
  action?: ToastAction;
  /** What it is about: a newer one about the same takes its place, and they do not pile up over what is being read. */
  about?: string;
};

type ToastContextValue = {
  toasts: Toast[];
  addToast: (message: string, type?: ToastType, action?: ToastAction, about?: string) => void;
  dismissToast: (id: number) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

const VISIBLE_DURATION_MS = 3500;
/** Long enough to look at what was made before deciding. */
const ACTION_DURATION_MS = 20_000;
const EXIT_DURATION_MS = 200;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(0);

  const removeToast = useCallback((id: number) => {
    setToasts((current) => current.filter((t) => t.id !== id));
  }, []);

  const dismissToast = useCallback(
    (id: number) => {
      setToasts((current) =>
        current.map((t) => (t.id === id ? { ...t, leaving: true } : t))
      );
      setTimeout(() => removeToast(id), EXIT_DURATION_MS);
    },
    [removeToast]
  );

  const addToast = useCallback(
    (message: string, type: ToastType = "success", action?: ToastAction, about?: string) => {
      const id = nextId.current++;
      setToasts((current) => [...current.filter((t) => !about || t.about !== about), { id, message, type, leaving: false, ...(action ? { action } : {}), ...(about ? { about } : {}) }]);
      setTimeout(() => dismissToast(id), action ? ACTION_DURATION_MS : VISIBLE_DURATION_MS);
    },
    [dismissToast]
  );

  return (
    <ToastContext.Provider value={{ toasts, addToast, dismissToast }}>
      {children}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return ctx;
}
