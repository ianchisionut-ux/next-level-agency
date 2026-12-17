// Publishing and analytics are versioned separately so a publisher update
// does not change the existing metrics endpoints.
const PUBLISH_BASE = "https://graph.facebook.com/v25.0";
const GRAPH_BASE = "https://graph.facebook.com/v25.0";
const PUBLISH_TIMEOUT_MS = 80_000;

export interface PublishResult {
  success: boolean;
  externalPostId?: string;
  error?: string;
  /** True only for transient failures before the final publication request. */
  retryable?: boolean;
}

interface PublishInput {
  accessToken: string;
  content: string;
  mediaUrls: string[];
  publishFormat?: "POST" | "STORY" | "REEL";
}

interface FacebookInput extends PublishInput {
  pageId: string;
  /** Unix time in seconds, for native Facebook scheduling only. */
  scheduledPublishTime?: number;
}

class MetaError extends Error {
  constructor(message: string, readonly retryable = false) {
    super(message);
  }
}

function failure(err: unknown): PublishResult {
  return {
    success: false,
    error: err instanceof MetaError ? err.message : "Eroare neașteptată la comunicarea cu Meta.",
    retryable: err instanceof MetaError && err.retryable,
  };
}

function checkMedia(platform: "FACEBOOK" | "INSTAGRAM", input: PublishInput) {
  const { mediaUrls, publishFormat = "POST" } = input;
  if (!["POST", "REEL", "STORY"].includes(publishFormat)) throw new MetaError("Format necunoscut.");
  if (publishFormat === "STORY" && mediaUrls.length !== 1) {
    throw new MetaError("Un Story necesită o singură imagine sau un singur video.");
  }
  if (platform === "INSTAGRAM" && mediaUrls.length === 0) {
    throw new MetaError("Adaugă o imagine sau un video pentru Instagram.");
  }
  const paths = mediaUrls.map(url => {
    const media = URL.parse(url);
    if (!media || media.protocol !== "https:" || media.username || media.password) {
      throw new MetaError("Folosește adrese HTTPS publice pentru fișiere.");
    }
    return media.pathname;
  });
  const image = platform === "FACEBOOK" ? /\.(jpe?g|png)$/i : /\.jpe?g$/i;
  const video = paths.length === 1 && /\.(mp4|mov)$/i.test(paths[0]);
  if (publishFormat === "REEL" && !video) throw new MetaError("Un Reel necesită un singur video MP4 sau MOV.");
  if (paths.length > 10 || (paths.length > 1 && !paths.every(path => image.test(path)))) {
    throw new MetaError("Pentru un carusel alege între 2 și 10 fotografii JPEG.");
  }
  if (publishFormat === "STORY" && !video && !image.test(paths[0])) {
    throw new MetaError("Fișierul pentru Story trebuie să fie o fotografie JPEG sau un video MP4 ori MOV.");
  }
  return video;
}

type MetaResponse = {
  id?: string;
  post_id?: string;
  video_id?: string;
  upload_url?: string;
  status_code?: string;
  success?: boolean;
  error?: { message?: string; is_transient?: boolean };
};

const UNCONFIRMED = "Meta nu a confirmat publicarea. Verifică postarea în rețeaua socială înainte de o nouă încercare.";

function requireId(value: unknown): string {
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  if (typeof value === "string" && /^[a-zA-Z0-9_-]+$/.test(value)) return value;
  throw new MetaError(UNCONFIRMED);
}

function published(id: unknown): PublishResult {
  return { success: true, externalPostId: requireId(id) };
}

