import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Archive,
  CheckCircle2,
  Copy,
  Download,
  FileJson,
  FolderArchive,
  Loader2,
  Upload,
  X,
} from "lucide-react";
import clsx from "clsx";
import * as api from "../api";
import { rehydrateFilesForExport } from "../utils/rehydrateFiles";

type WorkspaceBackupModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onRestored: () => void;
};

type BackupCollectionRecord = {
  id: string;
  name: string;
};

type BackupDrawingRecord = {
  id: string;
  name: string;
  collectionId: string | null;
  elements: any[];
  appState: Record<string, any>;
  files: Record<string, any>;
};

type WorkspaceBackupPayload = {
  format: "excalidash-workspace-backup";
  version: 1;
  exportedAt: string;
  collections: BackupCollectionRecord[];
  drawings: BackupDrawingRecord[];
};

const formatTimestampForFilename = (date: Date): string => {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
};

const parseBackupPayload = (rawText: string): WorkspaceBackupPayload => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Invalid JSON file. Please choose a valid ExcaliDash workspace backup.");
  }

  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("Backup file must be a JSON object.");
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.format !== "excalidash-workspace-backup" || obj.version !== 1) {
    throw new Error(
      "Unrecognized backup format. Expected an ExcaliDash workspace backup (v1).",
    );
  }

  if (!Array.isArray(obj.collections) || !Array.isArray(obj.drawings)) {
    throw new Error("Backup file is missing collections or drawings lists.");
  }

  const collections: BackupCollectionRecord[] = obj.collections
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as Record<string, unknown>).id === "string" &&
        typeof (item as Record<string, unknown>).name === "string",
    )
    .map((item) => ({
      id: String(item.id),
      name: String(item.name).trim() || "Untitled Folder",
    }));

  const drawings: BackupDrawingRecord[] = obj.drawings
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as Record<string, unknown>).name === "string",
    )
    .map((item, idx) => ({
      id: typeof item.id === "string" ? item.id : `restored-${idx}`,
      name: String(item.name).trim() || "Untitled Drawing",
      collectionId:
        typeof item.collectionId === "string" ? item.collectionId : null,
      elements: Array.isArray(item.elements) ? item.elements : [],
      appState:
        typeof item.appState === "object" && item.appState !== null
          ? (item.appState as Record<string, any>)
          : {},
      files:
        typeof item.files === "object" && item.files !== null
          ? (item.files as Record<string, any>)
          : {},
    }));

  return {
    format: "excalidash-workspace-backup",
    version: 1,
    exportedAt:
      typeof obj.exportedAt === "string"
        ? obj.exportedAt
        : new Date().toISOString(),
    collections,
    drawings,
  };
};

const fetchAllDrawingSummaries = async () => {
  const all = [];
  let offset = 0;
  const limit = 200;
  while (true) {
    const page = await api.getDrawings(undefined, undefined, {
      limit,
      offset,
      sortField: "updatedAt",
      sortDirection: "desc",
    });
    all.push(...page.drawings);
    offset += page.drawings.length;
    if (page.drawings.length < limit || offset >= page.totalCount) {
      break;
    }
  }
  return all;
};

