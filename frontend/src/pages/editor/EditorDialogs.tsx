import React from "react";
import { HistoryPanel } from "../../components/HistoryPanel";
import { QuickInsertModal } from "../../components/QuickInsertModal";
import { CanvasOutlineDrawer } from "../../components/CanvasOutlineDrawer";
import type { DrawingSnapshotFull } from "../../api";

type EditorDialogsProps = {
  drawingId?: string;
  canEdit: boolean;
  excalidrawAPI: React.MutableRefObject<any>;
  historyButtonRef: React.RefObject<HTMLButtonElement>;
  getCurrentVersion: () => number | null;
  isHistoryOpen: boolean;
  isQuickInsertOpen: boolean;
  isOutlineOpen: boolean;
  outlineRevision: number;
  onPreviewHistory: (snapshot: DrawingSnapshotFull | null) => void;
  onRestoreSnapshot: (snapshotId: string) => Promise<void>;
  onCloseHistory: () => void;
  onCloseQuickInsert: () => void;
  onCloseOutline: () => void;
};

export const EditorDialogs: React.FC<EditorDialogsProps> = ({
  drawingId,
  canEdit,
  excalidrawAPI,
  historyButtonRef,
  getCurrentVersion,
  isHistoryOpen,
  isQuickInsertOpen,
  isOutlineOpen,
  outlineRevision,
  onPreviewHistory,
  onRestoreSnapshot,
  onCloseHistory,
  onCloseQuickInsert,
  onCloseOutline,
}) => {
  if (!drawingId) return null;

  return (
    <>
      <HistoryPanel
        drawingId={drawingId}
        anchorRef={historyButtonRef}
        getCurrentVersion={getCurrentVersion}
        isOpen={isHistoryOpen}
        onClose={onCloseHistory}
        onPreview={onPreviewHistory}
        onRestoreSnapshot={onRestoreSnapshot}
        onRestore={() => window.location.reload()}
      />
      <QuickInsertModal
        isOpen={isQuickInsertOpen}
        onClose={onCloseQuickInsert}
        excalidrawAPI={excalidrawAPI}
        canEdit={canEdit}
      />
      <CanvasOutlineDrawer
        isOpen={isOutlineOpen}
        onClose={onCloseOutline}
        excalidrawAPI={excalidrawAPI}
        sceneRevision={outlineRevision}
      />
    </>
  );
};
