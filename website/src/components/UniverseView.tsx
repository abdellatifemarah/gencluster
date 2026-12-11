"use client";

import { lazy, Suspense, useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Universe3DLabels, UniverseStar } from "./Universe3D";
import "@/app/[lang]/universe.css";

export type UniverseViewLabels = Universe3DLabels & {
  toggle: string;
  map: string;
  view3d: string;
  loading: string;
  reducedMotion: string;
  unavailable: string;
};

// three.js and the 3D view are fetched only when the visitor chooses 3D.
const Universe3D = lazy(() => import("./Universe3D"));

const QUERY = "(prefers-reduced-motion: reduce)";
const subscribeMotion = (notify: () => void) => {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};

function webglAvailable(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

/**
 * "Map | 3D" switch for the universe page. The flat map (passed as children, rendered on
 * the server) is the default and the fallback; the 3D view and three.js are downloaded
 * only when the visitor asks for them. With reduced motion, or without WebGL, the 3D
 * button is disabled and says why.
 */
export function UniverseView({
  stars,
  profileBase,
  regions,
  labels,
  children,
}: {
  stars: UniverseStar[];
  profileBase: string;
  regions: Record<string, string>;
  labels: UniverseViewLabels;
  children: ReactNode;
}) {
  const reducedMotion = useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
  const [wanted, setWanted] = useState(false);
  const [failed, setFailed] = useState(false);
  const show3d = wanted && !failed && !reducedMotion;
  const blocked = reducedMotion ? labels.reducedMotion : failed ? labels.unavailable : null;

  useEffect(() => {
    // Review hook: the 3D view replaces this while it is mounted.
    window.__gcUniverse ??= {
      state: () => ({ mode: "2d", lod: "points", points: stars.length, clusters: 0, renderer: "" }),
    };
  }, [stars.length]);

  const onUnavailable = useCallback(() => setFailed(true), []);
  const choose3d = () => {
    if (webglAvailable()) setWanted(true);
    else setFailed(true);
  };

  return (
    <div className="universe-view" data-testid="universe-view" data-mode={show3d ? "3d" : "2d"}>
      <div className="universe-toggle" role="group" aria-label={labels.toggle}>
        <button
          type="button"
          className="btn btn--small"
          aria-pressed={!show3d}
          data-testid="universe-2d"
          onClick={() => setWanted(false)}
        >
          {labels.map}
        </button>
        <button
          type="button"
          className="btn btn--small"
          aria-pressed={show3d}
          data-testid="universe-3d-button"
          disabled={blocked !== null}
          aria-describedby={blocked ? "universe-blocked" : undefined}
          onClick={choose3d}
        >
          {labels.view3d}
        </button>
        {blocked && (
          <span className="universe-blocked" id="universe-blocked" data-testid="universe-blocked">
            {blocked}
          </span>
        )}
      </div>
      {show3d ? (
        <Suspense
          fallback={
            <div className="universe3d-loading" role="status">
              {labels.loading}
            </div>
          }
        >
          <Universe3D
            stars={stars}
            profileBase={profileBase}
            regions={regions}
            labels={labels}
            onUnavailable={onUnavailable}
          />
        </Suspense>
      ) : (
        children
      )}
    </div>
  );
}