function metaClient(token: string) {
  const deadline = Date.now() + PUBLISH_TIMEOUT_MS;
  const authorization = { Authorization: `Bearer ${token}` };
  async function request(url: string, init: RequestInit, isPublication: boolean): Promise<MetaResponse> {
    const remaining = deadline - Date.now();
    // Do not start a publish with too little time left to receive the receipt.
    if (remaining < (isPublication ? 5_000 : 100)) throw new MetaError("Pregătirea fișierelor a durat prea mult.", true);
    let response: Response;
    let data: MetaResponse;
    try {
      response = await fetch(url, {
        ...init, redirect: "error", cache: "no-store",
        signal: AbortSignal.timeout(Math.min(remaining, 30_000)),
      });
      data = await response.json();
    } catch {
      // A timeout after sending the final request could mean the post is already live.
      throw new MetaError(isPublication ? UNCONFIRMED : "Nu s-a putut contacta Meta pentru pregătirea postării.", !isPublication);
    }
    if (!response.ok || !data || data.error || data.success === false) {
      const temporary = response.status >= 500 || response.status === 429 || data?.error?.is_transient === true;
      if (temporary && isPublication) throw new MetaError(UNCONFIRMED);
      const message = data?.error?.message;
      throw new MetaError(
        typeof message === "string" && message.length
          ? message.replaceAll(token, "[redactat]").replace(/https?:\/\/\S+/gi, "[link]").slice(0, 360)
          : "Meta a respins cererea.",
        temporary && !isPublication
      );
    }
    return data;
  }

  return {
    post(path: string, body: Record<string, unknown>, stage: "prepare" | "publish") {
      return request(`${PUBLISH_BASE}/${path}`, {
        method: "POST",
        headers: { ...authorization, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }, stage === "publish");
    },
    upload(uploadUrl: string | undefined, videoUrl: string) {
      const url = uploadUrl && URL.parse(uploadUrl);
      if (!url || url.origin !== "https://rupload.facebook.com" || url.username || url.password) {
        throw new MetaError("Adresa de încărcare video primită de la Meta este nevalidă.");
      }
      return request(url.href, {
        method: "POST", headers: { Authorization: `OAuth ${token}`, file_url: videoUrl },
      }, false);
    },
    async waitForInstagram(ids: string[]) {
      // Check all containers together. A slow child must never be silently omitted.
      let pending = ids;
      for (const delay of [1_500, 60_000]) {
        if (deadline - Date.now() < delay + 5_000) break;
        await new Promise(resolve => setTimeout(resolve, delay));
        const statuses = await Promise.all(pending.map(id =>
          request(`${PUBLISH_BASE}/${id}?fields=status_code`, { headers: authorization }, false)
        ));
        pending = pending.filter((_, index) => {
          switch (statuses[index].status_code) {
            case "FINISHED": return false;
            case "IN_PROGRESS": return true;
            case "PUBLISHED": throw new MetaError("Instagram a publicat deja materialul.");
            case "EXPIRED": throw new MetaError("Containerul Instagram a expirat.");
            case "ERROR": throw new MetaError("Instagram nu a putut procesa fișierul. Verifică formatul și dimensiunea.");
            default: throw new MetaError("Instagram nu a confirmat starea fișierului.");
          }
        });
        if (!pending.length) return;
      }
      throw new MetaError("Instagram încă procesează materialul.", true);
    },
  };
}

type MetaClient = ReturnType<typeof metaClient>;

// https://developers.facebook.com/docs/page-stories-api/
// https://developers.facebook.com/docs/video-api/guides/reels-publishing
async function publishFacebookVideo(client: MetaClient, input: FacebookInput) {
  const { pageId, mediaUrls, content, scheduledPublishTime } = input;
  const story = input.publishFormat === "STORY";
  const path = `${pageId}/${story ? "video_stories" : "video_reels"}`;
  const session = await client.post(path, { upload_phase: "start" }, "prepare");
  const video_id = requireId(session.video_id);
  const uploaded = await client.upload(session.upload_url, mediaUrls[0]);
  if (uploaded.success !== true) throw new MetaError("Facebook nu a confirmat încărcarea clipului.");
  const finish = await client.post(path, {
    upload_phase: "finish", video_id,
    ...(!story && {
      description: content,
      video_state: scheduledPublishTime ? "SCHEDULED" : "PUBLISHED",
      ...(scheduledPublishTime && { scheduled_publish_time: scheduledPublishTime }),
    }),
  }, "publish");
  if (finish.success !== true) throw new MetaError(UNCONFIRMED);
  return published(story ? finish.post_id : video_id);
}

// https://developers.facebook.com/docs/graph-api/reference/page/photos/
export async function publishToFacebook(input: FacebookInput): Promise<PublishResult> {
  const { pageId, accessToken, content, mediaUrls, scheduledPublishTime, publishFormat = "POST" } = input;
  try {
    const video = checkMedia("FACEBOOK", input);
    const client = metaClient(accessToken);
    const uploadPhoto = async (url: string) => {
      const photo = await client.post(`${pageId}/photos`, { url, published: false }, "prepare");
      return requireId(photo.id);
    };

    if (publishFormat === "STORY" && scheduledPublishTime) {
      throw new MetaError("Story-urile se trimit la ora programată în NextLevel.");
    }
    if (video && publishFormat !== "POST") return await publishFacebookVideo(client, input);
    if (publishFormat === "STORY") {
      const photo_id = await uploadPhoto(mediaUrls[0]);
      const story = await client.post(`${pageId}/photo_stories`, { photo_id }, "publish");
      if (story.success !== true) throw new MetaError(UNCONFIRMED);
      return published(story.post_id);
    }

    const schedule = scheduledPublishTime ? { published: false, scheduled_publish_time: scheduledPublishTime } : {};
    if (video) {
      const post = await client.post(`${pageId}/videos`, { file_url: mediaUrls[0], description: content, ...schedule }, "publish");
      return published(post.id);
    }
    if (mediaUrls.length === 1 && !scheduledPublishTime) {
      const photo = await client.post(`${pageId}/photos`, { url: mediaUrls[0], caption: content }, "publish");
      return published(photo.post_id ?? photo.id);
    }

    const attached_media = [];
    for (const url of mediaUrls) attached_media.push({ media_fbid: await uploadPhoto(url) });
    const post = await client.post(`${pageId}/feed`, {
      message: content,
      ...(attached_media.length > 0 && { attached_media }),
      ...schedule,
      ...(scheduledPublishTime && attached_media.length > 0 && { unpublished_content_type: "SCHEDULED" }),
    }, "publish");
    return published(post.id);
  } catch (error) {
    return failure(error);
  }
}

// https://developers.facebook.com/documentation/instagram-platform/content-publishing
export async function publishToInstagram(input: PublishInput & { igUserId: string }): Promise<PublishResult> {
  const { igUserId, accessToken, content, mediaUrls, publishFormat = "POST" } = input;
  try {
    const video = checkMedia("INSTAGRAM", input);
    const client = metaClient(accessToken);
    const container = async (body: Record<string, unknown>) => {
      const data = await client.post(`${igUserId}/media`, body, "prepare");
      return requireId(data.id);
    };
    let creation_id: string;
    if (mediaUrls.length > 1) {
      const children = [];
      for (const image_url of mediaUrls) children.push(await container({ image_url, is_carousel_item: true }));
      await client.waitForInstagram(children);
      creation_id = await container({ media_type: "CAROUSEL", children: children.join(","), caption: content });
    } else {
      const media = video ? { video_url: mediaUrls[0] } : { image_url: mediaUrls[0] };
      // Meta accepts only the media for Stories. Editorial notes stay in NextLevel.
      creation_id = await container(publishFormat === "STORY"
        ? { ...media, media_type: "STORIES" }
        : { ...media, caption: content, ...(video && { media_type: "REELS", share_to_feed: true }) });
    }
    await client.waitForInstagram([creation_id]);
    const post = await client.post(`${igUserId}/media_publish`, { creation_id }, "publish");
    return published(post.id);
  } catch (error) {
    return failure(error);
  }
}

/**
 * Cere o singura metrica de insights pentru o postare/media, izolat. Meta
 * respinge intreg request-ul daca oricare metrica dintr-o lista batch e
 * invalida (eroare #100) - iar metricile astea se schimba des. Returneaza
 * eroarea exacta de la Meta per metrica (nu doar null) - esential pentru
 * diagnostic cand TOATE metricile pica deodata, caz in care "nu stim de ce"
 * nu ne ajuta cu nimic.
 */
async function fetchSinglePostMetric(
  objectId: string,
  metric: string,
  accessToken: string
): Promise<{ value: number } | { error: string }> {
  try {
    // "period=lifetime" e obligatoriu pentru metricile de tip post/media -
    // fara el, Meta raspunde 200 OK dar cu values gol (nu eroare!), motiv
    // pentru care lipsa asta a fost multa vreme invizibila in diagnostic.
    const res = await fetch(
      `${GRAPH_BASE}/${objectId}/insights?metric=${metric}&period=lifetime&access_token=${accessToken}`
    );
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      return { error: data?.error?.message || `HTTP ${res.status}` };
    }
    const value = data?.data?.[0]?.values?.[0]?.value;
    // Raspuns 200 OK dar fara nicio valoare = cel mai probabil metrica e
    // legitim zero (ex: 0 click-uri pe o postare noua/mica) - Meta omite
    // punctul de date in loc sa intoarca value:0. Tratam ca 0, nu ca eroare.
    if (typeof value !== "number") return { value: 0 };
    return { value };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "eroare de rețea" };
  }
}

