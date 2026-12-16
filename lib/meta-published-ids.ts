import type { PostHistoryItem, PublishedMetaChannelIds } from "./types";

export interface NormalizedPublishedMetaChannelIds {
  ig_feed: string | null;
  ig_reels: string | null;
  ig_stories: string[];
  fb_feed: string | null;
  fb_reels: string | null;
  fb_stories: string[];
}

export function isRealExternalPostId(raw?: string | null): raw is string {
  const clean = raw?.trim();
  if (!clean || clean.toUpperCase() === "OK") return false;
  return !/^(?:MANUAL_|FAKE_|LOCAL_|MOCK_)/i.test(clean);
}

function appendUniqueId(list: string[], candidate?: string | null) {
  if (!isRealExternalPostId(candidate)) return;
  const clean = candidate.trim();
  if (!list.includes(clean)) list.push(clean);
}

/**
 * Extrai todos os IDs publicados por canal (Feed, Reels e Stories no Instagram e Facebook),
 * priorizando `content_json.published_meta_ids` e recuperando de `logs_json` em posts antigos.
 */
export function extractPublishedMetaChannelIds(
  post?: Pick<
    PostHistoryItem,
    "ig_post_id" | "fb_post_id" | "content_json" | "logs_json"
  > | null
): NormalizedPublishedMetaChannelIds {
  const out: NormalizedPublishedMetaChannelIds = {
    ig_feed: null,
    ig_reels: null,
    ig_stories: [],
    fb_feed: null,
    fb_reels: null,
    fb_stories: [],
  };
  if (!post) return out;

  const saved: PublishedMetaChannelIds | undefined =
    post.content_json?.published_meta_ids;
  if (saved) {
    if (isRealExternalPostId(saved.ig_feed)) out.ig_feed = saved.ig_feed.trim();
    if (isRealExternalPostId(saved.ig_reels)) out.ig_reels = saved.ig_reels.trim();
    for (const id of saved.ig_stories || []) appendUniqueId(out.ig_stories, id);
    if (isRealExternalPostId(saved.fb_feed)) out.fb_feed = saved.fb_feed.trim();
    if (isRealExternalPostId(saved.fb_reels)) out.fb_reels = saved.fb_reels.trim();
    for (const id of saved.fb_stories || []) appendUniqueId(out.fb_stories, id);
  }

  for (const rawLine of post.logs_json || []) {
    const line = String(rawLine || "");
    if (!line) continue;

    if (!out.ig_feed) {
      const m = line.match(
        /Meta IG(?: Carrossel)?:\s*Publicado com sucesso\s*\(ID\s+([^)]+)\)/i
      );
      if (m && isRealExternalPostId(m[1])) out.ig_feed = m[1].trim();
    }

    if (!out.ig_reels) {
      const m = line.match(
        /Meta IG Reels:\s*Publicado com sucesso\s*\(ID\s+([^)]+)\)/i
      );
      if (m && isRealExternalPostId(m[1])) out.ig_reels = m[1].trim();
    }

    const igStoryMatch = line.match(
      /Meta IG Stories:.*?\(ID\s+([^)]+)\)/i
    );
    if (igStoryMatch) {
      appendUniqueId(out.ig_stories, igStoryMatch[1]);
    }

    if (!out.fb_feed) {
      const m = line.match(
        /Meta FB(?: Multi-Fotos)?:\s*.*?\(ID\s+([^)]+)\)/i
      );
      if (m && isRealExternalPostId(m[1])) out.fb_feed = m[1].trim();
    }

    if (!out.fb_reels) {
      const m = line.match(
        /Meta FB Reels:\s*Publicado com sucesso\s*\(video_id\s+([^)]+)\)/i
      );
      if (m && isRealExternalPostId(m[1])) out.fb_reels = m[1].trim();
    }

    const fbStoryMatch = line.match(
      /Meta FB Stories:\s*(?:Slide \d+\/\d+ publicado|Publicado com sucesso)\s*\((?:ID\s+)?([^)]+)\)/i
    );
    if (fbStoryMatch) {
      appendUniqueId(out.fb_stories, fbStoryMatch[1]);
    }
  }

  if (
    !out.ig_feed &&
    isRealExternalPostId(post.ig_post_id) &&
    post.ig_post_id.trim() !== out.ig_reels
  ) {
    out.ig_feed = post.ig_post_id.trim();
  }

  if (
    !out.fb_feed &&
    isRealExternalPostId(post.fb_post_id) &&
    post.fb_post_id.trim() !== out.fb_reels
  ) {
    out.fb_feed = post.fb_post_id.trim();
  }

  return out;
}
