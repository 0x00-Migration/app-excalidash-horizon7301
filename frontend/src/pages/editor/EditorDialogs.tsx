import React from "react";
import { HistoryPanel } from "../../components/HistoryPanel";
import { QuickInsertModal } from "../../components/QuickInsertModal";
import type { DrawingSnapshotFull } from "../../api";

type EditorDialogsProps = {
  drawingId?: string;
  canEdit: boolean;
  excalidrawAPI: React.MutableRefObject<any>;
  historyButtonRef: React.RefObject<HTMLButtonElement>;
  getCurrentVersion: () => number | null;
  isHistoryOpen: boolean;
  isQuickInsertOpen: boolean;
  onPreviewHistory: (snapshot: DrawingSnapshotFull | null) => void;
  onRestoreSnapshot: (snapshotId: string) => Promise<void>;
  onCloseHistory: () => void;
  onCloseQuickInsert: () => void;
};

export const EditorDialogs: React.FC<EditorDialogsProps> = ({
  drawingId,
  canEdit,
  excalidrawAPI,
  historyButtonRef,
  getCurrentVersion,
  isHistoryOpen,
  isQuickInsertOpen,
  onPreviewHistory,
  onRestoreSnapshot,
  onCloseHistory,
  onCloseQuickInsert,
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
    </>
  );
};