export interface PostInsightsResult {
  data: { name: string; values: { value: number }[] }[];
  failedMetrics: string[];
}

export async function getFacebookInsights(params: {
  postId: string;
  accessToken: string;
}): Promise<PostInsightsResult> {
  const { postId, accessToken } = params;
  // post_impressions a fost dezactivat de Meta (15 noiembrie 2025) - inlocuit
  // cu post_media_view. post_engaged_users e de asemenea dezactivat (eroare
  // #100 confirmata) - inlocuit cu post_reactions_like_total, metrica
  // confirmata valida in documentatia oficiala Meta. Fiecare metrica se cere
  // separat, ca o eventuala metrica invalida sa nu strice tot raspunsul.
  const metricNames = ["post_media_view", "post_reactions_like_total", "post_clicks"];
  const results = await Promise.all(metricNames.map((m) => fetchSinglePostMetric(postId, m, accessToken)));

  const data: PostInsightsResult["data"] = [];
  const failedMetrics: string[] = [];
  results.forEach((r, i) => {
    if ("value" in r) data.push({ name: metricNames[i], values: [{ value: r.value }] });
    else failedMetrics.push(`${metricNames[i]}: ${r.error}`);
  });

  if (data.length === 0) {
    throw new Error(failedMetrics.join(" | "));
  }

  return { data, failedMetrics };
}

