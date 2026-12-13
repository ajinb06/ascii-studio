import {
  MAX_VIDEO_FILE_SIZE_BYTES,
  SUPPORTED_VIDEO_MIME_TYPES,
} from '../../constants/charsets';
import { LoadedVideo } from '../../types/ascii';

const SUPPORTED_VIDEO_EXTENSIONS = new Set(['mp4', 'webm']);

/**
 * Validates whether a File is a supported MP4 or WebM video.
 */
export function validateVideoFile(file: File): string | null {
  if (!file) {
    return 'No file was provided.';
  }

  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mimeLower = file.type.toLowerCase();
  const hasSupportedMime = (SUPPORTED_VIDEO_MIME_TYPES as readonly string[]).some((mime) =>
    mimeLower.startsWith(mime),
  );
  const hasSupportedExtension = SUPPORTED_VIDEO_EXTENSIONS.has(extension);

  if (!hasSupportedMime && !hasSupportedExtension) {
    return `Unsupported video format "${file.name}". Please select an MP4 or WebM file.`;
  }

  if (file.size === 0) {
    return `File "${file.name}" is empty (0 bytes).`;
  }

  if (file.size > MAX_VIDEO_FILE_SIZE_BYTES) {
    return `File "${file.name}" exceeds the 250 MB video size limit.`;
  }

  return null;
}

/**
 * Loads a validated MP4/WebM File into an HTMLVideoElement and resolves once the
 * first frame is decoded and ready for Canvas extraction.
 */
export function loadVideoFromFile(file: File): Promise<LoadedVideo> {
  const validationError = validateVideoFile(file);
  if (validationError) {
    return Promise.reject(new Error(validationError));
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;

    let settled = false;

    const cleanupListeners = () => {
      video.removeEventListener('loadeddata', handleLoadedData);
      video.removeEventListener('error', handleError);
    };

    const handleLoadedData = () => {
      if (settled) return;
      settled = true;
      cleanupListeners();

      const width = video.videoWidth;
      const height = video.videoHeight;
      const duration = Number.isFinite(video.duration) ? video.duration : 0;

      if (width <= 0 || height <= 0) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error(`Video "${file.name}" has invalid dimensions (${width}×${height}).`));
        return;
      }

      if (duration <= 0) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error(`Video "${file.name}" has an invalid or zero duration.`));
        return;
      }

      resolve({
        element: video,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || 'video/unknown',
        width,
        height,
        duration,
        objectUrl,
      });
    };

    const handleError = () => {
      if (settled) return;
      settled = true;
      cleanupListeners();
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error(
          `Unable to decode "${file.name}". Ensure it uses a browser-supported MP4 (H.264) or WebM codec.`,
        ),
      );
    };

    video.addEventListener('loadeddata', handleLoadedData);
    video.addEventListener('error', handleError);
    video.src = objectUrl;
    video.load();
  });
}

/**
 * Stops playback, detaches media source, and revokes the object URL.
 */
export function releaseLoadedVideo(video: LoadedVideo | null): void {
  if (!video) return;

  try {
    video.element.pause();
    video.element.removeAttribute('src');
    video.element.load();
  } catch {
    // Ignore cleanup errors on detached media elements.
  }

  if (video.objectUrl) {
    URL.revokeObjectURL(video.objectUrl);
  }
}
