import * as api from "../api";

export type ActionResult =
  | { readonly ok: true; readonly output?: unknown }
  | { readonly error: { readonly code: string; readonly message: string } };

export type WorkspaceActionContext = {
  navigate: (to: string, options?: { state?: Record<string, unknown> }) => void;
};

type ColorId = "indigo" | "emerald" | "amber" | "rose" | "slate";

const COLOR_MAP: Record<ColorId, { stroke: string; fill: string }> = {
  indigo: { stroke: "#4f46e5", fill: "#e0e7ff" },
  emerald: { stroke: "#059669", fill: "#d1fae5" },
  amber: { stroke: "#d97706", fill: "#fef3c7" },
  rose: { stroke: "#e11d48", fill: "#ffe4e6" },
  slate: { stroke: "#1e293b", fill: "#f1f5f9" },
};

const notifyWorkspaceChanged = () => {
  window.dispatchEvent(new CustomEvent("excalidash:workspace-changed"));
};

const formatApiError = (err: unknown): ActionResult => {
  if (api.isAxiosError(err)) {
    const status = err.response?.status;
    const serverMessage =
      typeof err.response?.data?.error === "string"
        ? err.response.data.error
        : typeof err.response?.data?.message === "string"
          ? err.response.data.message
          : err.message;
    if (status === 401 || status === 403) {
      return {
        error: {
          code: "unauthenticated",
          message:
            serverMessage ||
            "Please sign in to ExcaliDash before running workspace actions.",
        },
      };
    }
    if (status === 404) {
      return {
        error: {
          code: "not_found",
          message: serverMessage || "Requested resource was not found.",
        },
      };
    }
    return {
      error: {
        code: "request_failed",
        message: serverMessage || "Backend request failed.",
      },
    };
  }
  return {
    error: {
      code: "internal_error",
      message: err instanceof Error ? err.message : String(err),
    },
  };
};

const resolveCollectionIdByName = async (
  name: string,
): Promise<string | null> => {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return null;
  const collections = await api.getCollections();
  const match = collections.find(
    (c) => c.id !== "trash" && c.name.trim().toLowerCase() === normalized,
  );
  return match ? match.id : null;
};

export async function runListWorkspace(
  args: Record<string, unknown>,
): Promise<ActionResult> {
  try {
    const search =
      typeof args.search === "string" && args.search.trim()
        ? args.search.trim()
        : undefined;
    const collectionId =
      typeof args.collectionId === "string" && args.collectionId.trim()
        ? args.collectionId.trim()
        : undefined;
    const rawLimit =
      typeof args.limit === "number" && Number.isFinite(args.limit)
        ? Math.floor(args.limit)
        : 50;
    const limit = Math.max(1, Math.min(200, rawLimit));

    const [collections, drawingsPage] = await Promise.all([
      api.getCollections(),
      api.getDrawings(search, collectionId, {
        limit,
        offset: 0,
        sortField: "updatedAt",
        sortDirection: "desc",
      }),
    ]);

    return {
      ok: true,
      output: {
        collections: collections
          .filter((c) => c.id !== "trash")
          .map((c) => ({ id: c.id, name: c.name })),
        drawings: drawingsPage.drawings.map((d) => ({
          id: d.id,
          name: d.name,
          collectionId: d.collectionId ?? null,
          updatedAt: d.updatedAt,
        })),
        totalCount: drawingsPage.totalCount,
      },
    };
  } catch (err) {
    return formatApiError(err);
  }
}

export async function runCreateCollection(
  args: Record<string, unknown>,
): Promise<ActionResult> {
  const rawName = typeof args.name === "string" ? args.name.trim() : "";
  if (!rawName) {
    return {
      error: {
        code: "invalid_argument",
        message: 'Required parameter "name" must be a non-empty string.',
      },
    };
  }
  const reuseIfExists = args.reuseIfExists === true;

  try {
    if (reuseIfExists) {
      const existingCollections = await api.getCollections();
      const found = existingCollections.find(
        (c) =>
          c.id !== "trash" &&
          c.name.trim().toLowerCase() === rawName.toLowerCase(),
      );
      if (found) {
        return {
          ok: true,
          output: { id: found.id, name: found.name, created: false },
        };
      }
    }

    const created = await api.createCollection(rawName);
    window.dispatchEvent(
      new CustomEvent("excalidash:collections-changed", { detail: created }),
    );
    notifyWorkspaceChanged();
    return {
      ok: true,
      output: { id: created.id, name: created.name, created: true },
    };
  } catch (err) {
    return formatApiError(err);
  }
}