export async function getInstagramInsights(params: {
  mediaId: string;
  accessToken: string;
}): Promise<PostInsightsResult> {
  const { mediaId, accessToken } = params;
  // "impressions" a fost dezactivata de Meta (21 aprilie 2025) - inlocuita cu
  // "views". Fiecare metrica separat, din acelasi motiv ca la Facebook.
  const metricNames = ["views", "reach", "likes", "comments", "saved", "shares"];
  const results = await Promise.all(metricNames.map((m) => fetchSinglePostMetric(mediaId, m, accessToken)));

  const data: PostInsightsResult["data"] = [];
  const failedMetrics: string[] = [];
  results.forEach((r, i) => {
    if ("value" in r) data.push({ name: metricNames[i], values: [{ value: r.value }] });
    else failedMetrics.push(`${metricNames[i]}: ${r.error}`);
  });

  if (data.length === 0) {
    throw new Error(failedMetrics.join(" | "));
  }

  return { data, failedMetrics };
}

/**
 * Preia textul comentariilor de la o postare de Facebook sau media de
 * Instagram (max 100 cele mai recente), folosite ulterior pentru clasificarea
 * de sentiment. Returneaza doar array de string-uri (textul), fara alte
 * date personale ale comentatorilor (nume, poza etc.) - pastram doar minimul
 * necesar pentru scorul agregat.
 */
