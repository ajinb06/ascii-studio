import {
  MAX_IMAGE_FILE_SIZE_BYTES,
  SUPPORTED_IMAGE_MIME_TYPES,
} from '../constants/charsets';
import { LoadedImage } from '../types/ascii';

const SUPPORTED_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp']);

/**
 * Validates whether a File is a supported PNG, JPG, JPEG, or WebP image.
 */
export function validateImageFile(file: File): string | null {
  if (!file) {
    return 'No file was provided.';
  }

  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const hasSupportedMime = (SUPPORTED_IMAGE_MIME_TYPES as readonly string[]).includes(
    file.type.toLowerCase(),
  );
  const hasSupportedExtension = SUPPORTED_EXTENSIONS.has(extension);

  if (!hasSupportedMime && !hasSupportedExtension) {
    return `Unsupported file format "${file.name}". Please select a PNG, JPG, JPEG, or WebP image.`;
  }

  if (file.size === 0) {
    return `File "${file.name}" is empty (0 bytes).`;
  }

  if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
    return `File "${file.name}" exceeds the 25 MB size limit.`;
  }

  return null;
}

/**
 * Loads a validated image File into an HTMLImageElement and resolves with metadata.
 * Callers should invoke `releaseLoadedImage(image)` when replacing or unmounting it.
 */
export function loadImageFromFile(file: File): Promise<LoadedImage> {
  const validationError = validateImageFile(file);
  if (validationError) {
    return Promise.reject(new Error(validationError));
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;

      if (width <= 0 || height <= 0) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error(`Image "${file.name}" has invalid dimensions (${width}x${height}).`));
        return;
      }

      resolve({
        element: img,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || 'image/unknown',
        width,
        height,
        objectUrl,
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error(
          `Unable to decode "${file.name}". The file may be corrupted or not a valid image.`,
        ),
      );
    };

    img.src = objectUrl;
  });
}

/**
 * Releases the object URL allocated for a LoadedImage.
 */
export function releaseLoadedImage(image: LoadedImage | null): void {
  if (image?.objectUrl) {
    URL.revokeObjectURL(image.objectUrl);
  }
}