export async function runCreateDrawing(
  args: Record<string, unknown>,
  ctx: WorkspaceActionContext,
): Promise<ActionResult> {
  const name =
    typeof args.name === "string" && args.name.trim()
      ? args.name.trim()
      : "Untitled Drawing";
  const openInEditor = args.openInEditor === true;

  try {
    let targetCollectionId: string | null = null;
    if (typeof args.collectionId === "string" && args.collectionId.trim()) {
      targetCollectionId = args.collectionId.trim();
    } else if (
      typeof args.collectionName === "string" &&
      args.collectionName.trim()
    ) {
      const resolved = await resolveCollectionIdByName(args.collectionName);
      if (!resolved) {
        return {
          error: {
            code: "not_found",
            message: `Folder "${args.collectionName.trim()}" does not exist.`,
          },
        };
      }
      targetCollectionId = resolved;
    }

    const created = await api.createDrawing(name, targetCollectionId);
    notifyWorkspaceChanged();

    if (openInEditor) {
      ctx.navigate(`/editor/${created.id}`, {
        state: { drawingName: name },
      });
    }

    return {
      ok: true,
      output: {
        id: created.id,
        name,
        collectionId: targetCollectionId,
        opened: openInEditor,
      },
    };
  } catch (err) {
    return formatApiError(err);
  }
}

export async function runOrganizeDrawing(
  args: Record<string, unknown>,
): Promise<ActionResult> {
  const drawingId =
    typeof args.drawingId === "string" ? args.drawingId.trim() : "";
  if (!drawingId) {
    return {
      error: {
        code: "invalid_argument",
        message: 'Required parameter "drawingId" must be a non-empty string.',
      },
    };
  }

  const patch: { name?: string; collectionId?: string | null } = {};
  if (typeof args.name === "string" && args.name.trim()) {
    patch.name = args.name.trim();
  }

  try {
    if (args.collectionId === null) {
      patch.collectionId = null;
    } else if (
      typeof args.collectionId === "string" &&
      args.collectionId.trim()
    ) {
      patch.collectionId = args.collectionId.trim();
    } else if (
      typeof args.collectionName === "string" &&
      args.collectionName.trim()
    ) {
      const resolved = await resolveCollectionIdByName(args.collectionName);
      if (!resolved) {
        return {
          error: {
            code: "not_found",
            message: `Folder "${args.collectionName.trim()}" does not exist.`,
          },
        };
      }
      patch.collectionId = resolved;
    }

    if (patch.name === undefined && patch.collectionId === undefined) {
      return {
        error: {
          code: "invalid_argument",
          message:
            'Provide at least one of "name", "collectionId", or "collectionName" to update.',
        },
      };
    }

    const updated = await api.updateDrawing(drawingId, patch);
    notifyWorkspaceChanged();
    return {
      ok: true,
      output: {
        id: updated.id,
        name: updated.name,
        collectionId: updated.collectionId ?? null,
      },
    };
  } catch (err) {
    return formatApiError(err);
  }
}