export async function getPostComments(params: {
  postId: string;
  accessToken: string;
}): Promise<string[]> {
  const { postId, accessToken } = params;
  const res = await fetch(
    `${GRAPH_BASE}/${postId}/comments?fields=message&limit=100&access_token=${accessToken}`
  );
  if (!res.ok) return []; // permisiune lipsa sau postare fara comentarii - nu blocam colectarea
  const data = await res.json();
  return (data.data ?? [])
    .map((c: { message?: string }) => c.message)
    .filter((m: string | undefined): m is string => Boolean(m && m.trim()));
}

export interface DemographicBreakdown {
  dimension: "age" | "gender" | "country" | "city";
  label: string;
  percentage: number;
}

/**
 * Demografia audienței pentru un cont Instagram Business, via metrica
 * follower_demographics (Meta Graph API). Necesita minim ~100 urmaritori,
 * altfel Meta nu returneaza date (limitare de confidentialitate impusa de ei,
 * nu de noi) - functia intoarce un array gol in acest caz, nu o eroare.
 * Docs: https://developers.facebook.com/docs/instagram-api/guides/insights
 */
export async function getInstagramAudienceDemographics(params: {
  igUserId: string;
  accessToken: string;
}): Promise<DemographicBreakdown[]> {
  const { igUserId, accessToken } = params;

  const res = await fetch(
    `${GRAPH_BASE}/${igUserId}/insights` +
      `?metric=follower_demographics` +
      `&period=lifetime` +
      `&metric_type=total_value` +
      `&breakdown=age,city,country,gender` +
      `&access_token=${accessToken}`
  );

  if (!res.ok) {
    // Cel mai frecvent motiv: cont sub pragul minim de urmăritori pentru
    // date demografice, sau permisiune lipsă - nu tratăm ca eroare fatală.
    return [];
  }

  const data = await res.json();
  const results: DemographicBreakdown[] = [];

  for (const metric of data.data ?? []) {
    for (const totalValue of metric.total_value?.breakdowns ?? []) {
      const dimensionKeys: string[] = totalValue.dimension_keys ?? [];
      const dimension = dimensionKeys[0] as DemographicBreakdown["dimension"] | undefined;
      if (!dimension) continue;

      const results_raw = totalValue.results ?? [];
      const total = results_raw.reduce((sum: number, r: any) => sum + (r.value ?? 0), 0);
      if (total === 0) continue;

      for (const r of results_raw) {
        const label = Array.isArray(r.dimension_values) ? r.dimension_values[0] : String(r.dimension_values);
        results.push({
          dimension: dimension === "age" ? "age" : dimension === "gender" ? "gender" : dimension === "country" ? "country" : "city",
          label,
          percentage: Math.round((r.value / total) * 1000) / 10,
        });
      }
    }
  }

  return results;
}

export interface FacebookPageOverview {
  followersCount: number | null;
  fanCount: number | null;
  pictureUrl: string | null;
}

/**
 * Statistici generale (nume, poza, urmaritori) pentru o Pagina de Facebook,
 * cerute live din Graph API de fiecare data cand se afiseaza "Conturi conectate"
 * - nu se stocheaza in baza de date, deci sunt intotdeauna la zi.
 */
export async function getFacebookPageOverview(
  pageId: string,
  accessToken: string
): Promise<FacebookPageOverview | null> {
  const res = await fetch(
    `${GRAPH_BASE}/${pageId}?fields=followers_count,fan_count,picture{url}&access_token=${accessToken}`
  );
  if (!res.ok) return null;
  const data = await res.json();
  return {
    followersCount: data.followers_count ?? null,
    fanCount: data.fan_count ?? null,
    pictureUrl: data.picture?.data?.url ?? null,
  };
}

