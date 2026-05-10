import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Attempts to probe a media file's duration using a virtual HTML5 Video element.
 * @param sourceUrl The URL or file path (if protocol allowed) of the media
 * @returns duration in milliseconds, or 0 if failed
 */
export async function probeMediaDuration(sourceUrl: string): Promise<number> {
  if (!sourceUrl) return 0;
  
  if (sourceUrl.startsWith('file://')) {
    console.warn(`[DEBUG] Browser security blocks local file probe: ${sourceUrl}. Fallback: OBS must have the source active or 'Close file when inactive' disabled.`);
  }

  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    
    // Some basic protection against bad inputs
    if (!sourceUrl.startsWith('http') && !sourceUrl.startsWith('/') && !sourceUrl.startsWith('file')) {
      // It might be a raw Windows path, we could try to prepend file:// but browser security usually blocks it anyway
      // However, if the user has a setup that supports it, we try.
    }
    
    const timeout = setTimeout(() => {
      video.src = '';
      video.remove();
      resolve(0);
    }, 3000); // 3 second timeout for probe

    video.src = sourceUrl;

    video.onloadedmetadata = () => {
      clearTimeout(timeout);
      const durationMs = (video.duration || 0) * 1000;
      video.src = '';
      video.remove();
      resolve(durationMs);
    };

    video.onerror = () => {
      clearTimeout(timeout);
      video.src = '';
      video.remove();
      resolve(0);
    };
  });
}

export function formatTime(ms: number) {
  const seconds = Math.floor((ms / 1000) % 60);
  const minutes = Math.floor((ms / (1000 * 60)) % 60);
  const hours = Math.floor(ms / (1000 * 60 * 60));

  const h = hours > 0 ? `${hours}:` : '';
  const m = minutes.toString().padStart(hours > 0 ? 2 : 1, '0');
  const s = seconds.toString().padStart(2, '0');

  return `${h}${m}:${s}`;
}

export function formatAbsoluteTime(date: Date) {
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}