export async function runInsertDiagram(
  args: Record<string, unknown>,
  ctx: WorkspaceActionContext,
): Promise<ActionResult> {
  const drawingId =
    typeof args.drawingId === "string" ? args.drawingId.trim() : "";
  if (!drawingId) {
    return {
      error: {
        code: "invalid_argument",
        message: 'Required parameter "drawingId" must be a non-empty string.',
      },
    };
  }

  const mode =
    args.mode === "mermaid" ||
    (typeof args.mermaid === "string" && args.mermaid.trim().length > 0)
      ? "mermaid"
      : "element";
  const openInEditor = args.openInEditor === true;

  try {
    const drawing = await api.getDrawing(drawingId, { omitPreview: true });
    const existingElements = Array.isArray(drawing.elements)
      ? drawing.elements
      : [];
    const activeExisting = existingElements.filter(
      (el: any) => el && !el.isDeleted,
    );

    const { convertToExcalidrawElements, getCommonBounds } = await import(
      "@excalidraw/excalidraw"
    );

    let nextY = 120;
    let baseX = 160;
    if (activeExisting.length > 0) {
      const [minX, , , maxY] = getCommonBounds(activeExisting);
      baseX = Math.round(minX);
      nextY = Math.round(maxY + 80);
    }

    let generated: any[] = [];
    if (mode === "mermaid") {
      const mermaidCode =
        typeof args.mermaid === "string" ? args.mermaid.trim() : "";
      if (!mermaidCode) {
        return {
          error: {
            code: "invalid_argument",
            message: 'Parameter "mermaid" must be a non-empty Mermaid diagram.',
          },
        };
      }
      const { parseMermaidToExcalidraw } = await import(
        "@excalidraw/mermaid-to-excalidraw"
      );
      const { elements: skeletons } = await parseMermaidToExcalidraw(
        mermaidCode,
        { themeVariables: { fontSize: "16px" } },
      );
      const rawConverted = convertToExcalidrawElements(skeletons as any, {
        regenerateIds: true,
      });
      if (rawConverted.length === 0) {
        return {
          error: {
            code: "invalid_argument",
            message: "Mermaid input produced no diagram elements.",
          },
        };
      }
      const [minX, minY] = getCommonBounds(rawConverted);
      const dx = baseX - minX;
      const dy = nextY - minY;
      generated = rawConverted.map((el: any) => ({
        ...el,
        x: (el.x ?? 0) + dx,
        y: (el.y ?? 0) + dy,
      }));
    } else {
      const elementType =
        typeof args.elementType === "string" ? args.elementType : "rectangle";
      const labelText =
        typeof args.text === "string" && args.text.trim()
          ? args.text.trim()
          : "New Node";
      const colorId: ColorId =
        typeof args.color === "string" && args.color in COLOR_MAP
          ? (args.color as ColorId)
          : "indigo";
      const palette = COLOR_MAP[colorId];

      let skeleton: Record<string, unknown>;
      if (elementType === "text") {
        skeleton = {
          type: "text",
          x: baseX,
          y: nextY,
          text: labelText,
          fontSize: 22,
          strokeColor: palette.stroke,
        };
      } else if (elementType === "sticky") {
        skeleton = {
          type: "rectangle",
          x: baseX,
          y: nextY,
          width: 240,
          height: 150,
          strokeColor: "#b45309",
          backgroundColor: "#fef08a",
          fillStyle: "solid",
          roughness: 1,
          strokeWidth: 2,
          label: { text: labelText, fontSize: 18, strokeColor: "#1e293b" },
        };
      } else {
        const shapeType =
          elementType === "ellipse" || elementType === "diamond"
            ? elementType
            : "rectangle";
        skeleton = {
          type: shapeType,
          x: baseX,
          y: nextY,
          width: shapeType === "diamond" ? 220 : 240,
          height: shapeType === "diamond" ? 140 : 110,
          strokeColor: palette.stroke,
          backgroundColor: palette.fill,
          fillStyle: "solid",
          roughness: 1,
          strokeWidth: 2,
          label: { text: labelText, fontSize: 18, strokeColor: "#0f172a" },
        };
      }

      generated = convertToExcalidrawElements([skeleton as any], {
        regenerateIds: true,
      });
    }

    const mergedElements = [...existingElements, ...generated];
    const updated = await api.updateDrawing(drawingId, {
      elements: mergedElements,
    });

    window.dispatchEvent(
      new CustomEvent("excalidash:drawing-elements-appended", {
        detail: {
          drawingId,
          elements: generated,
          version: updated.version,
        },
      }),
    );
    notifyWorkspaceChanged();

    if (openInEditor) {
      ctx.navigate(`/editor/${drawingId}`, {
        state: { drawingName: drawing.name },
      });
    }

    return {
      ok: true,
      output: {
        drawingId,
        mode,
        addedElementCount: generated.length,
        totalElementCount: mergedElements.filter((el: any) => !el.isDeleted)
          .length,
        opened: openInEditor,
      },
    };
  } catch (err) {
    return formatApiError(err);
  }
}