export interface InstagramAccountOverview {
  followersCount: number | null;
  mediaCount: number | null;
  pictureUrl: string | null;
}

/**
 * Statistici generale pentru un cont Instagram Business, la fel ca la
 * Facebook - live din Graph API, fara stocare locala.
 */
export async function getInstagramAccountOverview(
  igUserId: string,
  accessToken: string
): Promise<InstagramAccountOverview | null> {
  const res = await fetch(
    `${GRAPH_BASE}/${igUserId}?fields=followers_count,media_count,profile_picture_url&access_token=${accessToken}`
  );
  if (!res.ok) return null;
  const data = await res.json();
  return {
    followersCount: data.followers_count ?? null,
    mediaCount: data.media_count ?? null,
    pictureUrl: data.profile_picture_url ?? null,
  };
}

export interface PageStatsSnapshot {
  views: number | null;
  follows: number | null;
  visits: number | null;
  interactions: number | null;
  videoViews: number | null;
  unfollows: number | null;
  failedMetrics: string[];
}

/**
 * Cere o singura metrica Graph API, izolat. Meta respinge intreg request-ul
 * daca oricare metrica dintr-o lista batch e invalida (eroare #100) - iar
 * metricile de Page/Account Insights au fost schimbate de Meta de 3 ori in
 * ultimii 2 ani (nov 2023, apr 2025, nov 2025, iun 2026). Cerand fiecare
 * metrica separat, o eventuala metrica noua dezactivata NU mai strica
 * restul - doar acea valoare lipseste, restul tot se salveaza.
 */
