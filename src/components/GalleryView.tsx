import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COLOR_MODE_OPTIONS } from '../constants/charsets';
import {
  filterAndSortArtworks,
  formatArtworkDate,
  getSourceTypeLabel,
} from '../gallery/artworkModel';
import {
  GalleryStorageError,
  deleteArtwork,
  getArtwork,
  isGallerySupported,
  listArtworks,
} from '../storage/artworkStore';
import {
  GalleryArtwork,
  GalleryArtworkSummary,
  GallerySortOrder,
  GallerySourceFilter,
} from '../types/gallery';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { ArtworkPreviewDialog } from './ArtworkPreviewDialog';

interface GalleryViewProps {
  onBackToStudio: () => void;
}

const SOURCE_FILTERS: Array<{ id: GallerySourceFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'image', label: 'Image' },
  { id: 'text', label: 'Text' },
  { id: 'video-frame', label: 'Video' },
];

function getColorModeLabel(colorMode: string): string {
  return (
    COLOR_MODE_OPTIONS.find((option) => option.id === colorMode)?.label ?? colorMode
  );
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof GalleryStorageError) return error.message;
  if (error instanceof Error) return error.message;
  return fallback;
}

export function GalleryView({ onBackToStudio }: GalleryViewProps) {
  const [artworks, setArtworks] = useState<GalleryArtworkSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<GallerySourceFilter>('all');
  const [sortOrder, setSortOrder] = useState<GallerySortOrder>('newest');
  const [previewSummary, setPreviewSummary] = useState<GalleryArtworkSummary | null>(null);
  const [previewArtwork, setPreviewArtwork] = useState<GalleryArtwork | null>(null);
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<GalleryArtworkSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const previewRequestRef = useRef(0);
  const previewPanelRef = useRef<HTMLDivElement | null>(null);
  const deletePanelRef = useRef<HTMLDivElement | null>(null);

  const supported = useMemo(() => isGallerySupported(), []);

  useEffect(() => {
    if (!supported) {
      setIsLoading(false);
      setLoadError(
        'This browser does not support IndexedDB, so saved artwork cannot be shown.',
      );
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setLoadError(null);

    listArtworks()
      .then((rows) => {
        if (cancelled) return;
        setArtworks(rows);
        setIsLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(errorMessage(error, 'Could not load the gallery.'));
        setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [supported, reloadToken]);

  const visibleArtworks = useMemo(
    () =>
      filterAndSortArtworks(artworks, {
        search,
        source: sourceFilter,
        sort: sortOrder,
      }),
    [artworks, search, sourceFilter, sortOrder],
  );

  const hasFilters = search.trim().length > 0 || sourceFilter !== 'all';

  const clearFilters = () => {
    setSearch('');
    setSourceFilter('all');
  };

  const closePreview = useCallback(() => {
    previewRequestRef.current += 1;
    setPreviewSummary(null);
    setPreviewArtwork(null);
    setPreviewError(null);
    setIsPreviewLoading(false);
  }, []);

  const handleOpenPreview = async (summary: GalleryArtworkSummary) => {
    const requestId = previewRequestRef.current + 1;
    previewRequestRef.current = requestId;
    setPreviewSummary(summary);
    setPreviewArtwork(null);
    setPreviewError(null);
    setIsPreviewLoading(true);

    try {
      const artwork = await getArtwork(summary.id);
      if (requestId !== previewRequestRef.current) return;

      if (!artwork) {
        setPreviewError(
          'This artwork is no longer in the gallery. It may have been deleted.',
        );
        setArtworks((current) => current.filter((item) => item.id !== summary.id));
        try {
          await deleteArtwork(summary.id);
        } catch {
          // The card is already hidden. A later refresh can retry the cleanup.
        }
      } else {
        setPreviewArtwork(artwork);
      }
    } catch (error) {
      if (requestId !== previewRequestRef.current) return;
      setPreviewError(errorMessage(error, 'Could not load this artwork.'));
    } finally {
      if (requestId === previewRequestRef.current) setIsPreviewLoading(false);
    }
  };

  useEffect(() => () => {
    previewRequestRef.current += 1;
  }, []);

  const handleConfirmDelete = async () => {
    if (!pendingDelete || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await deleteArtwork(pendingDelete.id);
      setArtworks((current) => current.filter((item) => item.id !== pendingDelete.id));
      setPendingDelete(null);
    } catch (error) {
      setDeleteError(errorMessage(error, 'Could not delete this artwork.'));
    } finally {
      setIsDeleting(false);
    }
  };

  const cancelDelete = useCallback(() => {
    setPendingDelete(null);
    setDeleteError(null);
  }, []);

  // The loading panel and the delete confirmation use the shared focus rules.
  useDialogFocus({
    open: previewSummary !== null && previewArtwork === null,
    panelRef: previewPanelRef,
    onEscape: closePreview,
  });

  useDialogFocus({
    open: pendingDelete !== null,
    panelRef: deletePanelRef,
    onEscape: cancelDelete,
    escapeEnabled: !isDeleting,
  });

  const countLabel = `${artworks.length} saved artwork${artworks.length === 1 ? '' : 's'}`;

  return (
    <main className="gallery-view" aria-label="Saved ASCII artwork gallery">
      <header className="gallery-header">
        <div>
          <p className="empty-eyebrow">Local collection</p>
          <h2 className="gallery-title">Gallery</h2>
          <p className="gallery-subtitle">
            {countLabel} · stored in this browser
          </p>
        </div>
        <button type="button" className="retro-btn is-secondary" onClick={onBackToStudio}>
          Back to Studio
        </button>
      </header>

      {artworks.length > 0 && (
        <div className="gallery-toolbar">
          <div className="gallery-search">
            <label htmlFor="gallery-search-input" className="control-label">
              Search
            </label>
            <input
              id="gallery-search-input"
              type="search"
              className="retro-input"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search artwork names"
              autoComplete="off"
            />
          </div>

          <div className="gallery-filter">
            <span className="control-label">Source</span>
            <div className="gallery-filter-group" role="group" aria-label="Filter by source">
              {SOURCE_FILTERS.map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  className={`gallery-filter-btn ${
                    sourceFilter === filter.id ? 'is-active' : ''
                  }`}
                  onClick={() => setSourceFilter(filter.id)}
                  aria-pressed={sourceFilter === filter.id}
                >
                  {filter.label}
                </button>
              ))}
            </div>
          </div>

          <div className="gallery-sort">
            <label htmlFor="gallery-sort-select" className="control-label">
              Sort
            </label>
            <select
              id="gallery-sort-select"
              className="retro-select"
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value as GallerySortOrder)}
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </div>
        </div>
      )}

      {isLoading && (
        <div className="gallery-status" role="status">
          <span className="loading-spinner" aria-hidden="true" />
          <span>Loading saved artwork…</span>
        </div>
      )}

      {!isLoading && loadError && (
        <div className="gallery-empty" role="alert">
          <h3 className="gallery-empty-title">The gallery could not load</h3>
          <p className="gallery-empty-text">{loadError}</p>
          <button
            type="button"
            className="retro-btn is-secondary"
            onClick={() => setReloadToken((value) => value + 1)}
          >
            Try Again
          </button>
        </div>
      )}

      {!isLoading && !loadError && artworks.length === 0 && (
        <div className="gallery-empty">
          <span className="gallery-empty-mark" aria-hidden="true">
            ▦
          </span>
          <h3 className="gallery-empty-title">No saved artwork yet</h3>
          <p className="gallery-empty-text">
            Save an image, video frame or text creation from the studio. Artworks
            stay in this browser and never leave this device.
          </p>
          <button type="button" className="retro-btn is-primary" onClick={onBackToStudio}>
            Back to Studio
          </button>
        </div>
      )}

      {!isLoading && !loadError && artworks.length > 0 && visibleArtworks.length === 0 && (
        <div className="gallery-empty">
          <h3 className="gallery-empty-title">No artwork matches these filters</h3>
          <p className="gallery-empty-text">
            Try another name or show all sources.
          </p>
          <button type="button" className="retro-btn is-secondary" onClick={clearFilters}>
            Clear Filters
          </button>
        </div>
      )}

      {!isLoading && !loadError && visibleArtworks.length > 0 && (
        <>
          <p className="gallery-result-count" role="status">
            Showing {visibleArtworks.length} of {artworks.length}
          </p>
          <div className="gallery-grid">
            {visibleArtworks.map((artwork) => (
              <article key={artwork.id} className="artwork-card">
                <div className="artwork-thumb">
                  <img
                    src={artwork.thumbnailDataUrl}
                    alt={`ASCII thumbnail for ${artwork.name}`}
                    loading="lazy"
                  />
                  <span className="artwork-source-badge">
                    {getSourceTypeLabel(artwork.sourceType)}
                  </span>
                </div>

                <div className="artwork-body">
                  <h3 className="artwork-name" title={artwork.name}>
                    {artwork.name}
                  </h3>
                  <p className="artwork-date">{formatArtworkDate(artwork.createdAt)}</p>

                  <div className="artwork-tags">
                    <span className="format-chip">
                      {getColorModeLabel(artwork.colorMode)}
                    </span>
                    <span className="format-chip">
                      {artwork.columns}×{artwork.rows}
                    </span>
                  </div>

                  <div className="artwork-actions">
                    <button
                      type="button"
                      className="retro-btn is-secondary"
                      onClick={() => void handleOpenPreview(artwork)}
                    >
                      Preview
                    </button>
                    <button
                      type="button"
                      className="retro-btn is-secondary is-danger-ghost"
                      onClick={() => {
                        setDeleteError(null);
                        setPendingDelete(artwork);
                      }}
                      aria-label={`Delete ${artwork.name}`}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
          {hasFilters && (
            <button type="button" className="mini-link-btn" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </>
      )}

      <ArtworkPreviewDialog artwork={previewArtwork} onClose={closePreview} />

      {previewSummary && !previewArtwork && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closePreview();
          }}
        >
          <div
            ref={previewPanelRef}
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="artwork-preview-loading-title"
            tabIndex={-1}
          >
            <div className="modal-header">
              <div className="modal-heading">
                <h2 id="artwork-preview-loading-title" className="modal-title">
                  {previewSummary.name}
                </h2>
                <p className="modal-subtitle">
                  {isPreviewLoading ? 'Loading saved artwork…' : 'Preview unavailable'}
                </p>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={closePreview}
                aria-label="Close artwork preview"
              >
                ×
              </button>
            </div>

            {isPreviewLoading && (
              <div className="gallery-status" role="status">
                <span className="loading-spinner" aria-hidden="true" />
                <span>Loading the complete artwork…</span>
              </div>
            )}

            {previewError && (
              <p className="field-error" role="alert">
                {previewError}
              </p>
            )}

            {!isPreviewLoading && (
              <div className="modal-actions">
                <button type="button" className="retro-btn is-secondary" onClick={closePreview}>
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {pendingDelete && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isDeleting) {
              setPendingDelete(null);
              setDeleteError(null);
            }
          }}
        >
          <div
            ref={deletePanelRef}
            className="modal-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-artwork-title"
            aria-describedby="delete-artwork-description"
            tabIndex={-1}
          >
            <div className="modal-header">
              <div className="modal-heading">
                <h2 id="delete-artwork-title" className="modal-title">
                  Delete artwork
                </h2>
                <p className="modal-subtitle">{pendingDelete.name}</p>
              </div>
              <button
                type="button"
                className="modal-close"
                onClick={() => {
                  setPendingDelete(null);
                  setDeleteError(null);
                }}
                disabled={isDeleting}
                aria-label="Close delete dialog"
              >
                ×
              </button>
            </div>

            <p className="modal-copy" id="delete-artwork-description">
              This removes the saved artwork from this browser. This action cannot be
              undone.
            </p>

            {deleteError && (
              <p className="field-error" role="alert">
                {deleteError}
              </p>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="retro-btn is-danger"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
              >
                {isDeleting ? 'Deleting…' : 'Delete Artwork'}
              </button>
              <button
                type="button"
                className="retro-btn is-secondary"
                onClick={() => {
                  setPendingDelete(null);
                  setDeleteError(null);
                }}
                disabled={isDeleting}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
