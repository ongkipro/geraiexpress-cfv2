import type { OpsIcon } from "@shared/components/admin/operational-status"
import { api } from "./api"

// The topbar status icon and `/sistem` share this cache key and loader; kept out of the page module so the console
// shell does not pull the whole `/sistem` page into the first bundle (TASK-747).
export const OWNER_OPS_KEY = "gx:ops-status:owner:v1"
export const loadOwnerOps = async (): Promise<OpsIcon | null> => (await api<{ icon: OpsIcon }>("/sistem/kesehatan")).icon

/**
 * The look of the health banner. Work for today is amber although the topbar icon counts faults only (`tone`); a signal
 * without data is neutral, as on Ringkasan: green means that every signal is healthy (DEC-352).
 */
export const healthLook = (tone: "healthy" | "problem", states: string[]) =>
  tone === "problem" ? "problem" : states.includes("attention") ? "attention" : states.includes("unknown") ? "unknown" : "healthy"