async function fetchSingleMetric(
  objectId: string,
  metric: string,
  accessToken: string,
  period: "day" | "days_28" = "days_28",
  useTotalValue = false
): Promise<{ value: number } | { error: string }> {
  try {
    // Exclude the current incomplete UTC day; daily IG totals and Facebook's
    // final rolling days_28 point describe the same completed reporting window.
    const until = Math.floor(Date.now() / 86400000) * 86400;
    const range = `&since=${until - 28 * 86400}&until=${until}`;
    const url =
      `${GRAPH_BASE}/${objectId}/insights?metric=${metric}&period=${period}` +
      (useTotalValue ? `&metric_type=total_value` : "") +
      range;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` }, cache: "no-store", signal: AbortSignal.timeout(15000) });
    const data = await res.json().catch(() => null);
    if (!res.ok || data?.error) {
      return { error: data?.error?.message || `HTTP ${res.status}` };
    }
    // API-ul nou (folosit de Instagram pentru metricile de tip "views") intoarce
    // rezultatul in total_value.value, nu in values[] ca formatul clasic - incercam
    // ambele forme, ca sa functioneze indiferent de care varianta raspunde Meta.
    const totalValue = data?.data?.[0]?.total_value?.value;
    if (typeof totalValue === "number" && Number.isFinite(totalValue) && totalValue >= 0) return { value: totalValue };
    const values = data?.data?.[0]?.values;
    // Empty data is unavailable (permissions/privacy threshold/unsupported
    // metric), not a measurement of zero. Preserve explicit numeric zero.
    if (!Array.isArray(values) || !values.length || values.some((value: { value?: unknown }) => typeof value?.value !== "number" || !Number.isFinite(value.value) || value.value < 0)) {
      return { error: "Meta nu a furnizat o valoare pentru acest interval." };
    }
    return { value: period === "day"
      ? values.reduce((sum: number, point: { value: number }) => sum + point.value, 0)
      : values[values.length - 1].value };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "eroare de rețea" };
  }
}

/**
 * Statisticile de tip "Prezentare generala" din Meta Business Suite -
 * Vizualizari / Urmariri / Vizite / Interactiuni - pentru o Pagina de
 * Facebook, pe ultimele 28 de zile. Candidatii de metrici de mai jos sunt
 * cei mai probabil valizi la data scrierii codului (august 2026); daca Meta
 * mai schimba ceva, doar campul respectiv devine null, restul tot merge -
 * verifica failedMetrics ca sa vezi exact ce anume a picat.
 */
export async function getFacebookPageOverviewStats(
  pageId: string,
  accessToken: string
): Promise<PageStatsSnapshot> {
  const candidates: Partial<Record<keyof Omit<PageStatsSnapshot, "failedMetrics">, string>> = {
    views: "page_media_view",
    visits: "page_views_total",
    interactions: "page_post_engagements",
    videoViews: "page_video_views",
    // "unfollows" (page_fan_removes) a fost confirmata moarta la Meta (#100) -
    // nu exista inlocuitor documentat, si nu e un tile esential. Scoasa din
    // candidati in loc sa continue sa apara mereu ca eroare.
  };

  const entries = Object.entries(candidates) as [keyof Omit<PageStatsSnapshot, "failedMetrics">, string][];
  const results = await Promise.all(
    entries.map(async ([key, metric]) => [key, metric, await fetchSingleMetric(pageId, metric, accessToken)] as const)
  );

  const snapshot: PageStatsSnapshot = {
    views: null,
    follows: null,
    visits: null,
    interactions: null,
    videoViews: null,
    unfollows: null,
    failedMetrics: [],
  };
  for (const [key, metric, result] of results) {
    if ("value" in result) snapshot[key] = result.value;
    else snapshot.failedMetrics.push(`${metric}: ${result.error}`);
  }

  const overview = await getFacebookPageOverview(pageId, accessToken).catch(() => null);
  if (overview?.followersCount != null) snapshot.follows = overview.followersCount;
  else snapshot.failedMetrics.push("followers_count: Meta nu a furnizat numărul actual de urmăritori.");

  return snapshot;
}

/**
 * Echivalentul pentru Instagram Business - Views/Reach/Vizite profil/Conturi
 * pe ultimele 28 de zile încheiate. Un indicator neacceptat ori indisponibil
 * rămâne null; nu înlocuim vizitele profilului cu reach.
 */
export async function getInstagramAccountOverviewStats(
  igUserId: string,
  accessToken: string
): Promise<PageStatsSnapshot> {
  const candidates: Partial<
    Record<keyof Omit<PageStatsSnapshot, "failedMetrics">, { metric: string; useTotalValue: boolean }>
  > = {
    views: { metric: "views", useTotalValue: true },
    visits: { metric: "profile_views", useTotalValue: true },
    interactions: { metric: "total_interactions", useTotalValue: true },
  };

  const entries = Object.entries(candidates) as [
    keyof Omit<PageStatsSnapshot, "failedMetrics">,
    { metric: string; useTotalValue: boolean },
  ][];
  const results = await Promise.all(
    entries.map(
      async ([key, config]) =>
        [
          key,
          config.metric,
          await fetchSingleMetric(igUserId, config.metric, accessToken, "day", config.useTotalValue),
        ] as const
    )
  );

  const snapshot: PageStatsSnapshot = {
    views: null,
    follows: null,
    visits: null,
    interactions: null,
    videoViews: null,
    unfollows: null,
    failedMetrics: [],
  };
  for (const [key, metric, result] of results) {
    if ("value" in result) snapshot[key] = result.value;
    else snapshot.failedMetrics.push(`${metric}: ${result.error}`);
  }

  // The Insights follower_count metric is restricted on small accounts. The
  // direct followers_count node reports the current total, not a 28-day change.
  const overview = await getInstagramAccountOverview(igUserId, accessToken).catch(() => null);
  if (overview?.followersCount != null) snapshot.follows = overview.followersCount;
  else snapshot.failedMetrics.push("followers_count: Meta nu a furnizat numărul actual de urmăritori.");
  return snapshot;
}
