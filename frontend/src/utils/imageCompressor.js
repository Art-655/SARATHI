/**
 * SARATHI Client-Side Mobile Image Compressor
 * 
 * Automatically compresses large high-resolution smartphone camera photos (10MB-20MB)
 * down to under 2.5MB (well within PMC portal's 3MB ceiling) while preserving
 * sharp civic evidence detail (text, signboards, potholes, street debris)
 * and retaining camera EXIF GPS metadata for automated Pune Ward/Prabhag routing.
 */

/**
 * Extracts EXIF APP1 marker block from a JPEG ArrayBuffer
 */
function extractExifBlock(arrayBuffer) {
  try {
    const view = new DataView(arrayBuffer);
    if (view.byteLength < 4 || view.getUint16(0) !== 0xFFD8) {
      return null;
    }
    let offset = 2;
    while (offset < view.byteLength - 4) {
      const marker = view.getUint16(offset);
      offset += 2;
      if (marker === 0xFFE1) {
        // APP1 EXIF segment found
        const length = view.getUint16(offset);
        return arrayBuffer.slice(offset - 2, offset + length);
      }
      if ((marker & 0xFF00) !== 0xFF00) break;
      const length = view.getUint16(offset);
      offset += length;
    }
  } catch (e) {
    console.debug('EXIF extraction skipped:', e);
  }
  return null;
}

/**
 * Injects an EXIF APP1 marker block into a newly generated canvas JPEG dataURL
 */
function injectExifBlock(jpegDataUrl, exifBlock) {
  if (!exifBlock) return jpegDataUrl;
  try {
    const rawBase64 = jpegDataUrl.split(',')[1];
    const binaryStr = atob(rawBase64);
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }

    if (bytes[0] !== 0xFF || bytes[1] !== 0xD8) return jpegDataUrl;

    // Find insertion point (after APP0 if present, or immediately after SOI)
    let insertPos = 2;
    const view = new DataView(bytes.buffer);
    if (view.getUint16(2) === 0xFFE0) {
      const app0Len = view.getUint16(4);
      insertPos = 4 + app0Len;
    }

    const exifBytes = new Uint8Array(exifBlock);
    const combined = new Uint8Array(bytes.length + exifBytes.length);
    combined.set(bytes.subarray(0, insertPos), 0);
    combined.set(exifBytes, insertPos);
    combined.set(bytes.subarray(insertPos), insertPos + exifBytes.length);

    let binary = '';
    const chunk = 8192;
    for (let i = 0; i < combined.length; i += chunk) {
      binary += String.fromCharCode.apply(null, combined.subarray(i, i + chunk));
    }
    return 'data:image/jpeg;base64,' + btoa(binary);
  } catch (e) {
    console.debug('EXIF injection fallback:', e);
    return jpegDataUrl;
  }
}

/**
 * Automatically compress an image file for mobile and PMC portal upload
 * 
 * @param {File|Blob} file - The uploaded image file
 * @param {Object} options - Compression options
 * @param {number} options.maxDimension - Max width or height in px (default 1920)
 * @param {number} options.quality - JPEG output quality 0.1-1.0 (default 0.82)
 * @param {number} options.maxSizeMB - Target maximum size in MB (default 2.5)
 * @returns {Promise<{dataUrl: string, file: Blob|File, wasCompressed: boolean, originalSize: number, compressedSize: number}>}
 */
export async function compressImage(file, options = {}) {
  const maxDimension = options.maxDimension || 1920;
  const quality = options.quality || 0.82;
  const maxSizeMB = options.maxSizeMB || 2.5;
  const maxSizeBytes = maxSizeMB * 1024 * 1024;

  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Provided file is not a valid image.');
  }

  // Read array buffer first to preserve camera EXIF GPS tags
  let exifBlock = null;
  try {
    const arrayBuffer = await file.arrayBuffer();
    exifBlock = extractExifBlock(arrayBuffer);
  } catch (err) {
    console.debug('Could not read file arrayBuffer for EXIF:', err);
  }

  return new Promise((resolve) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const originalWidth = img.naturalWidth || img.width;
      const originalHeight = img.naturalHeight || img.height;

      // If image is already smaller than threshold and dimensions fit, return as-is
      if (file.size <= 1024 * 1024 && originalWidth <= maxDimension && originalHeight <= maxDimension) {
        const reader = new FileReader();
        reader.onloadend = () => {
          resolve({
            dataUrl: reader.result,
            file: file,
            wasCompressed: false,
            originalSize: file.size,
            compressedSize: file.size,
            reductionPercent: '0%',
            width: originalWidth,
            height: originalHeight
          });
        };
        reader.readAsDataURL(file);
        return;
      }

      // Calculate scaled dimensions maintaining aspect ratio
      let targetWidth = originalWidth;
      let targetHeight = originalHeight;

      if (targetWidth > maxDimension || targetHeight > maxDimension) {
        if (targetWidth >= targetHeight) {
          targetHeight = Math.round((targetHeight * maxDimension) / targetWidth);
          targetWidth = maxDimension;
        } else {
          targetWidth = Math.round((targetWidth * maxDimension) / targetHeight);
          targetHeight = maxDimension;
        }
      }

      // Render to canvas
      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');

      // High-quality bicubic downsampling
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

      // Convert to JPEG dataURL
      let compressedDataUrl = canvas.toDataURL('image/jpeg', quality);

      // If EXIF was present in the original file, inject it back
      if (exifBlock) {
        compressedDataUrl = injectExifBlock(compressedDataUrl, exifBlock);
      }

      // Calculate compressed byte size from base64
      let base64Str = compressedDataUrl.split(',')[1] || '';
      let compressedBytes = Math.round((base64Str.length * 3) / 4);

      // Additional compression pass if output still exceeds maxSizeMB
      if (compressedBytes > maxSizeBytes && quality > 0.5) {
        compressedDataUrl = canvas.toDataURL('image/jpeg', 0.65);
        if (exifBlock) {
          compressedDataUrl = injectExifBlock(compressedDataUrl, exifBlock);
        }
        base64Str = compressedDataUrl.split(',')[1] || '';
        compressedBytes = Math.round((base64Str.length * 3) / 4);
      }

      const savedPercent = Math.max(0, Math.round(((file.size - compressedBytes) / file.size) * 100));

      resolve({
        dataUrl: compressedDataUrl,
        file: file,
        wasCompressed: true,
        originalSize: file.size,
        compressedSize: compressedBytes,
        reductionPercent: `${savedPercent}%`,
        width: targetWidth,
        height: targetHeight
      });
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      // Fallback: read directly
      const reader = new FileReader();
      reader.onloadend = () => {
        resolve({
          dataUrl: reader.result,
          file: file,
          wasCompressed: false,
          originalSize: file.size,
          compressedSize: file.size,
          reductionPercent: '0%',
          width: 0,
          height: 0
        });
      };
      reader.readAsDataURL(file);
    };

    img.src = objectUrl;
  });
}

export async function compressImageWithFallback(file, options = { maxDimension: 1920, quality: 0.82 }) {
  try {
    const res = await compressImage(file, options);
    return res.dataUrl;
  } catch {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.readAsDataURL(file);
    });
  }
}
