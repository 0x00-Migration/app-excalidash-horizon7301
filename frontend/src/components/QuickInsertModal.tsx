import React, { useEffect, useRef, useState } from "react";
import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  getCommonBounds,
} from "@excalidraw/excalidraw";
import {
  Network,
  Shapes,
  Sparkles,
  X,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";

export type QuickShapeKind =
  | "rectangle"
  | "ellipse"
  | "diamond"
  | "sticky"
  | "text";

type ColorPreset = {
  id: string;
  label: string;
  stroke: string;
  fill: string;
};

const COLOR_PRESETS: readonly ColorPreset[] = [
  { id: "indigo", label: "Indigo", stroke: "#4f46e5", fill: "#e0e7ff" },
  { id: "emerald", label: "Emerald", stroke: "#059669", fill: "#d1fae5" },
  { id: "amber", label: "Amber", stroke: "#d97706", fill: "#fef3c7" },
  { id: "rose", label: "Rose", stroke: "#e11d48", fill: "#ffe4e6" },
  { id: "slate", label: "Slate", stroke: "#1e293b", fill: "#f1f5f9" },
];

type MermaidTemplate = {
  id: string;
  label: string;
  code: string;
};

const MERMAID_TEMPLATES: readonly MermaidTemplate[] = [
  {
    id: "flowchart",
    label: "Flowchart",
    code: `flowchart TD
  A[User Request] --> B{Authenticated?}
  B -->|Yes| C[Open Workspace]
  B -->|No| D[Sign In]
  D --> C
  C --> E[Auto-Save to SQLite]`,
  },
  {
    id: "architecture",
    label: "Architecture",
    code: `flowchart LR
  W1[Window 1] <--> S[Socket.IO Hub]
  W2[Window 2] <--> S
  S --> API[Express Backend]
  API --> DB[(SQLite DB)]`,
  },
  {
    id: "sequence",
    label: "Sequence",
    code: `sequenceDiagram
  participant A as Window A
  participant S as Backend
  participant B as Window B
  A->>S: Draw element
  S->>B: Broadcast update
  S-->>A: Saved to SQLite`,
  },
  {
    id: "er",
    label: "ER Diagram",
    code: `erDiagram
  USER ||--o{ COLLECTION : owns
  COLLECTION ||--o{ DRAWING : contains
  DRAWING ||--o{ SNAPSHOT : versions`,
  },
];

type QuickInsertModalProps = {
  isOpen: boolean;
  onClose: () => void;
  excalidrawAPI: React.MutableRefObject<any>;
  canEdit: boolean;
};

const getViewportCenter = (api: any): { x: number; y: number } => {
  const appState = api.getAppState?.();
  if (!appState) return { x: 240, y: 200 };
  const zoom = appState.zoom?.value || 1;
  const width = appState.width || 960;
  const height = appState.height || 640;
  const scrollX = appState.scrollX || 0;
  const scrollY = appState.scrollY || 0;
  return {
    x: -scrollX + width / (2 * zoom),
    y: -scrollY + height / (2 * zoom),
  };
};

export const QuickInsertModal: React.FC<QuickInsertModalProps> = ({
  isOpen,
  onClose,
  excalidrawAPI,
  canEdit,
}) => {
  const [activeTab, setActiveTab] = useState<"element" | "mermaid">("element");
  const [shapeKind, setShapeKind] = useState<QuickShapeKind>("rectangle");
  const [elementText, setElementText] = useState("");
  const [colorId, setColorId] = useState<string>("indigo");
  const [mermaidCode, setMermaidCode] = useState<string>(
    MERMAID_TEMPLATES[0].code,
  );
  const [mermaidError, setMermaidError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const textInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setMermaidError(null);
    const timer = window.setTimeout(() => {
      if (activeTab === "element") {
        textInputRef.current?.focus();
      }
    }, 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen, activeTab, onClose]);

  if (!isOpen || !canEdit) return null;

  const commitElements = (newElements: any[], files?: Record<string, any>) => {
    const api = excalidrawAPI.current;
    if (!api || newElements.length === 0) return;

    const existing: readonly any[] =
      api.getSceneElementsIncludingDeleted?.() || [];
    if (files && Object.keys(files).length > 0 && api.addFiles) {
      api.addFiles(Object.values(files));
    }

    const selectable = newElements.filter((el) => !el.containerId);
    api.updateScene({
      elements: [...existing, ...newElements],
      appState: {
        selectedElementIds: Object.fromEntries(
          selectable.map((el) => [el.id, true]),
        ),
        editingGroupId: null,
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
  };

  const handleInsertElement = (event: React.FormEvent) => {
    event.preventDefault();
    const api = excalidrawAPI.current;
    if (!api) {
      toast.error("Canvas is not ready yet");
      return;
    }

    const existingActiveCount = (api.getSceneElements?.() || []).filter(
      (el: any) => !el.isDeleted,
    ).length;
    const cascade = (existingActiveCount % 6) * 28;
    const center = getViewportCenter(api);
    const preset =
      COLOR_PRESETS.find((c) => c.id === colorId) || COLOR_PRESETS[0];
    const trimmed = elementText.trim();

    let skeleton: any[];
    if (shapeKind === "text") {
      const text = trimmed || "New Note";
      skeleton = [
        {
          type: "text",
          x: center.x - 90 + cascade,
          y: center.y - 20 + cascade,
          text,
          fontSize: 24,
          strokeColor: preset.stroke,
        },
      ];
    } else if (shapeKind === "sticky") {
      skeleton = [
        {
          type: "rectangle",
          x: center.x - 110 + cascade,
          y: center.y - 70 + cascade,
          width: 220,
          height: 140,
          strokeColor: "#b45309",
          backgroundColor: "#fef08a",
          fillStyle: "solid",
          roundness: { type: 3 },
          label: {
            text: trimmed || "Sticky Note",
            fontSize: 20,
            strokeColor: "#1e293b",
          },
        },
      ];
    } else {
      const width = shapeKind === "diamond" ? 210 : 220;
      const height = shapeKind === "diamond" ? 130 : 100;
      skeleton = [
        {
          type: shapeKind,
          x: center.x - width / 2 + cascade,
          y: center.y - height / 2 + cascade,
          width,
          height,
          strokeColor: preset.stroke,
          backgroundColor: preset.fill,
          fillStyle: "solid",
          ...(trimmed
            ? {
                label: {
                  text: trimmed,
                  fontSize: 20,
                  strokeColor: "#1e293b",
                },
              }
            : {}),
        },
      ];
    }

    const created = convertToExcalidrawElements(skeleton);
    commitElements(created);
    setElementText("");
    toast.success("Inserted onto canvas");
    onClose();
  };

  const handleGenerateMermaid = async (event: React.FormEvent) => {
    event.preventDefault();
    const api = excalidrawAPI.current;
    if (!api) {
      toast.error("Canvas is not ready yet");
      return;
    }

    const source = mermaidCode.trim();
    if (!source) {
      setMermaidError("Please enter Mermaid diagram syntax.");
      return;
    }

    setIsGenerating(true);
    setMermaidError(null);
    try {
      const { parseMermaidToExcalidraw } = await import(
        "@excalidraw/mermaid-to-excalidraw"
      );
      const parsed = await parseMermaidToExcalidraw(source, {
        themeVariables: { fontSize: "20px" },
      });
      const converted = convertToExcalidrawElements(parsed.elements as any);
      if (!converted.length) {
        setMermaidError("No elements were produced from this Mermaid code.");
        return;
      }

      const bounds = getCommonBounds(converted);
      const diagramCenterX = (bounds[0] + bounds[2]) / 2;
      const diagramCenterY = (bounds[1] + bounds[3]) / 2;
      const targetCenter = getViewportCenter(api);
      const dx = targetCenter.x - diagramCenterX;
      const dy = targetCenter.y - diagramCenterY;

      const shifted = converted.map((el: any) => ({
        ...el,
        x: el.x + dx,
        y: el.y + dy,
      }));

      commitElements(shifted, parsed.files);
      toast.success(`Generated ${shifted.length} diagram elements`);
      onClose();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to parse Mermaid diagram";
      setMermaidError(message);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-insert-title"
        className="w-full max-w-xl rounded-2xl border-2 border-slate-900 bg-white shadow-[6px_6px_0px_0px_rgba(15,23,42,0.9)] dark:border-neutral-700 dark:bg-neutral-900 dark:shadow-[6px_6px_0px_0px_rgba(0,0,0,0.7)]"
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-neutral-800">
          <div className="flex items-center gap-2">
            <Sparkles size={18} className="text-indigo-600 dark:text-indigo-400" />
            <h2
              id="quick-insert-title"
              className="text-base font-bold text-slate-900 dark:text-white"
            >
              Quick Insert & Diagram Generator
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close quick insert dialog"
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Quick insert modes"
          className="flex gap-2 border-b border-gray-200 px-5 pt-3 dark:border-neutral-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "element"}
            onClick={() => setActiveTab("element")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-semibold transition-colors ${
              activeTab === "element"
                ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
                : "border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
          >
            <Shapes size={16} />
            Insert Element
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "mermaid"}
            onClick={() => setActiveTab("mermaid")}
            className={`flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-semibold transition-colors ${
              activeTab === "mermaid"
                ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-400"
                : "border-transparent text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200"
            }`}
          >
            <Network size={16} />
            Mermaid Diagram
          </button>
        </div>

        {activeTab === "element" ? (
          <form onSubmit={handleInsertElement} className="space-y-4 p-5">
            <div>
              <label
                htmlFor="quick-insert-shape"
                className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-neutral-200"
              >
                Element Type
              </label>
              <select
                id="quick-insert-shape"
                aria-label="Element type"
                value={shapeKind}
                onChange={(e) => setShapeKind(e.target.value as QuickShapeKind)}
                className="ui-input block w-full"
              >
                <option value="rectangle">Rectangle</option>
                <option value="ellipse">Ellipse</option>
                <option value="diamond">Diamond</option>
                <option value="sticky">Sticky Note</option>
                <option value="text">Text</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="quick-insert-text"
                className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-neutral-200"
              >
                Label / Text
              </label>
              <input
                ref={textInputRef}
                id="quick-insert-text"
                type="text"
                aria-label="Element text"
                value={elementText}
                onChange={(e) => setElementText(e.target.value)}
                placeholder="Type text to show inside the element..."
                className="ui-input block w-full"
              />
            </div>

            {shapeKind !== "sticky" && (
              <div>
                <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-neutral-200">
                  Color
                </span>
                <div className="flex flex-wrap gap-2">
                  {COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-label={`Color ${preset.label}`}
                      aria-pressed={colorId === preset.id}
                      onClick={() => setColorId(preset.id)}
                      className={`flex items-center gap-1.5 rounded-lg border-2 px-3 py-1.5 text-xs font-semibold transition-all ${
                        colorId === preset.id
                          ? "border-indigo-600 bg-indigo-50 text-indigo-700 dark:border-indigo-400 dark:bg-indigo-950/60 dark:text-indigo-200"
                          : "border-gray-200 bg-white text-slate-700 hover:border-gray-400 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                      }`}
                    >
                      <span
                        className="inline-block h-3 w-3 rounded-full border"
                        style={{
                          backgroundColor: preset.fill,
                          borderColor: preset.stroke,
                        }}
                      />
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="ui-button-secondary px-4"
              >
                Cancel
              </button>
              <button
                type="submit"
                aria-label="Insert element onto canvas"
                className="ui-button-primary px-4"
              >
                Insert onto Canvas
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleGenerateMermaid} className="space-y-4 p-5">
            <div>
              <span className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-neutral-200">
                Templates
              </span>
              <div className="flex flex-wrap gap-2">
                {MERMAID_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    aria-label={`Use ${tpl.label} template`}
                    onClick={() => {
                      setMermaidCode(tpl.code);
                      setMermaidError(null);
                    }}
                    className="rounded-lg border border-gray-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:border-indigo-500 hover:bg-indigo-50 hover:text-indigo-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:border-indigo-400"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="quick-insert-mermaid"
                className="mb-1.5 block text-sm font-medium text-slate-700 dark:text-neutral-200"
              >
                Mermaid Definition
              </label>
              <textarea
                id="quick-insert-mermaid"
                aria-label="Mermaid diagram definition"
                rows={7}
                value={mermaidCode}
                onChange={(e) => setMermaidCode(e.target.value)}
                className="ui-input block w-full font-mono text-xs leading-relaxed"
                placeholder="flowchart TD&#10;  A[Start] --> B[End]"
              />
            </div>

            {mermaidError && (
              <div role="alert" className="ui-alert-error text-xs">
                {mermaidError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="ui-button-secondary px-4"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isGenerating}
                aria-label="Generate diagram onto canvas"
                className="ui-button-primary flex items-center gap-2 px-4"
              >
                {isGenerating ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    Generating...
                  </>
                ) : (
                  "Generate Diagram"
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
