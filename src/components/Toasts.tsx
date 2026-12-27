import type { ToastMessage, UndoState } from '../types';

export function Toasts({ toast }: { toast: ToastMessage | null }) {
  return (
    <div className="toast-wrap" aria-live="polite" aria-atomic="true">
      {toast && (
        <div key={toast.id} className="toast">
          {toast.text}
        </div>
      )}
    </div>
  );
}

export function UndoSnackbar({ undo, onUndo }: { undo: UndoState | null; onUndo: () => void }) {
  if (!undo) return null;
  return (
    <div className="undo-wrap" role="status">
      <span className="undo-text">{undo.message}</span>
      <button type="button" className="undo-btn" onClick={onUndo}>
        ביטול
      </button>
    </div>
  );
}
