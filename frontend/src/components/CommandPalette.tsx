import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Command,
  FilePlus2,
  FileText,
  Folder,
  FolderPlus,
  Home,
  Loader2,
  Moon,
  Search,
  Settings,
  Sun,
  X,
} from "lucide-react";
import * as api from "../api";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import type { Collection, DrawingSummary } from "../types";

export const OPEN_COMMAND_PALETTE_EVENT = "excalidash:open-command-palette";

export const openCommandPalette = () => {
  window.dispatchEvent(new CustomEvent(OPEN_COMMAND_PALETTE_EVENT));
};

type PaletteItem = {
  id: string;
  section: "Actions" | "Folders" | "Drawings";
  title: string;
  subtitle?: string;
  keywords: string;
  icon: React.ReactNode;
  run: () => void | Promise<void>;
};

const AUTH_ROUTES = new Set([
  "/login",
  "/register",
  "/auth-setup",
  "/forgot-password",
  "/reset-password",
  "/reset-password-confirm",
]);

export const CommandPalette: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, authEnabled } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawings, setDrawings] = useState<DrawingSummary[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderName, setFolderName] = useState("");

  const inputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const canUsePalette =
    !AUTH_ROUTES.has(location.pathname) &&
    (isAuthenticated || authEnabled === false);

  const closePalette = useCallback(() => {
    setIsOpen(false);
    setCreatingFolder(false);
    setFolderName("");
    setError(null);
    setBusyMessage(null);
  }, []);

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [drawingsRes, collectionsRes] = await Promise.all([
        api.getDrawings(undefined, undefined, {
          limit: 50,
          offset: 0,
          sortField: "updatedAt",
          sortDirection: "desc",
        }),
        api.getCollections(),
      ]);
      setDrawings(drawingsRes.drawings || []);
      setCollections(collectionsRes || []);
    } catch (err) {
      console.error("[CommandPalette] Failed to load workspace items", err);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleOpen = useCallback(() => {
    if (!canUsePalette) return;
    setQuery("");
    setActiveIndex(0);
    setCreatingFolder(false);
    setFolderName("");
    setError(null);
    setIsOpen(true);
    void loadWorkspaceData();
  }, [canUsePalette, loadWorkspaceData]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "k"
      ) {
        if (!canUsePalette) return;
        event.preventDefault();
        event.stopPropagation();
        if (isOpen) {
          closePalette();
        } else {
          handleOpen();
        }
      } else if (isOpen && event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (creatingFolder) {
          setCreatingFolder(false);
          setError(null);
        } else {
          closePalette();
        }
      }
    };

    const onCustomOpen = () => handleOpen();

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener(OPEN_COMMAND_PALETTE_EVENT, onCustomOpen);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener(OPEN_COMMAND_PALETTE_EVENT, onCustomOpen);
    };
  }, [canUsePalette, closePalette, creatingFolder, handleOpen, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      if (creatingFolder) {
        folderInputRef.current?.focus();
      } else {
        inputRef.current?.focus();
      }
    }, 20);
    return () => window.clearTimeout(timer);
  }, [isOpen, creatingFolder]);

  const collectionNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of collections) map.set(c.id, c.name);
    return map;
  }, [collections]);

  const handleCreateDrawing = useCallback(async () => {
    setBusyMessage("Creating drawing...");
    setError(null);
    try {
      const created = await api.createDrawing("Untitled Drawing", null);
      closePalette();
      navigate(`/editor/${created.id}`, {
        state: { drawingName: "Untitled Drawing" },
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create drawing",
      );
      setBusyMessage(null);
    }
  }, [closePalette, navigate]);

  const handleCreateFolderSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = folderName.trim();
    if (!trimmed) {
      setError("Please enter a folder name.");
      return;
    }
    setBusyMessage("Creating folder...");
    setError(null);
    try {
      const created = await api.createCollection(trimmed);
      window.dispatchEvent(
        new CustomEvent("excalidash:collections-changed", { detail: created }),
      );
      closePalette();
      navigate(`/collections?id=${created.id}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to create folder",
      );
      setBusyMessage(null);
    }
  };

  const allItems = useMemo<PaletteItem[]>(() => {
    const actions: PaletteItem[] = [
      {
        id: "action:new-drawing",
        section: "Actions",
        title: "New Drawing",
        subtitle: "Create a blank whiteboard and open it",
        keywords: "new create drawing whiteboard blank",
        icon: <FilePlus2 size={16} className="text-indigo-600 dark:text-indigo-400" />,
        run: handleCreateDrawing,
      },
      {
        id: "action:new-folder",
        section: "Actions",
        title: "New Folder (Collection)",
        subtitle: "Create a folder to organize drawings",
        keywords: "new create folder collection organize",
        icon: <FolderPlus size={16} className="text-emerald-600 dark:text-emerald-400" />,
        run: () => {
          setCreatingFolder(true);
          setFolderName("");
          setError(null);
        },
      },
      {
        id: "action:home",
        section: "Actions",
        title: "Go to All Drawings",
        subtitle: "Return to the workspace dashboard",
        keywords: "home dashboard all drawings workspace",
        icon: <Home size={16} className="text-slate-600 dark:text-neutral-300" />,
        run: () => {
          closePalette();
          navigate("/");
        },
      },
      {
        id: "action:toggle-theme",
        section: "Actions",
        title: theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode",
        subtitle: "Toggle interface color theme",
        keywords: "theme dark light mode appearance",
        icon:
          theme === "dark" ? (
            <Sun size={16} className="text-amber-500" />
          ) : (
            <Moon size={16} className="text-indigo-500" />
          ),
        run: () => {
          toggleTheme();
          closePalette();
        },
      },
      {
        id: "action:settings",
        section: "Actions",
        title: "Open Settings",
        subtitle: "Manage workspace preferences and account",
        keywords: "settings preferences profile account",
        icon: <Settings size={16} className="text-slate-600 dark:text-neutral-300" />,
        run: () => {
          closePalette();
          navigate("/settings");
        },
      },
    ];

    const folderItems: PaletteItem[] = collections.map((collection) => ({
      id: `folder:${collection.id}`,
      section: "Folders",
      title: collection.name,
      subtitle: "Open folder",
      keywords: `folder collection ${collection.name}`,
      icon: <Folder size={16} className="text-amber-600 dark:text-amber-400" />,
      run: () => {
        closePalette();
        navigate(`/collections?id=${collection.id}`);
      },
    }));

    const drawingItems: PaletteItem[] = drawings.map((drawing) => {
      const folderLabel = drawing.collectionId
        ? collectionNameById.get(drawing.collectionId) || "Collection"
        : "Unorganized";
      return {
        id: `drawing:${drawing.id}`,
        section: "Drawings",
        title: drawing.name,
        subtitle: folderLabel,
        keywords: `drawing whiteboard ${drawing.name} ${folderLabel}`,
        icon: <FileText size={16} className="text-indigo-500 dark:text-indigo-400" />,
        run: () => {
          closePalette();
          navigate(`/editor/${drawing.id}`, {
            state: { drawingName: drawing.name },
          });
        },
      };
    });

    return [...actions, ...folderItems, ...drawingItems];
  }, [
    closePalette,
    collectionNameById,
    collections,
    drawings,
    handleCreateDrawing,
    navigate,
    theme,
    toggleTheme,
  ]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
        item.keywords.toLowerCase().includes(q),
    );
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isOpen || !canUsePalette) return null;

  const groupedSections: Array<{
    section: PaletteItem["section"];
    items: Array<{ item: PaletteItem; flatIndex: number }>;
  }> = [];
  let flatIdx = 0;
  for (const section of ["Actions", "Folders", "Drawings"] as const) {
    const items = filteredItems
      .filter((i) => i.section === section)
      .map((item) => ({ item, flatIndex: flatIdx++ }));
    if (items.length > 0) {
      groupedSections.push({ section, items });
    }
  }

  const runItem = (item?: PaletteItem) => {
    if (!item || busyMessage) return;
    void item.run();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 px-4 pt-[12vh]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closePalette();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="w-full max-w-xl overflow-hidden rounded-2xl border-2 border-slate-900 bg-white shadow-[6px_6px_0px_0px_rgba(15,23,42,0.9)] dark:border-neutral-700 dark:bg-neutral-900 dark:shadow-[6px_6px_0px_0px_rgba(0,0,0,0.75)]"
      >
        {creatingFolder ? (
          <form onSubmit={handleCreateFolderSubmit} className="space-y-4 p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                <FolderPlus size={18} className="text-emerald-600 dark:text-emerald-400" />
                <span>Create New Folder</span>
              </div>
              <button
                type="button"
                onClick={() => setCreatingFolder(false)}
                aria-label="Back to command palette"
                className="rounded-lg p-1 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-neutral-800"
              >
                <X size={16} />
              </button>
            </div>
            <input
              ref={folderInputRef}
              type="text"
              aria-label="New folder name"
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="Enter folder name..."
              className="ui-input block w-full"
            />
            {error && (
              <div role="alert" className="ui-alert-error text-xs">
                {error}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreatingFolder(false)}
                className="ui-button-secondary px-4"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={Boolean(busyMessage)}
                className="ui-button-primary px-4"
              >
                {busyMessage || "Create Folder"}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="flex items-center gap-3 border-b border-gray-200 px-4 py-3 dark:border-neutral-800">
              <Search size={18} className="shrink-0 text-slate-400" />
              <input
                ref={inputRef}
                type="text"
                aria-label="Search drawings, folders, or commands"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveIndex((prev) =>
                      filteredItems.length
                        ? (prev + 1) % filteredItems.length
                        : 0,
                    );
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveIndex((prev) =>
                      filteredItems.length
                        ? (prev - 1 + filteredItems.length) %
                          filteredItems.length
                        : 0,
                    );
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    runItem(filteredItems[activeIndex]);
                  }
                }}
                placeholder="Search drawings, folders, or run a command..."
                className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-neutral-500"
              />
              {loading || busyMessage ? (
                <Loader2 size={16} className="shrink-0 animate-spin text-indigo-500" />
              ) : (
                <kbd className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-400">
                  ESC
                </kbd>
              )}
              <button
                type="button"
                onClick={closePalette}
                aria-label="Close command palette"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
              >
                <X size={16} />
              </button>
            </div>

            {error && (
              <div role="alert" className="mx-4 mt-3 ui-alert-error text-xs">
                {error}
              </div>
            )}

            <div
              role="listbox"
              aria-label="Command palette results"
              className="max-h-[55vh] overflow-y-auto p-2"
            >
              {groupedSections.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500 dark:text-neutral-400">
                  No matching drawings, folders, or commands.
                </div>
              ) : (
                groupedSections.map(({ section, items }) => (
                  <div key={section} className="mb-2 last:mb-0">
                    <div className="px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-neutral-500">
                      {section}
                    </div>
                    {items.map(({ item, flatIndex }) => {
                      const isActive = flatIndex === activeIndex;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="option"
                          aria-selected={isActive}
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          onClick={() => runItem(item)}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
                            isActive
                              ? "bg-indigo-50 text-indigo-900 dark:bg-indigo-950/70 dark:text-indigo-100"
                              : "text-slate-700 hover:bg-slate-100 dark:text-neutral-200 dark:hover:bg-neutral-800/70"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="shrink-0">{item.icon}</span>
                            <span className="truncate font-medium">
                              {item.title}
                            </span>
                          </div>
                          {item.subtitle && (
                            <span className="shrink-0 truncate text-xs text-slate-400 dark:text-neutral-500">
                              {item.subtitle}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))
              )}
            </div>

            <div className="flex items-center justify-between border-t border-gray-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500 dark:border-neutral-800 dark:bg-neutral-950/60 dark:text-neutral-400">
              <div className="flex items-center gap-1.5">
                <Command size={12} />
                <span>Ctrl+K anywhere</span>
              </div>
              <span>↑↓ Navigate · Enter Open · Esc Close</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
