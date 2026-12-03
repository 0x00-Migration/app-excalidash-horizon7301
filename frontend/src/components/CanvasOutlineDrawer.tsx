import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Circle,
  Diamond,
  Frame,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Pencil,
  RefreshCw,
  Search,
  Square,
  Type,
  X,
} from "lucide-react";
import clsx from "clsx";

type CanvasOutlineDrawerProps = {
  isOpen: boolean;
  onClose: () => void;
  excalidrawAPI: React.MutableRefObject<any>;
  sceneRevision: number;
};

type FilterKind = "all" | "labeled" | "shapes" | "text" | "connectors";

type OutlineEntry = {
  id: string;
  type: string;
  category: "shapes" | "text" | "connectors" | "other";
  label: string;
  hasText: boolean;
  color: string;
  x: number;
  y: number;
  raw: any;
};

const SHAPE_TYPES = new Set([
  "rectangle",
  "ellipse",
  "diamond",
  "frame",
  "magicframe",
  "freedraw",
  "image",
]);

const CONNECTOR_TYPES = new Set(["arrow", "line"]);

const formatElementType = (type: string): string => {
  switch (type) {
    case "rectangle":
      return "Rectangle";
    case "ellipse":
      return "Ellipse";
    case "diamond":
      return "Diamond";
    case "text":
      return "Text";
    case "arrow":
      return "Arrow";
    case "line":
      return "Line";
    case "freedraw":
      return "Freehand";
    case "frame":
    case "magicframe":
      return "Frame";
    case "image":
      return "Image";
    default:
      return type ? type.charAt(0).toUpperCase() + type.slice(1) : "Element";
  }
};

const ElementIcon: React.FC<{ type: string }> = ({ type }) => {
  switch (type) {
    case "rectangle":
      return <Square size={14} />;
    case "ellipse":
      return <Circle size={14} />;
    case "diamond":
      return <Diamond size={14} />;
    case "text":
      return <Type size={14} />;
    case "arrow":
    case "line":
      return <ArrowRight size={14} />;
    case "freedraw":
      return <Pencil size={14} />;
    case "frame":
    case "magicframe":
      return <Frame size={14} />;
    case "image":
      return <ImageIcon size={14} />;
    default:
      return <Layers size={14} />;
  }
};

