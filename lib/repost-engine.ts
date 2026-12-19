import type {
  PostFormat,
  PostHistoryItem,
  TopicRepostMode,
} from "./types";

export interface RepostCandidateSelection {
  action: "CREATE_NEW" | "REPOST" | "SKIP_EMPTY_POOL";
  candidate?: PostHistoryItem;
  aliveVideoUrl?: string | null;
  alivePoolCount: number;
  usedCooldownFallback?: boolean;
  createNewReason?: "MODE_OFF" | "BELOW_TARGET_POOL" | "INTERLEAVE_NEW_TURN";
  cycleStatusText?: string;
}

export async function checkR2MediaUrlAlive(
  url: string,
  timeoutMs = 6000
): Promise<boolean> {
  const clean = (url || "").trim();
  if (!clean.startsWith("https://")) return false;
  try {
    const headRes = await fetch(clean, {
      method: "HEAD",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (headRes.ok || headRes.status === 206) return true;
    if (headRes.status === 405 || headRes.status === 501) {
      const getRes = await fetch(clean, {
        method: "GET",
        headers: { Range: "bytes=0-0" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      return getRes.ok || getRes.status === 206;
    }
    return false;
  } catch {
    return false;
  }
}

interface MediaGroup {
  key: string;
  sourcePost: PostHistoryItem;
  videoUrl: string | null;
  latestUsedAtMs: number;
  excluded: boolean;
}

interface AliveMediaGroup extends MediaGroup {
  aliveVideoUrl: string | null;
}

function clampInt(val: number, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function getCanonicalMediaKey(imageUrls?: string[] | null): string {
  if (!Array.isArray(imageUrls)) return "";
  return imageUrls
    .map((u) => (typeof u === "string" ? u.trim() : ""))
    .filter(Boolean)
    .join("|");
}

export async function selectNextRepostCandidate(params: {
  posts: PostHistoryItem[];
  topicId: string;
  format: PostFormat;
  needsReels: boolean;
  repostOnlyTargetIsReels: boolean;
  mode: TopicRepostMode;
  targetPoolSize: number;
  minAgeDays: number;
  cycleRepostCount?: number;
  cycleNewCount?: number;
  nowMs?: number;
  checkUrlAlive?: (url: string) => Promise<boolean>;
}): Promise<RepostCandidateSelection> {
  const targetPoolSize = clampInt(params.targetPoolSize, 1, 200, 15);
  const minAgeDays = clampInt(params.minAgeDays, 1, 365, 15);
  const cycleRepostCount = clampInt(params.cycleRepostCount ?? 3, 1, 200, 3);
  const cycleNewCount = clampInt(params.cycleNewCount ?? 0, 0, 50, 0);
  const nowMs = params.nowMs ?? Date.now();
  const checkAlive = params.checkUrlAlive ?? checkR2MediaUrlAlive;
  const aliveCache = new Map<string, boolean>();

  const isUrlAliveCached = async (url: string): Promise<boolean> => {
    const clean = url.trim();
    if (!clean) return false;
    const cached = aliveCache.get(clean);
    if (cached !== undefined) return cached;
    const ok = await checkAlive(clean);
    aliveCache.set(clean, ok);
    return ok;
  };

  const groupsByKey = new Map<string, MediaGroup>();

  for (const p of params.posts) {
    if (p.status !== "PUBLISHED") continue;
    if (p.topic_id !== params.topicId) continue;
    const urls = Array.isArray(p.image_urls_json)
      ? p.image_urls_json
          .map((u) => (typeof u === "string" ? u.trim() : ""))
          .filter(Boolean)
      : [];
    if (urls.length === 0) continue;

    if (params.format === "CAROUSEL" && urls.length <= 1) continue;
    if (params.format === "SINGLE" && urls.length !== 1) continue;

    const key = urls.join("|");
    const ts = new Date(p.created_at).getTime();
    const usedAtMs = Number.isFinite(ts) ? ts : 0;
    const videoUrl =
      typeof p.content_json?.video_url === "string" &&
      p.content_json.video_url.trim()
        ? p.content_json.video_url.trim()
        : null;
    const isExcluded = Boolean(p.content_json?.exclude_from_repost);
    const isRepost = Boolean(p.content_json?.is_repost);

    const existing = groupsByKey.get(key);
    if (!existing) {
      groupsByKey.set(key, {
        key,
        sourcePost: { ...p, image_urls_json: urls },
        videoUrl,
        latestUsedAtMs: usedAtMs,
        excluded: isExcluded,
      });
    } else {
      if (usedAtMs > existing.latestUsedAtMs) {
        existing.latestUsedAtMs = usedAtMs;
      }
      if (isExcluded) {
        existing.excluded = true;
      }
      if (!existing.videoUrl && videoUrl) {
        existing.videoUrl = videoUrl;
      }
      const existingIsRepost = Boolean(existing.sourcePost.content_json?.is_repost);
      const existingTs = new Date(existing.sourcePost.created_at).getTime() || 0;
      if (
        (existingIsRepost && !isRepost) ||
        (existingIsRepost === isRepost && usedAtMs < existingTs)
      ) {
        existing.sourcePost = { ...p, image_urls_json: urls };
      }
    }
  }

  const orderedGroups = Array.from(groupsByKey.values())
    .filter((g) => !g.excluded)
    .sort((a, b) => a.latestUsedAtMs - b.latestUsedAtMs);

  const aliveGroups: AliveMediaGroup[] = [];
  for (const group of orderedGroups) {
    let allImagesAlive = true;
    for (const imgUrl of group.sourcePost.image_urls_json) {
      const ok = await isUrlAliveCached(imgUrl);
      if (!ok) {
        allImagesAlive = false;
        break;
      }
    }
    if (!allImagesAlive) continue;

    let aliveVideoUrl: string | null = null;
    if (params.needsReels && group.videoUrl) {
      const videoOk = await isUrlAliveCached(group.videoUrl);
      if (videoOk) {
        aliveVideoUrl = group.videoUrl;
      }
    }

    if (params.repostOnlyTargetIsReels && !aliveVideoUrl) {
      continue;
    }

    aliveGroups.push({
      ...group,
      aliveVideoUrl,
    });
  }

  if (params.mode === "OFF") {
    return {
      action: "CREATE_NEW",
      alivePoolCount: aliveGroups.length,
      createNewReason: "MODE_OFF",
    };
  }

  if (params.mode === "AFTER_POOL" && aliveGroups.length < targetPoolSize) {
    return {
      action: "CREATE_NEW",
      alivePoolCount: aliveGroups.length,
      createNewReason: "BELOW_TARGET_POOL",
    };
  }

  if (params.mode === "AFTER_POOL" && cycleNewCount > 0) {
    const recentPosts = params.posts
      .map((p, idx) => ({
        p,
        idx,
        ts: Number.isFinite(new Date(p.created_at).getTime())
          ? new Date(p.created_at).getTime()
          : 0,
      }))
      .filter(({ p }) => {
        if (p.status !== "PUBLISHED" || p.topic_id !== params.topicId) {
          return false;
        }
        const urls = Array.isArray(p.image_urls_json)
          ? p.image_urls_json
              .map((u) => (typeof u === "string" ? u.trim() : ""))
              .filter(Boolean)
          : [];
        if (urls.length === 0) return false;
        if (params.format === "CAROUSEL" && urls.length <= 1) return false;
        if (params.format === "SINGLE" && urls.length !== 1) return false;
        return true;
      })
      .sort((a, b) => (b.ts !== a.ts ? b.ts - a.ts : a.idx - b.idx))
      .map(({ p }) => p);

    if (recentPosts.length > 0) {
      if (Boolean(recentPosts[0].content_json?.is_repost)) {
        let streakReposts = 0;
        while (
          streakReposts < recentPosts.length &&
          Boolean(recentPosts[streakReposts].content_json?.is_repost)
        ) {
          streakReposts += 1;
        }
        if (streakReposts >= cycleRepostCount) {
          return {
            action: "CREATE_NEW",
            alivePoolCount: aliveGroups.length,
            createNewReason: "INTERLEAVE_NEW_TURN",
            cycleStatusText: `Ciclo completou ${streakReposts}/${cycleRepostCount} repostagem(ns) — próxima rodada cria 1/${cycleNewCount} criativo(s) novo(s).`,
          };
        }
      } else {
        let streakNew = 0;
        while (
          streakNew < recentPosts.length &&
          !recentPosts[streakNew].content_json?.is_repost
        ) {
          streakNew += 1;
        }
        const hasPriorRepost =
          recentPosts.length > streakNew &&
          Boolean(recentPosts[streakNew]?.content_json?.is_repost);
        if (hasPriorRepost && streakNew < cycleNewCount) {
          return {
            action: "CREATE_NEW",
            alivePoolCount: aliveGroups.length,
            createNewReason: "INTERLEAVE_NEW_TURN",
            cycleStatusText: `Ciclo de renovação em andamento (${streakNew}/${cycleNewCount} novo(s) após os reposts) — próxima rodada cria o próximo novo.`,
          };
        }
      }
    }
  }

  if (aliveGroups.length === 0) {
    return {
      action: "SKIP_EMPTY_POOL",
      alivePoolCount: 0,
    };
  }

  const groupsWithVideo =
    params.needsReels && !params.repostOnlyTargetIsReels
      ? aliveGroups.filter((g) => Boolean(g.aliveVideoUrl))
      : [];
  const candidateList =
    groupsWithVideo.length > 0 ? groupsWithVideo : aliveGroups;

  const minAgeMs = minAgeDays * 86_400_000;
  const cooldownEligible = candidateList.filter(
    (g) => nowMs - g.latestUsedAtMs >= minAgeMs
  );
  const chosen = cooldownEligible[0] || candidateList[0];

  return {
    action: "REPOST",
    candidate: chosen.sourcePost,
    aliveVideoUrl: chosen.aliveVideoUrl,
    alivePoolCount: aliveGroups.length,
    usedCooldownFallback: cooldownEligible.length === 0,
  };
}
