import "server-only";
import { isBackendConfigured } from "@/lib/env";
import { demoRepository } from "./demo";
import { supabaseRepository } from "./supabase";
import type { PublicRepository } from "./types";

/** Public, read-only data access: Supabase when configured, the demo catalog otherwise. */
export function getRepository(): PublicRepository {
  return isBackendConfigured() ? supabaseRepository : demoRepository;
}

export * from "./types";
