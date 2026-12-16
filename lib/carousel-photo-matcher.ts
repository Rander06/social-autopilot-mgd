const PT_STOPWORDS = new Set([
  "de",
  "da",
  "do",
  "dos",
  "das",
  "para",
  "com",
  "sem",
  "por",
  "que",
  "seu",
  "sua",
  "seus",
  "suas",
  "nosso",
  "nossa",
  "nossos",
  "nossas",
  "uma",
  "uns",
  "umas",
  "mais",
  "muito",
  "muita",
  "aqui",
  "agora",
  "tudo",
  "cada",
  "sobre",
  "voce",
  "voces",
  "este",
  "esta",
  "esse",
  "essa",
  "isso",
  "isto",
  "como",
  "onde",
  "quando",
  "pelo",
  "pela",
  "pelos",
  "pelas",
  "entre",
  "ate",
  "apos",
  "nao",
  "sim",
  "tem",
  "sao",
  "ser",
  "ter",
]);

function normalizeText(text?: string | null): string {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeSearchTokens(text?: string | null): string[] {
  const clean = normalizeText(text);
  if (!clean) return [];
  const unique = new Set<string>();
  for (const part of clean.split(" ")) {
    if (part.length >= 3 && !PT_STOPWORDS.has(part)) {
      unique.add(part);
    }
  }
  return Array.from(unique);
}

function getRoleTokens(role?: string | null): string[] {
  switch (role) {
    case "PRODUCT":
      return ["produto", "item", "modelo", "detalhe"];
    case "BACKGROUND":
      return ["cenario", "ambiente", "espaco", "fundo", "local"];
    case "MODEL":
      return ["pessoa", "cliente", "equipe", "atendimento"];
    default:
      return [];
  }
}

export function scorePhotoForSlide(
  slideText: string,
  photoLabel?: string | null,
  photoRole?: string | null
): number {
  const slideTokens = normalizeSearchTokens(slideText);
  if (slideTokens.length === 0) return 0;

  const labelTokens = normalizeSearchTokens(photoLabel);
  const roleTokens = getRoleTokens(photoRole);
  if (labelTokens.length === 0 && roleTokens.length === 0) return 0;

  let score = 0;
  for (const lt of labelTokens) {
    let matched = false;
    for (const st of slideTokens) {
      if (st === lt) {
        score += 3;
        matched = true;
        break;
      }
      if (
        st.length >= 4 &&
        lt.length >= 4 &&
        (st.startsWith(lt) || lt.startsWith(st))
      ) {
        score += 1.5;
        matched = true;
        break;
      }
    }
    if (!matched && lt.length >= 5) {
      for (const st of slideTokens) {
        if (st.length >= 5 && (st.includes(lt) || lt.includes(st))) {
          score += 1;
          break;
        }
      }
    }
  }

  for (const rt of roleTokens) {
    if (slideTokens.includes(rt)) {
      score += 0.5;
    }
  }

  return score;
}

export interface MatchableSlideInput {
  badge?: string;
  title: string;
  body: string;
  highlight?: string;
}

export interface MatchablePhotoInput {
  id: string;
  original_url: string;
  enhanced_url?: string | null;
  label?: string | null;
  role?: string | null;
  times_used?: number;
}

/**
 * Seleciona fotos exclusivas por página de carrossel/arte combinando o texto de cada
 * página com a etiqueta visual da foto e garantindo zero repetição enquanto houver fotos.
 */
export function assignUniquePhotosToSlides<T extends MatchablePhotoInput>(params: {
  slides: MatchableSlideInput[];
  photos: T[];
  photosPerSlide: 1 | 2;
}): T[][] {
  const { slides, photos, photosPerSlide } = params;
  if (slides.length === 0) return [];

  const uniquePhotos: T[] = [];
  const seenIds = new Set<string>();
  const seenUrls = new Set<string>();
  for (const p of photos) {
    const resolvedUrl = (p.enhanced_url || p.original_url || "").trim();
    if (!resolvedUrl || seenIds.has(p.id) || seenUrls.has(resolvedUrl)) {
      continue;
    }
    seenIds.add(p.id);
    seenUrls.add(resolvedUrl);
    uniquePhotos.push(p);
  }

  if (uniquePhotos.length === 0) {
    return slides.map(() => []);
  }

  const orderedPhotos = [...uniquePhotos].sort(
    (a, b) => (a.times_used ?? 0) - (b.times_used ?? 0)
  );
  const rankMap = new Map<string, number>();
  orderedPhotos.forEach((p, idx) => rankMap.set(p.id, idx));

  const slideTexts = slides.map((s) =>
    [s.badge, s.title, s.body, s.highlight].filter(Boolean).join(" ")
  );

  const candidates: Array<{
    slideIndex: number;
    photo: T;
    score: number;
    timesUsed: number;
    rank: number;
  }> = [];

  for (let sIdx = 0; sIdx < slides.length; sIdx++) {
    for (const p of orderedPhotos) {
      const score = scorePhotoForSlide(slideTexts[sIdx], p.label, p.role);
      if (score > 0) {
        candidates.push({
          slideIndex: sIdx,
          photo: p,
          score,
          timesUsed: p.times_used ?? 0,
          rank: rankMap.get(p.id) ?? 0,
        });
      }
    }
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.timesUsed !== b.timesUsed) return a.timesUsed - b.timesUsed;
    return a.rank - b.rank;
  });

  const assigned: T[][] = slides.map(() => []);
  const usedGlobally = new Set<string>();
  const assignCount = new Map<string, number>();

  const markAssigned = (slideIndex: number, photo: T) => {
    assigned[slideIndex].push(photo);
    usedGlobally.add(photo.id);
    assignCount.set(photo.id, (assignCount.get(photo.id) ?? 0) + 1);
  };

  // Passo 1: atribui melhores correspondências semânticas sem repetir foto alguma
  for (const cand of candidates) {
    if (usedGlobally.has(cand.photo.id)) continue;
    if (assigned[cand.slideIndex].length >= photosPerSlide) continue;
    markAssigned(cand.slideIndex, cand.photo);
  }

  // Passo 2: garante primeiro 1 foto única por slide, depois a 2ª foto por slide usando fotos ainda não usadas
  for (let slot = 0; slot < photosPerSlide; slot++) {
    for (let sIdx = 0; sIdx < slides.length; sIdx++) {
      if (assigned[sIdx].length > slot) continue;
      const unused = orderedPhotos.find((p) => !usedGlobally.has(p.id));
      if (!unused) break;
      markAssigned(sIdx, unused);
    }
  }

  // Passo 3: se houver menos fotos no assunto que total de espaços, completa evitando repetir na mesma página ou na página anterior
  for (let slot = 0; slot < photosPerSlide; slot++) {
    for (let sIdx = 0; sIdx < slides.length; sIdx++) {
      if (assigned[sIdx].length > slot) continue;
      const currentIds = new Set(assigned[sIdx].map((p) => p.id));
      if (uniquePhotos.length <= currentIds.size) {
        // Nunca duplica a mesma foto na mesma página
        continue;
      }
      const prevIds =
        sIdx > 0 ? new Set(assigned[sIdx - 1].map((p) => p.id)) : new Set<string>();

      const pool = orderedPhotos.filter((p) => !currentIds.has(p.id));
      if (pool.length === 0) continue;

      const nonConsecutivePool = pool.filter((p) => !prevIds.has(p.id));
      const candidatePool =
        nonConsecutivePool.length > 0 ? nonConsecutivePool : pool;

      candidatePool.sort((a, b) => {
        const countDiff =
          (assignCount.get(a.id) ?? 0) - (assignCount.get(b.id) ?? 0);
        if (countDiff !== 0) return countDiff;
        const scoreDiff =
          scorePhotoForSlide(slideTexts[sIdx], b.label, b.role) -
          scorePhotoForSlide(slideTexts[sIdx], a.label, a.role);
        if (scoreDiff !== 0) return scoreDiff;
        return (rankMap.get(a.id) ?? 0) - (rankMap.get(b.id) ?? 0);
      });

      markAssigned(sIdx, candidatePool[0]);
    }
  }

  return assigned;
}
