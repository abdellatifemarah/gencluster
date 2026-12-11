import "server-only";
import { cache } from "react";
import { getSupabase } from "@/lib/supabase/server";

/**
 * Phase 2 features. The source of truth is the `feature_flags` table, which the database
 * functions also check, so a feature that is off here is refused by the backend as well.
 * Without a backend (demo mode) only the read-only 3D universe can be previewed, through
 * NEXT_PUBLIC_DEMO_FEATURES=universe_3d.
 */
export type Features = { familySpaces: boolean; threadsOfLife: boolean; universe3d: boolean };

const OFF: Features = { familySpaces: false, threadsOfLife: false, universe3d: false };

export const getFeatures = cache(async (): Promise<Features> => {
  const supabase = await getSupabase();
  if (!supabase) {
    const demo = (process.env.NEXT_PUBLIC_DEMO_FEATURES ?? "").split(",").map((s) => s.trim());
    return { ...OFF, universe3d: demo.includes("universe_3d") };
  }
  const { data, error } = await supabase.from("feature_flags").select("key, enabled");
  if (error || !data) return OFF; // e.g. Phase 2 migrations not applied to this project
  const on = new Set(data.filter((f) => f.enabled).map((f) => f.key as string));
  return {
    familySpaces: on.has("family_spaces"),
    threadsOfLife: on.has("family_spaces") && on.has("threads_of_life"),
    universe3d: on.has("universe_3d"),
  };
});
