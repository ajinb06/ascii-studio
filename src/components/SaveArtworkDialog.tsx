import { useEffect, useRef, useState } from 'react';
import { ARTWORK_NAME_MAX_LENGTH } from '../gallery/artworkModel';
import { useDialogFocus } from '../hooks/useDialogFocus';

interface SaveArtworkDialogProps {
  open: boolean;
  defaultName: string;
  isSaving: boolean;
  error: string | null;
  onCancel: () => void;
  onSave: (name: string) => void;
}

export function SaveArtworkDialog({
  open,
  defaultName,
  isSaving,
  error,
  onCancel,
  onSave,
}: SaveArtworkDialogProps) {
  const [name, setName] = useState(defaultName);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useDialogFocus({
    open,
    panelRef,
    initialFocusRef: inputRef,
    onEscape: onCancel,
    escapeEnabled: !isSaving,
  });

  useEffect(() => {
    if (!open) return;
    setName(defaultName);
    const timer = window.setTimeout(() => inputRef.current?.select(), 0);
    return () => window.clearTimeout(timer);
  }, [open, defaultName]);

  if (!open) return null;

  const trimmedName = name.trim();
  const canSave = trimmedName.length > 0 && !isSaving;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) {
          onCancel();
        }
      }}
    >
      <div
        ref={panelRef}
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="save-artwork-title"
        tabIndex={-1}
      >
        <div className="modal-header">
          <div className="modal-heading">
            <h2 id="save-artwork-title" className="modal-title">
              Save to Gallery
            </h2>
            <p className="modal-subtitle">Kept in this browser. No upload.</p>
          </div>
          <button
            type="button"
            className="modal-close"
            onClick={onCancel}
            disabled={isSaving}
            aria-label="Close save dialog"
          >
            ×
          </button>
        </div>

        <div className="modal-section">
          <label htmlFor="artwork-name-input" className="control-label">
            Artwork name
          </label>
          <input
            ref={inputRef}
            id="artwork-name-input"
            type="text"
            className="retro-input"
            value={name}
            maxLength={ARTWORK_NAME_MAX_LENGTH}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && canSave) {
                onSave(trimmedName);
              }
            }}
            spellCheck={false}
            placeholder="My ASCII artwork"
          />
          <p className="field-hint">
            {Array.from(name).length}/{ARTWORK_NAME_MAX_LENGTH} · Saves the ASCII text,
            settings and a thumbnail. The original file is not saved.
          </p>
        </div>

        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="retro-btn is-primary"
            onClick={() => onSave(trimmedName)}
            disabled={!canSave}
          >
            {isSaving ? 'Saving…' : 'Save Artwork'}
          </button>
          <button
            type="button"
            className="retro-btn is-secondary"
            onClick={onCancel}
            disabled={isSaving}
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