export const CanvasOutlineDrawer: React.FC<CanvasOutlineDrawerProps> = ({
  isOpen,
  onClose,
  excalidrawAPI,
  sceneRevision,
}) => {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKind>("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [snapshotElements, setSnapshotElements] = useState<readonly any[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const syncFromCanvas = useCallback(() => {
    const api = excalidrawAPI.current;
    if (!api?.getSceneElements) {
      setSnapshotElements([]);
      return;
    }
    const elements = (api.getSceneElements() || []).filter(
      (el: any) => el && !el.isDeleted,
    );
    setSnapshotElements(elements);
  }, [excalidrawAPI]);

  useEffect(() => {
    if (!isOpen) return;
    syncFromCanvas();
  }, [isOpen, sceneRevision, syncFromCanvas]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      searchInputRef.current?.focus();
    }, 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, onClose]);

  const { entries, stats } = useMemo(() => {
    const boundTextByContainer = new Map<string, string>();
    for (const el of snapshotElements) {
      if (el.type === "text" && typeof el.containerId === "string" && el.containerId) {
        const cleaned = String(el.originalText ?? el.text ?? "").trim();
        if (cleaned) {
          boundTextByContainer.set(el.containerId, cleaned);
        }
      }
    }

    const list: OutlineEntry[] = [];
    let shapes = 0;
    let connectors = 0;
    let textCount = 0;

    for (const el of snapshotElements) {
      // Skip bound text child elements since they are merged onto their parent container
      if (el.type === "text" && el.containerId) {
        textCount += 1;
        continue;
      }

      let category: OutlineEntry["category"] = "other";
      if (el.type === "text") {
        category = "text";
        textCount += 1;
      } else if (CONNECTOR_TYPES.has(el.type)) {
        category = "connectors";
        connectors += 1;
      } else if (SHAPE_TYPES.has(el.type)) {
        category = "shapes";
        shapes += 1;
      }

      const rawText =
        el.type === "text"
          ? String(el.originalText ?? el.text ?? "").trim()
          : el.type === "frame" || el.type === "magicframe"
            ? String(el.name ?? "").trim()
            : boundTextByContainer.get(el.id) ?? "";

      const singleLineLabel = rawText.replace(/\s+/g, " ").trim();
      const hasText = singleLineLabel.length > 0;
      const color =
        el.backgroundColor && el.backgroundColor !== "transparent"
          ? el.backgroundColor
          : el.strokeColor || "#4f46e5";

      list.push({
        id: el.id,
        type: el.type || "element",
        category,
        label: hasText ? singleLineLabel : `Untitled ${formatElementType(el.type)}`,
        hasText,
        color,
        x: Math.round(Number(el.x) || 0),
        y: Math.round(Number(el.y) || 0),
        raw: el,
      });
    }

    // Show labeled items first in top-to-bottom, left-to-right reading order
    list.sort((a, b) => {
      if (a.hasText !== b.hasText) return a.hasText ? -1 : 1;
      if (Math.abs(a.y - b.y) > 40) return a.y - b.y;
      return a.x - b.x;
    });

    return {
      entries: list,
      stats: {
        total: list.length,
        shapes,
        connectors,
        textCount,
      },
    };
  }, [snapshotElements]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((entry) => {
      if (filter === "labeled" && !entry.hasText) return false;
      if (filter === "shapes" && entry.category !== "shapes") return false;
      if (filter === "text" && entry.category !== "text") return false;
      if (filter === "connectors" && entry.category !== "connectors") return false;
      if (!q) return true;
      return (
        entry.label.toLowerCase().includes(q) ||
        entry.type.toLowerCase().includes(q) ||
        formatElementType(entry.type).toLowerCase().includes(q)
      );
    });
  }, [entries, filter, query]);

  const handleFocusElement = (entry: OutlineEntry) => {
    const api = excalidrawAPI.current;
    if (!api) return;
    const liveElements = (api.getSceneElements?.() || []).filter(
      (el: any) => el && !el.isDeleted,
    );
    const liveTarget =
      liveElements.find((el: any) => el.id === entry.id) ?? entry.raw;

    setSelectedId(entry.id);
    try {
      api.updateScene?.({
        appState: {
          selectedElementIds: { [liveTarget.id]: true },
        },
      });
      api.scrollToContent?.([liveTarget], {
        fitToViewport: false,
        animate: true,
      });
    } catch {
      // Ignore if Excalidraw API is mid-transition
    }
  };

  const handleFitAll = () => {
    const api = excalidrawAPI.current;
    if (!api) return;
    try {
      api.scrollToContent?.(undefined, {
        fitToViewport: true,
        animate: true,
      });
    } catch {
      // Ignore if canvas is empty
    }
  };

  if (!isOpen) return null;

  const filters: { key: FilterKind; label: string }[] = [
    { key: "all", label: "All" },
    { key: "labeled", label: "Labeled" },
    { key: "shapes", label: "Shapes" },
    { key: "text", label: "Text" },
    { key: "connectors", label: "Lines" },
  ];

  return (
    <aside
      role="complementary"
      aria-label="Canvas outline"
      className="fixed right-0 top-16 bottom-0 z-30 flex w-80 max-w-[90vw] flex-col border-l border-gray-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-900"
    >
      <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-neutral-800">
        <div className="flex items-center gap-2">
          <Layers size={16} className="text-indigo-600 dark:text-indigo-400" />
          <h2 className="text-sm font-bold text-gray-900 dark:text-white">
            Canvas Outline
          </h2>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleFitAll}
            aria-label="Fit entire canvas in view"
            title="Fit all elements"
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <Maximize2 size={14} />
          </button>
          <button
            type="button"
            onClick={syncFromCanvas}
            aria-label="Refresh canvas outline"
            title="Refresh outline"
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <RefreshCw size={14} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close canvas outline"
            title="Close outline (Esc)"
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div
        className="grid grid-cols-4 gap-1.5 border-b border-gray-200 bg-gray-50/70 px-3 py-2.5 text-center dark:border-neutral-800 dark:bg-neutral-950/40"
        aria-label="Canvas statistics"
      >
        <div className="rounded-lg bg-white px-1.5 py-1.5 shadow-sm ring-1 ring-gray-200/80 dark:bg-neutral-900 dark:ring-neutral-800">
          <div className="text-sm font-bold tabular-nums text-gray-900 dark:text-white">
            {stats.total}
          </div>
          <div className="text-[10px] font-medium text-gray-500 dark:text-neutral-400">
            Nodes
          </div>
        </div>
        <div className="rounded-lg bg-white px-1.5 py-1.5 shadow-sm ring-1 ring-gray-200/80 dark:bg-neutral-900 dark:ring-neutral-800">
          <div className="text-sm font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
            {stats.shapes}
          </div>
          <div className="text-[10px] font-medium text-gray-500 dark:text-neutral-400">
            Shapes
          </div>
        </div>
        <div className="rounded-lg bg-white px-1.5 py-1.5 shadow-sm ring-1 ring-gray-200/80 dark:bg-neutral-900 dark:ring-neutral-800">
          <div className="text-sm font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {stats.textCount}
          </div>
          <div className="text-[10px] font-medium text-gray-500 dark:text-neutral-400">
            Labels
          </div>
        </div>
        <div className="rounded-lg bg-white px-1.5 py-1.5 shadow-sm ring-1 ring-gray-200/80 dark:bg-neutral-900 dark:ring-neutral-800">
          <div className="text-sm font-bold tabular-nums text-amber-600 dark:text-amber-400">
            {stats.connectors}
          </div>
          <div className="text-[10px] font-medium text-gray-500 dark:text-neutral-400">
            Lines
          </div>
        </div>
      </div>

      <div className="space-y-2 border-b border-gray-200 px-3 py-2.5 dark:border-neutral-800">
        <div className="relative">
          <Search
            size={14}
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400"
          />
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search nodes & text..."
            aria-label="Search canvas elements"
            className="w-full rounded-lg border border-gray-300 bg-white py-1.5 pl-8 pr-7 text-xs text-gray-900 outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear outline search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:hover:text-neutral-200"
            >
              <X size={13} />
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter elements">
          {filters.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              aria-pressed={filter === item.key}
              className={clsx(
                "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                filter === item.key
                  ? "bg-indigo-600 text-white"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div
        className="flex-1 overflow-y-auto p-2 custom-scrollbar"
        role="list"
        aria-label="Canvas elements list"
      >
        {filteredEntries.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1.5 px-4 py-10 text-center text-xs text-gray-500 dark:text-neutral-400">
            <Layers size={20} className="opacity-40" />
            <p className="font-medium">
              {entries.length === 0
                ? "Canvas is empty"
                : "No matching elements"}
            </p>
            <p className="text-[11px] opacity-80">
              {entries.length === 0
                ? "Draw on the canvas or use Quick Insert to add nodes."
                : "Try another keyword or switch filter."}
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {filteredEntries.map((entry) => {
              const isSelected = selectedId === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="listitem"
                  onClick={() => handleFocusElement(entry)}
                  aria-label={`Jump to ${formatElementType(entry.type)}: ${entry.label}`}
                  className={clsx(
                    "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors",
                    isSelected
                      ? "bg-indigo-50 text-indigo-900 ring-1 ring-indigo-300 dark:bg-indigo-950/60 dark:text-indigo-100 dark:ring-indigo-700"
                      : "text-gray-800 hover:bg-gray-100 dark:text-neutral-200 dark:hover:bg-neutral-800",
                  )}
                >
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-gray-200 bg-white text-gray-600 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
                    style={{ borderLeftColor: entry.color, borderLeftWidth: 3 }}
                  >
                    <ElementIcon type={entry.type} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div
                      className={clsx(
                        "truncate text-xs font-medium",
                        !entry.hasText && "italic text-gray-500 dark:text-neutral-400",
                      )}
                    >
                      {entry.label}
                    </div>
                    <div className="flex items-center gap-1.5 text-[10px] text-gray-400 dark:text-neutral-500">
                      <span>{formatElementType(entry.type)}</span>
                      <span>·</span>
                      <span className="tabular-nums">
                        ({entry.x}, {entry.y})
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
