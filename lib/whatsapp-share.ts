export interface WhatsAppPostPayload {
  title?: string | null;
  caption?: string | null;
  hashtags?: string | null;
  imageUrl?: string | null;
  mediaUrls?: string[] | null;
  instagramUrl?: string | null;
  facebookUrl?: string | null;
  videoUrl?: string | null;
}

export function buildWhatsAppPostText(post: WhatsAppPostPayload): string {
  const parts: string[] = [];

  const cleanTitle = (post.title || '').trim();
  if (cleanTitle) {
    parts.push(`*${cleanTitle}*`);
  }

  const cleanCaption = (post.caption || '').trim();
  if (cleanCaption) {
    parts.push(cleanCaption);
  }

  const cleanHashtags = (post.hashtags || '').trim();
  if (cleanHashtags) {
    parts.push(cleanHashtags);
  }

  const links: string[] = [];
  if (post.instagramUrl) links.push(`• Instagram: ${post.instagramUrl}`);
  if (post.facebookUrl) links.push(`• Facebook: ${post.facebookUrl}`);

  if (links.length > 0) {
    parts.push(`🔗 Links da publicação:\n${links.join('\n')}`);
  }

  return parts.join('\n\n');
}

function getPrimaryMediaUrl(post: WhatsAppPostPayload): string | null {
  if (post.imageUrl) return post.imageUrl;
  if (post.mediaUrls && post.mediaUrls.length > 0) return post.mediaUrls[0];
  if (post.videoUrl) return post.videoUrl;
  return null;
}

async function fetchMediaBlob(url: string): Promise<Blob | null> {
  try {
    const targetUrl = url.startsWith('data:')
      ? url
      : `/api/media/proxy?url=${encodeURIComponent(url)}`;
    const res = await fetch(targetUrl);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

async function fetchMediaAsPngBlob(url: string): Promise<Blob | null> {
  try {
    const blob = await fetchMediaBlob(url);
    if (!blob) return null;
    if (blob.type === 'image/png') return blob;
    if (!blob.type.startsWith('image/')) return null;

    // Convert non-PNG images (JPEG/WebP) to PNG for ClipboardItem compatibility
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((pngBlob) => resolve(pngBlob), 'image/png')
    );
  } catch {
    return null;
  }
}

export async function sharePostToWhatsApp(post: WhatsAppPostPayload): Promise<{
  mode: 'native-share' | 'wa-web';
  imageCopied: boolean;
}> {
  const text = buildWhatsAppPostText(post);
  const mediaUrl = getPrimaryMediaUrl(post);
  const isMobile =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  // Mobile: try native Web Share API with image file + text
  if (isMobile && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const files: File[] = [];
      if (mediaUrl) {
        const blob = await fetchMediaBlob(mediaUrl);
        if (blob) {
          const ext = blob.type.includes('video')
            ? 'mp4'
            : blob.type.includes('png')
            ? 'png'
            : 'jpg';
          files.push(new File([blob], `post-pilotflow.${ext}`, { type: blob.type || 'image/jpeg' }));
        }
      }

      if (files.length > 0 && navigator.canShare?.({ files })) {
        await navigator.share({
          title: post.title || 'Post PilotFlow',
          text,
          files,
        });
        return { mode: 'native-share', imageCopied: false };
      }
    } catch (err) {
      // User cancelled native share or browser blocked; fall back to wa.me
      if (err instanceof Error && err.name === 'AbortError') {
        return { mode: 'native-share', imageCopied: false };
      }
    }
  }

  // Desktop (or mobile fallback): copy image to clipboard (PNG) + open wa.me with text
  let imageCopied = false;
  if (
    mediaUrl &&
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof ClipboardItem !== 'undefined'
  ) {
    const pngBlob = await fetchMediaAsPngBlob(mediaUrl);
    if (pngBlob) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
        imageCopied = true;
      } catch {
        imageCopied = false;
      }
    }
  }

  const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(waUrl, '_blank', 'noopener,noreferrer');

  return { mode: 'wa-web', imageCopied };
}

export async function downloadPostMedia(post: WhatsAppPostPayload): Promise<void> {
  const urls: string[] = [];
  if (post.mediaUrls && post.mediaUrls.length > 0) {
    urls.push(...post.mediaUrls);
  } else if (post.imageUrl) {
    urls.push(post.imageUrl);
  } else if (post.videoUrl) {
    urls.push(post.videoUrl);
  }

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    try {
      const res = await fetch(url, { mode: 'cors' });
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const ext = blob.type.includes('video')
        ? 'mp4'
        : blob.type.includes('png')
        ? 'png'
        : 'jpg';
      a.href = objectUrl;
      a.download = urls.length > 1 ? `post-pilotflow-${i + 1}.${ext}` : `post-pilotflow.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  }
}
