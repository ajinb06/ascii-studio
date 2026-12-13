import { APP_VERSION } from '../constants/charsets';
import { SystemStatus, WorkspaceMode } from '../types/ascii';
import { StatusBadge } from './StatusBadge';

interface HeaderProps {
  activeMode: WorkspaceMode;
  onModeChange: (mode: WorkspaceMode) => void;
  isGalleryOpen: boolean;
  onOpenGallery: () => void;
  isTextStudioOpen: boolean;
  onOpenTextStudio: () => void;
  status: SystemStatus;
  statusLabel?: string;
}

export function Header({
  activeMode,
  onModeChange,
  isGalleryOpen,
  onOpenGallery,
  isTextStudioOpen,
  onOpenTextStudio,
  status,
  statusLabel,
}: HeaderProps) {
  const isStudioVisible = !isGalleryOpen && !isTextStudioOpen;
  return (
    <header className="studio-header">
      <div className="brand-cluster">
        <div className="brand-mark" aria-hidden="true">
          @#
        </div>
        <div className="brand-titles">
          <h1 className="brand-name">ASCII Studio</h1>
          <span className="version-tag">{APP_VERSION}</span>
        </div>
      </div>

      <nav className="mode-nav" aria-label="Workspace mode">
        <button
          type="button"
          className={`mode-btn ${isStudioVisible && activeMode === 'image' ? 'is-active' : ''}`}
          onClick={() => onModeChange('image')}
          aria-current={isStudioVisible && activeMode === 'image' ? 'page' : undefined}
        >
          <span>Image</span>
        </button>

        <button
          type="button"
          className={`mode-btn ${isTextStudioOpen && !isGalleryOpen ? 'is-active' : ''}`}
          onClick={onOpenTextStudio}
          aria-current={isTextStudioOpen && !isGalleryOpen ? 'page' : undefined}
        >
          <span>Text</span>
        </button>

        <button
          type="button"
          className={`mode-btn ${isStudioVisible && activeMode === 'gif' ? 'is-active' : ''}`}
          onClick={() => onModeChange('gif')}
          aria-current={isStudioVisible && activeMode === 'gif' ? 'page' : undefined}
        >
          <span>GIF</span>
        </button>

        <button
          type="button"
          className={`mode-btn ${isStudioVisible && activeMode === 'video' ? 'is-active' : ''}`}
          onClick={() => onModeChange('video')}
          aria-current={isStudioVisible && activeMode === 'video' ? 'page' : undefined}
        >
          <span>Video</span>
        </button>

        <button
          type="button"
          className={`mode-btn ${isGalleryOpen ? 'is-active' : ''}`}
          onClick={onOpenGallery}
          aria-current={isGalleryOpen ? 'page' : undefined}
        >
          <span>Gallery</span>
        </button>
      </nav>

      <div className="header-telemetry">
        <StatusBadge status={status} detail={statusLabel} />
      </div>
    </header>
  );
}
