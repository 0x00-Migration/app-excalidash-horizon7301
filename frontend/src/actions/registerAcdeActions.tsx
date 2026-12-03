import React, { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
  type ActionResult,
  runCreateCollection,
  runCreateDrawing,
  runInsertDiagram,
  runListWorkspace,
  runOrganizeDrawing,
} from "./workspaceActions";

type AcdeActionsHandle = {
  handle: (
    name: string,
    handler: (
      args: Record<string, unknown>,
      call: unknown,
    ) => ActionResult | Promise<ActionResult>,
  ) => () => boolean;
};

const loadAcdeActions = async (): Promise<AcdeActionsHandle | null> => {
  try {
    // Externalized in Vite so Dopame OS resolves `acde:actions` at runtime,
    // while standard browsers gracefully fall back to null.
    const moduleId = "acde:actions";
    const mod = (await import(/* @vite-ignore */ moduleId)) as {
      default?: AcdeActionsHandle;
      actions?: AcdeActionsHandle;
    };
    const instance = mod?.actions ?? mod?.default ?? null;
    return instance && typeof instance.handle === "function" ? instance : null;
  } catch {
    return null;
  }
};

export const AcdeActionsBridge: React.FC = () => {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  useEffect(() => {
    let cancelled = false;
    const unregisters: Array<() => boolean> = [];

    void loadAcdeActions().then((acdeActions) => {
      if (cancelled || !acdeActions) return;

      const ctx = {
        navigate: (to: string, options?: { state?: Record<string, unknown> }) =>
          navigateRef.current(to, options),
      };

      unregisters.push(
        acdeActions.handle("list_workspace", (args) =>
          runListWorkspace(args ?? {}),
        ),
        acdeActions.handle("create_collection", (args) =>
          runCreateCollection(args ?? {}),
        ),
        acdeActions.handle("create_drawing", (args) =>
          runCreateDrawing(args ?? {}, ctx),
        ),
        acdeActions.handle("organize_drawing", (args) =>
          runOrganizeDrawing(args ?? {}),
        ),
        acdeActions.handle("insert_diagram", (args) =>
          runInsertDiagram(args ?? {}, ctx),
        ),
      );
    });

    return () => {
      cancelled = true;
      for (const unregister of unregisters) {
        try {
          unregister();
        } catch {
          // Ignore cleanup errors on unload
        }
      }
    };
  }, []);

  return null;
};