export const WorkspaceBackupModal: React.FC<WorkspaceBackupModalProps> = ({
  isOpen,
  onClose,
  onRestored,
}) => {
  const [tab, setTab] = useState<"export" | "restore">("export");
  const [summaryCounts, setSummaryCounts] = useState<{
    collections: number;
    drawings: number;
  } | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [progressText, setProgressText] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastExportJson, setLastExportJson] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  // Restore state
  const [restoreSourceName, setRestoreSourceName] = useState<string | null>(
    null,
  );
  const [parsedBackup, setParsedBackup] =
    useState<WorkspaceBackupPayload | null>(null);
  const [pasteText, setPasteText] = useState("");
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [reuseMatchingFolders, setReuseMatchingFolders] = useState(true);
  const [skipDuplicateDrawings, setSkipDuplicateDrawings] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadWorkspaceCounts = useCallback(async () => {
    try {
      const [cols, drawingsPage] = await Promise.all([
        api.getCollections(),
        api.getDrawings(undefined, undefined, { limit: 1, offset: 0 }),
      ]);
      const ownedCollections = cols.filter(
        (c) => c.id !== "trash" && !c.sharedRole,
      );
      setSummaryCounts({
        collections: ownedCollections.length,
        drawings: drawingsPage.totalCount,
      });
    } catch {
      setSummaryCounts(null);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setStatusMessage(null);
    setProgressText(null);
    setCopiedJson(false);
    void loadWorkspaceCounts();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isWorking) {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, isWorking, loadWorkspaceCounts, onClose]);

  const handleExport = async () => {
    setIsWorking(true);
    setError(null);
    setStatusMessage(null);
    setProgressText("Reading folders and drawing list...");
    setCopiedJson(false);
    try {
      const [allCollections, summaries] = await Promise.all([
        api.getCollections(),
        fetchAllDrawingSummaries(),
      ]);
      const ownedCollections = allCollections
        .filter((c) => c.id !== "trash" && !c.sharedRole)
        .map((c) => ({ id: c.id, name: c.name }));
      const ownedCollectionIds = new Set(ownedCollections.map((c) => c.id));

      const drawings: BackupDrawingRecord[] = [];
      for (let i = 0; i < summaries.length; i++) {
        const item = summaries[i];
        setProgressText(
          `Exporting drawing ${i + 1} / ${summaries.length}: ${item.name}`,
        );
        const full = await api.getDrawing(item.id, { omitPreview: true });
        const embeddedFiles = await rehydrateFilesForExport(
          full.files || {},
          full.id,
        );
        drawings.push({
          id: full.id,
          name: full.name,
          collectionId:
            full.collectionId && ownedCollectionIds.has(full.collectionId)
              ? full.collectionId
              : null,
          elements: Array.isArray(full.elements) ? full.elements : [],
          appState: {
            gridSize: full.appState?.gridSize ?? null,
            ...(full.appState?.gridStep != null && {
              gridStep: full.appState.gridStep,
            }),
            ...(full.appState?.gridModeEnabled != null && {
              gridModeEnabled: full.appState.gridModeEnabled,
            }),
            viewBackgroundColor:
              full.appState?.viewBackgroundColor ?? "#ffffff",
          },
          files: embeddedFiles,
        });
      }

      const payload: WorkspaceBackupPayload = {
        format: "excalidash-workspace-backup",
        version: 1,
        exportedAt: new Date().toISOString(),
        collections: ownedCollections,
        drawings,
      };
      const serialized = JSON.stringify(payload, null, 2);
      setLastExportJson(serialized);

      const blob = new Blob([serialized], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `excalidash-backup-${formatTimestampForFilename(new Date())}.excalidash-backup.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setStatusMessage(
        `Backup downloaded: ${ownedCollections.length} folder(s) and ${drawings.length} drawing(s).`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to export workspace backup.",
      );
    } finally {
      setIsWorking(false);
      setProgressText(null);
    }
  };

  const handleCopyLastExport = async () => {
    if (!lastExportJson) return;
    try {
      await navigator.clipboard.writeText(lastExportJson);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      setError("Could not copy to clipboard in this environment.");
    }
  };

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    setStatusMessage(null);
    try {
      const text = await file.text();
      const payload = parseBackupPayload(text);
      setParsedBackup(payload);
      setRestoreSourceName(file.name);
      setPasteText("");
    } catch (err) {
      setParsedBackup(null);
      setRestoreSourceName(null);
      setError(err instanceof Error ? err.message : "Failed to read backup file.");
    }
  };

  const handleParsePastedJson = () => {
    setError(null);
    setStatusMessage(null);
    try {
      const payload = parseBackupPayload(pasteText);
      setParsedBackup(payload);
      setRestoreSourceName("Pasted JSON snapshot");
    } catch (err) {
      setParsedBackup(null);
      setRestoreSourceName(null);
      setError(err instanceof Error ? err.message : "Invalid backup JSON.");
    }
  };

  const handleRestore = async () => {
    if (!parsedBackup) return;
    setIsWorking(true);
    setError(null);
    setStatusMessage(null);
    setProgressText("Preparing destination folders...");

    try {
      const existingCollections = (await api.getCollections()).filter(
        (c) => c.id !== "trash" && !c.sharedRole,
      );
      const existingFolderByName = new Map<string, string>();
      for (const col of existingCollections) {
        existingFolderByName.set(col.name.trim().toLowerCase(), col.id);
      }

      const collectionIdMap = new Map<string, string>();
      let createdFolders = 0;
      for (const col of parsedBackup.collections) {
        const key = col.name.trim().toLowerCase();
        const existingId = reuseMatchingFolders
          ? existingFolderByName.get(key)
          : undefined;
        if (existingId) {
          collectionIdMap.set(col.id, existingId);
        } else {
          setProgressText(`Creating folder "${col.name}"...`);
          const created = await api.createCollection(col.name);
          collectionIdMap.set(col.id, created.id);
          existingFolderByName.set(key, created.id);
          createdFolders += 1;
        }
      }

      const existingKeys = new Set<string>();
      if (skipDuplicateDrawings) {
        setProgressText("Checking existing drawings...");
        const summaries = await fetchAllDrawingSummaries();
        for (const s of summaries) {
          existingKeys.add(
            `${s.collectionId ?? "null"}::${s.name.trim().toLowerCase()}`,
          );
        }
      }

      let restoredDrawings = 0;
      let skippedDrawings = 0;
      for (let i = 0; i < parsedBackup.drawings.length; i++) {
        const item = parsedBackup.drawings[i];
        const targetCollectionId = item.collectionId
          ? (collectionIdMap.get(item.collectionId) ?? null)
          : null;
        const dupKey = `${targetCollectionId ?? "null"}::${item.name.trim().toLowerCase()}`;
        if (skipDuplicateDrawings && existingKeys.has(dupKey)) {
          skippedDrawings += 1;
          continue;
        }

        setProgressText(
          `Restoring drawing ${i + 1} / ${parsedBackup.drawings.length}: ${item.name}`,
        );
        const created = await api.createDrawing(item.name, targetCollectionId);
        await api.updateDrawing(created.id, {
          name: item.name,
          collectionId: targetCollectionId,
          elements: item.elements,
          appState: item.appState,
          files: item.files,
        });
        existingKeys.add(dupKey);
        restoredDrawings += 1;
      }

      onRestored();
      await loadWorkspaceCounts();
      setStatusMessage(
        `Restore complete: created ${createdFolders} folder(s), restored ${restoredDrawings} drawing(s)` +
          (skippedDrawings > 0 ? `, skipped ${skippedDrawings} duplicate(s).` : "."),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to restore workspace backup.",
      );
    } finally {
      setIsWorking(false);
      setProgressText(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isWorking) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-backup-title"
        className="w-full max-w-lg rounded-2xl border-2 border-slate-800 bg-white shadow-2xl dark:border-neutral-700 dark:bg-neutral-900"
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-neutral-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
              <Archive size={17} />
            </div>
            <div>
              <h2
                id="workspace-backup-title"
                className="text-base font-bold text-gray-900 dark:text-white"
              >
                Workspace Backup &amp; Restore
              </h2>
              <p className="text-xs text-gray-500 dark:text-neutral-400">
                Export or restore all local folders and drawings in one file
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isWorking}
            onClick={onClose}
            aria-label="Close backup modal"
            className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        <div
          className="flex border-b border-gray-200 px-5 pt-3 dark:border-neutral-800"
          role="tablist"
          aria-label="Backup actions"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "export"}
            disabled={isWorking}
            onClick={() => {
              setTab("export");
              setError(null);
              setStatusMessage(null);
            }}
            className={clsx(
              "flex items-center gap-1.5 border-b-2 px-3 pb-2.5 text-sm font-semibold transition-colors",
              tab === "export"
                ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-300"
                : "border-transparent text-gray-500 hover:text-gray-800 dark:text-neutral-400 dark:hover:text-neutral-200",
            )}
          >
            <Download size={15} />
            Export Snapshot
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "restore"}
            disabled={isWorking}
            onClick={() => {
              setTab("restore");
              setError(null);
              setStatusMessage(null);
            }}
            className={clsx(
              "flex items-center gap-1.5 border-b-2 px-3 pb-2.5 text-sm font-semibold transition-colors",
              tab === "restore"
                ? "border-indigo-600 text-indigo-600 dark:border-indigo-400 dark:text-indigo-300"
                : "border-transparent text-gray-500 hover:text-gray-800 dark:text-neutral-400 dark:hover:text-neutral-200",
            )}
          >
            <Upload size={15} />
            Restore Snapshot
          </button>
        </div>

        <div className="space-y-4 p-5">
          {tab === "export" ? (
            <>
              <div className="rounded-xl border border-gray-200 bg-gray-50/80 p-4 dark:border-neutral-800 dark:bg-neutral-950/60">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
                    <FolderArchive size={16} className="text-indigo-500" />
                    Current Local Workspace
                  </div>
                  {summaryCounts ? (
                    <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                      {summaryCounts.collections} folders · {summaryCounts.drawings}{" "}
                      drawings
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-gray-600 dark:text-neutral-400">
                  Saves every folder, drawing canvas, and embedded image into a
                  portable{" "}
                  <code className="rounded bg-gray-200/80 px-1 py-0.5 text-[11px] dark:bg-neutral-800">
                    .excalidash-backup.json
                  </code>{" "}
                  snapshot that can be restored on any Dopame OS device.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {lastExportJson ? (
                  <button
                    type="button"
                    onClick={handleCopyLastExport}
                    disabled={isWorking}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3.5 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
                  >
                    <Copy size={14} />
                    {copiedJson ? "Copied!" : "Copy Backup JSON"}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={isWorking}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {isWorking ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Download size={15} />
                  )}
                  Export Workspace Backup
                </button>
              </div>
            </>
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.excalidash-backup.json"
                className="hidden"
                onChange={handleFileChange}
              />

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-xl border-2 border-dashed border-indigo-400 bg-indigo-50/60 px-4 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-100/70 dark:border-indigo-500/60 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-950/70"
                >
                  <FileJson size={16} />
                  Choose Backup File
                </button>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => setShowPasteBox((v) => !v)}
                  className="rounded-xl border border-gray-300 px-3 py-2 text-xs font-medium text-gray-600 hover:bg-gray-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                  {showPasteBox ? "Hide JSON paste" : "Or paste backup JSON"}
                </button>
              </div>

              {showPasteBox ? (
                <div className="space-y-2">
                  <textarea
                    rows={4}
                    value={pasteText}
                    onChange={(e) => setPasteText(e.target.value)}
                    placeholder='Paste contents of .excalidash-backup.json here...'
                    aria-label="Backup JSON content"
                    className="w-full rounded-xl border border-gray-300 bg-white p-2.5 font-mono text-xs text-gray-900 outline-none focus:border-indigo-500 dark:border-neutral-700 dark:bg-neutral-950 dark:text-white"
                  />
                  <button
                    type="button"
                    disabled={isWorking || !pasteText.trim()}
                    onClick={handleParsePastedJson}
                    className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-gray-700 disabled:opacity-50 dark:bg-neutral-700 dark:hover:bg-neutral-600"
                  >
                    Load Pasted Backup
                  </button>
                </div>
              ) : null}

              {parsedBackup ? (
                <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-bold text-emerald-900 dark:text-emerald-200">
                      {restoreSourceName}
                    </span>
                    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200">
                      {parsedBackup.collections.length} folders ·{" "}
                      {parsedBackup.drawings.length} drawings
                    </span>
                  </div>
                  <div className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                    Exported at:{" "}
                    {new Date(parsedBackup.exportedAt).toLocaleString()}
                  </div>

                  <div className="space-y-2 pt-1 text-xs text-gray-700 dark:text-neutral-200">
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={reuseMatchingFolders}
                        onChange={(e) =>
                          setReuseMatchingFolders(e.target.checked)
                        }
                        className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>Reuse existing folders with the same name</span>
                    </label>
                    <label className="flex cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        checked={skipDuplicateDrawings}
                        onChange={(e) =>
                          setSkipDuplicateDrawings(e.target.checked)
                        }
                        className="rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>
                        Skip drawings with the same name in the target folder
                      </span>
                    </label>
                  </div>
                </div>
              ) : null}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleRestore}
                  disabled={isWorking || !parsedBackup}
                  className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {isWorking ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <Upload size={15} />
                  )}
                  Restore Workspace
                </button>
              </div>
            </>
          )}

          {progressText ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl bg-indigo-50 px-3 py-2 text-xs font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300"
            >
              <Loader2 size={14} className="animate-spin shrink-0" />
              <span className="truncate">{progressText}</span>
            </div>
          ) : null}

          {statusMessage ? (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
            >
              <CheckCircle2 size={15} className="shrink-0" />
              <span>{statusMessage}</span>
            </div>
          ) : null}

          {error ? (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 px-3 py-2.5 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
            >
              {error}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
