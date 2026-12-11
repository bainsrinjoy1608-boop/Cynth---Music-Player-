"use client";

import Image from "next/image";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

interface SyncedLyricLine {
  timeSec: number;
  text: string;
  words?: SyncedLyricWord[];
}

interface SyncedLyricWord {
  timeSec: number;
  text: string;
}

interface TrackItem {
  id: string;
  title: string;
  artist: string;
  album?: string;
  language?: string;
  artwork?: string;
  durationSec?: number;
  streamUrl?: string;
  songUrl?: string;
  isFullTrack?: boolean;
  source?: string;
  syncedLyrics?: SyncedLyricLine[];
  plainLyrics?: string;
  mood?: MoodOption;
}

interface LibraryPlaylist {
  id: string;
  name: string;
  subtitle: string;
  query: string;
  artwork: string;
  accent: string;
  tracks?: TrackItem[];
}

interface FollowedArtist {
  id: string;
  name: string;
  tag: string;
  query: string;
  artwork: string;
}

type LanguageFilter = "all" | "punjabi" | "hindi" | "english";
type MediaTab = "All" | "Music" | "Podcasts" | "Audiobooks";
type LibraryTab = "playlists" | "artists";
type MoodOption = "emotional" | "relax" | "sad" | "happy" | "chill";

const RECENTS_STORAGE_KEY = "cynth_recents_v1";
const SEARCH_HISTORY_KEY = "cynth_search_history_v1";
const LIBRARY_PLAYLISTS_KEY = "cynth_library_playlists_v1";
const LIBRARY_ARTISTS_KEY = "cynth_library_artists_v1";
const LYRIC_OFFSETS_KEY = "cynth_lyric_offsets_v1";
const LIKES_STORAGE_KEY = "cynth_likes_v1";
const QUEUE_STORAGE_KEY = "cynth_queue_v1";
const subscribeToHydration = () => () => {};

const MOOD_OPTIONS: Array<{ id: MoodOption; label: string; query: string }> = [
  {
    id: "emotional",
    label: "Emotional",
    query: "emotional soulful hindi english songs",
  },
  {
    id: "relax",
    label: "Relax",
    query: "pleasant relaxing calm hindi english songs",
  },
  {
    id: "sad",
    label: "Sad",
    query: "sad breakup depressed hindi english songs",
  },
  {
    id: "happy",
    label: "Happy",
    query: "happy joyful hindi english punjabi songs",
  },
  {
    id: "chill",
    label: "Chill",
    query: "chill refreshing mood boosting hindi english punjabi songs",
  },
];

const MOOD_QUERY_VARIANTS: Record<MoodOption, string[]> = {
  emotional: [
    "emotional hindi songs",
    "emotional english songs",
    "soulful hindi songs",
  ],
  relax: [
    "relaxing hindi songs",
    "calm english songs",
    "peaceful acoustic songs",
  ],
  sad: [
    "sad hindi songs",
    "breakup english songs",
    "depressed bollywood songs",
  ],
  happy: [
    "happy hindi songs",
    "happy english songs",
    "happy punjabi songs",
  ],
  chill: [
    "chill hindi songs",
    "chill english songs",
    "chill punjabi songs",
  ],
};

function inferTrackMood(track: TrackItem): MoodOption {
  const searchable = `${track.title} ${track.artist} ${track.album || ""}`.toLowerCase();
  if (
    /\b(sad|breakup|heartbreak|lonely|depressed|tears|alone|pain|lost)\b/.test(
      searchable
    )
  ) {
    return "sad";
  }
  if (
    /\b(relax|calm|peaceful|acoustic|sleep|ambient|slow|soothing)\b/.test(
      searchable
    )
  ) {
    return "relax";
  }
  if (
    /\b(happy|party|dance|celebrate|joy|fun|sunshine|yo yo|honey singh)\b/.test(
      searchable
    )
  ) {
    return "happy";
  }
  if (
    /\b(emotional|soulful|love|romance|feeling|missing|memory)\b/.test(
      searchable
    )
  ) {
    return "emotional";
  }

  const hash = Array.from(`${track.id}${track.title}`).reduce(
    (total, char) => total + char.charCodeAt(0),
    0
  );
  return (["chill", "emotional", "happy", "relax"] as MoodOption[])[
    hash % 4
  ];
}

function withInferredMood(track: TrackItem): TrackItem {
  return track.mood ? track : { ...track, mood: inferTrackMood(track) };
}

function decodeHtml(text: string): string {
  if (!text) return "";
  if (typeof window !== "undefined") {
    const textarea = document.createElement("textarea");
    textarea.innerHTML = text;
    return textarea.value;
  }
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function formatTime(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 0) return "0:00";
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

function parseLrcTimestamp(lrcRaw: string): SyncedLyricLine[] {
  const lines = lrcRaw.split(/\r?\n/);
  const parsed: SyncedLyricLine[] = [];
  const timeTagRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
  const wordTagRegex =
    /<(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?>/g;

  for (const rawLine of lines) {
    const timestamps: number[] = [];
    let match: RegExpExecArray | null;
    timeTagRegex.lastIndex = 0;

    while ((match = timeTagRegex.exec(rawLine)) !== null) {
      const mins = Number(match[1]) || 0;
      const secs = Number(match[2]) || 0;
      const fracStr = match[3] || "0";
      const frac = Number(fracStr) / Math.pow(10, fracStr.length);
      timestamps.push(mins * 60 + secs + frac);
    }

    const wordTags: Array<{ timeSec: number; index: number }> = [];
    let wordMatch: RegExpExecArray | null;
    wordTagRegex.lastIndex = 0;

    while ((wordMatch = wordTagRegex.exec(rawLine)) !== null) {
      const mins = Number(wordMatch[1]) || 0;
      const secs = Number(wordMatch[2]) || 0;
      const fracStr = wordMatch[3] || "0";
      const frac = Number(fracStr) / Math.pow(10, fracStr.length);
      wordTags.push({
        timeSec: mins * 60 + secs + frac,
        index: wordMatch.index,
      });
    }

    const cleanText = rawLine
      .replace(timeTagRegex, "")
      .replace(wordTagRegex, "")
      .trim();
    if (!cleanText || timestamps.length === 0) continue;

    const words = wordTags
      .map((tag, index) => {
        const textStart = tag.index + rawLine.slice(tag.index).indexOf(">") + 1;
        const textEnd =
          index + 1 < wordTags.length
            ? wordTags[index + 1].index
            : rawLine.length;
        const text = rawLine.slice(textStart, textEnd).trim();
        return text ? { timeSec: tag.timeSec, text } : null;
      })
      .filter((word): word is SyncedLyricWord => Boolean(word));

    for (const t of timestamps) {
      parsed.push({
        timeSec: t,
        text: cleanText,
        words: words.length > 0 ? words : undefined,
      });
    }
  }

  return parsed.sort((a, b) => a.timeSec - b.timeSec);
}

function cleanSongTitleForLyrics(rawTitle: string): string {
  return rawTitle
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(
      /\b(feat\.?|ft\.?|remix|version|karaoke|lofi|slowed|reverb|edit)\b.*$/i,
      " "
    )
    .replace(/\s+-\s+.*$/, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pickBestLrclibCandidate(
  items: unknown,
  durationSec?: number,
  trackArtist = "",
  trackTitle = ""
): { synced: SyncedLyricLine[]; plain?: string } | null {
  if (!Array.isArray(items) || items.length === 0) return null;

  const validEntries = items.filter(
    (entry): entry is Record<string, unknown> =>
      Boolean(entry && typeof entry === "object")
  );

  const withSynced = validEntries.filter(
    (entry) =>
      typeof entry.syncedLyrics === "string" &&
      entry.syncedLyrics.trim().length > 0
  );
  const hasSyncedPool = withSynced.length > 0;

  const pool =
    hasSyncedPool
      ? withSynced
      : validEntries.filter(
          (entry) =>
            typeof entry.plainLyrics === "string" &&
            entry.plainLyrics.trim().length > 0
        );

  if (pool.length === 0) return null;

  const targetDur = durationSec && durationSec > 0 ? durationSec : 0;
  const durationMatchedPool =
    targetDur > 0
      ? pool.filter((entry) => {
          const candidateDur = Number(entry.duration) || 0;
          return candidateDur > 0 && Math.abs(candidateDur - targetDur) <= 12;
        })
      : [];

  if (targetDur > 0 && hasSyncedPool && durationMatchedPool.length === 0) {
    return null;
  }

  const sorted =
    targetDur > 0
      ? [...(durationMatchedPool.length > 0 ? durationMatchedPool : pool)].sort(
          (a, b) => {
            const normalizedArtist = trackArtist
              .split(",")[0]
              .trim()
              .toLowerCase();
            const normalizedTitle = trackTitle.trim().toLowerCase();
            const artistA =
              String(a.artistName || "").trim().toLowerCase() ===
              normalizedArtist;
            const artistB =
              String(b.artistName || "").trim().toLowerCase() ===
              normalizedArtist;
            const titleA =
              String(a.trackName || "").trim().toLowerCase() ===
              normalizedTitle;
            const titleB =
              String(b.trackName || "").trim().toLowerCase() ===
              normalizedTitle;
            const identityScoreA =
              (artistA ? 100 : 0) + (titleA ? 100 : 0);
            const identityScoreB =
              (artistB ? 100 : 0) + (titleB ? 100 : 0);

            if (identityScoreA !== identityScoreB) {
              return identityScoreB - identityScoreA;
            }

            const durA = Number(a.duration) || 0;
            const durB = Number(b.duration) || 0;
            const diffA = durA > 0 ? Math.abs(durA - targetDur) : 999;
            const diffB = durB > 0 ? Math.abs(durB - targetDur) : 999;
            const penaltyA = diffA > 8 ? diffA * 10 : diffA;
            const penaltyB = diffB > 8 ? diffB * 10 : diffB;
            return penaltyA - penaltyB;
          }
        )
      : pool;

  const best = sorted[0];
  const syncedRaw =
    typeof best.syncedLyrics === "string" ? best.syncedLyrics.trim() : "";
  const plainRaw =
    typeof best.plainLyrics === "string" ? best.plainLyrics.trim() : "";

  const synced = syncedRaw ? parseLrcTimestamp(syncedRaw) : [];
  const plain =
    plainRaw ||
    (synced.length > 0 ? synced.map((l) => l.text).join("\n") : undefined);

  if (synced.length === 0 && !plain) return null;
  return { synced, plain };
}

function extractBestStream(rawDownload: unknown): string | undefined {
  if (typeof rawDownload === "string" && rawDownload.startsWith("http")) {
    return rawDownload;
  }
  if (!Array.isArray(rawDownload) || rawDownload.length === 0) return undefined;

  const normalized = rawDownload
    .map((entry) => {
      if (typeof entry === "string") return { quality: "", url: entry };
      if (entry && typeof entry === "object") {
        const obj = entry as Record<string, unknown>;
        const url =
          (typeof obj.url === "string" && obj.url) ||
          (typeof obj.link === "string" && obj.link) ||
          "";
        const quality = String(obj.quality || "").toLowerCase();
        return { quality, url };
      }
      return { quality: "", url: "" };
    })
    .filter((x) => x.url.startsWith("http"));

  if (normalized.length === 0) return undefined;

  const priority = ["320", "160", "96", "48", "12"];
  for (const q of priority) {
    const found = normalized.find((item) => item.quality.includes(q));
    if (found?.url) return found.url;
  }
  return normalized[normalized.length - 1].url;
}

function mapSaavnTrack(item: Record<string, unknown>, idx: number): TrackItem {
  const bestUrl = extractBestStream(item.downloadUrl);
  const images = Array.isArray(item.image)
    ? (item.image as Array<{ quality?: string; url?: string; link?: string }>)
    : [];
  const lastImg = images[images.length - 1];
  const artwork = lastImg?.url || lastImg?.link || "";

  const primaryArtistsArr = (
    item.artists as { primary?: Array<{ name?: string }> } | undefined
  )?.primary;
  const rawArtist =
    typeof item.primaryArtists === "string" && item.primaryArtists.trim()
      ? item.primaryArtists.trim()
      : Array.isArray(primaryArtistsArr)
      ? primaryArtistsArr.map((a) => a.name).filter(Boolean).join(", ")
      : "Unknown Artist";

  const rawAlbum =
    typeof item.album === "object" && item.album !== null
      ? String((item.album as { name?: string }).name || "")
      : String(item.album || "");

  const rawTitle = decodeHtml(
    String(item.name || item.title || item.song || "Untitled Track")
  ).trim();

  return withInferredMood({
    id: String(item.id || `${idx}`),
    title: rawTitle || "Untitled Track",
    artist: decodeHtml(rawArtist).trim() || "Unknown Artist",
    album: decodeHtml(rawAlbum).trim(),
    language:
      typeof item.language === "string" ? item.language.toLowerCase().trim() : "",
    artwork,
    durationSec: Number(item.duration) || undefined,
    streamUrl: bestUrl,
    songUrl: typeof item.url === "string" ? item.url : undefined,
    isFullTrack: Boolean(bestUrl),
    source: "jiosaavn",
  });
}

function deduplicateTracks(list: TrackItem[]): TrackItem[] {
  const seen = new Set<string>();
  const unique: TrackItem[] = [];
  for (const t of list) {
    const key = t.id || `${t.title.toLowerCase()}::${t.artist.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(t);
    }
  }
  return unique;
}

function scoreSearchMatch(track: TrackItem, rawQuery: string): number {
  const normalizedQuery = rawQuery
    .toLowerCase()
    .replace(/\blucadris\b/g, "ludacris")
    .trim();
  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  if (terms.length === 0) return 0;

  const title = track.title.toLowerCase();
  const artist = track.artist.toLowerCase();
  const combined = `${title} ${artist}`;
  const lang = (track.language || "").toLowerCase();

  let score = 0;
  for (const term of terms) {
    if (title === term) score += 8;
    else if (title.includes(term)) score += 4;

    if (artist.includes(term)) score += 6;
    if (!title.includes(term) && !artist.includes(term) && combined.includes(term)) {
      score += 1;
    }
  }

  if (terms.every((term) => combined.includes(term))) {
    score += 10;
  }

  const mentionsIndianContext =
    /\b(punjabi|hindi|bollywood|bhangra|sidhu|aujla|diljit|sahib|kahlon|yo yo|atif)\b/i.test(
      normalizedQuery
    );
  if (!mentionsIndianContext) {
    if (lang === "english") score += 6;
    else if (lang && lang !== "english") score -= 3;
  }

  return score;
}

function getPrimaryArtistKey(artistStr: string): string {
  return (artistStr.split(",")[0] || "").trim().toLowerCase();
}

function buildGenreSeedQueries(primaryArtist: string, lang: string): string[] {
  const queries = new Set<string>();
  if (primaryArtist) {
    queries.add(lang ? `${primaryArtist} ${lang}` : `${primaryArtist} hits`);
  }

  if (lang === "punjabi") {
    [
      "karan aujla punjabi",
      "diljit dosanjh punjabi",
      "sidhu moose wala punjabi",
      "ap dhillon punjabi",
      "shubh punjabi",
      "punjabi trending hits",
    ].forEach((q) => queries.add(q));
  } else if (lang) {
    queries.add(`${lang} top hits`);
    queries.add(`${lang} party songs`);
    queries.add(`${lang} trending songs`);
  } else {
    queries.add("trending hits");
    queries.add("popular songs");
  }

  return Array.from(queries);
}

function buildTasteVibeQuery(
  searchHistory: string[],
  recentTracks: TrackItem[],
  rotationSeed: number
): string {
  const cleanedHistory = searchHistory
    .map((s) => s.trim())
    .filter((s) => s.length > 1);

  const artistCounts = new Map<string, number>();
  const langCounts = new Map<string, number>();

  for (const t of recentTracks) {
    const primary = (t.artist.split(",")[0] || "").trim();
    if (primary && primary.toLowerCase() !== "unknown artist") {
      artistCounts.set(primary, (artistCounts.get(primary) || 0) + 2);
    }
    if (t.language) {
      langCounts.set(t.language, (langCounts.get(t.language) || 0) + 1);
    }
  }

  for (const term of cleanedHistory) {
    artistCounts.set(term, (artistCounts.get(term) || 0) + 3);
    const lower = term.toLowerCase();
    if (/\b(punjabi|aujla|diljit|sidhu|shubh|ap dhillon)\b/.test(lower)) {
      langCounts.set("punjabi", (langCounts.get("punjabi") || 0) + 2);
    } else if (/\b(hindi|bollywood|arijit|atif|shreya|king)\b/.test(lower)) {
      langCounts.set("hindi", (langCounts.get("hindi") || 0) + 2);
    } else if (/\b(english|weeknd|jay sean|boney|usher|pop|hip hop)\b/.test(lower)) {
      langCounts.set("english", (langCounts.get("english") || 0) + 2);
    }
  }

  const rankedTasteTerms = Array.from(artistCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([label]) => label);

  const topLang =
    Array.from(langCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || "";

  if (rankedTasteTerms.length > 0) {
    const pickedTerm =
      rankedTasteTerms[Math.abs(rotationSeed) % rankedTasteTerms.length];
    const suffixes = ["hits", "vibe", "top songs", "best tracks"];
    const suffix = suffixes[Math.abs(rotationSeed) % suffixes.length];
    return `${pickedTerm} ${topLang} ${suffix}`.replace(/\s+/g, " ").trim();
  }

  const fallbackQueries = [
    "latest hindi punjabi hits",
    "top english pop songs",
    "trending bollywood songs",
    "punjabi chartbusters",
  ];
  return fallbackQueries[Math.abs(rotationSeed) % fallbackQueries.length];
}

function buildRecommendationQuery(
  searchHistory: string[],
  recentTracks: TrackItem[],
  rotationSeed: number
): string {
  const preferenceTerms = [
    ...searchHistory.map((term) => term.trim()).filter(Boolean),
    ...recentTracks.map((track) => track.artist.split(",")[0]?.trim()).filter(Boolean),
  ];

  const primaryTerm =
    preferenceTerms.length > 0
      ? preferenceTerms[Math.abs(rotationSeed) % preferenceTerms.length]
      : "";
  const language =
    recentTracks
      .map((track) => track.language)
      .filter(Boolean)
      .sort(
        (a, b) =>
          recentTracks.filter((track) => track.language === b).length -
          recentTracks.filter((track) => track.language === a).length
      )[0] || "";

  const discoverySuffixes = [
    "fresh discoveries",
    "similar songs",
    "hidden gems",
    "new recommendations",
  ];
  const suffix =
    discoverySuffixes[Math.abs(rotationSeed) % discoverySuffixes.length];

  if (primaryTerm) {
    return `${primaryTerm} ${language} ${suffix}`.replace(/\s+/g, " ").trim();
  }

  return [
    "fresh international discoveries",
    "underground global hits",
    "new alternative songs",
    "independent music gems",
  ][Math.abs(rotationSeed) % 4];
}

function excludeTracks(
  tracks: TrackItem[],
  excludedTracks: TrackItem[]
): TrackItem[] {
  const excludedIds = new Set(excludedTracks.map((track) => track.id));
  return tracks.filter((track) => !excludedIds.has(track.id));
}

async function fetchSaavnCatalog(
  searchQuery: string,
  limit = 12,
  signal?: AbortSignal
): Promise<TrackItem[]> {
  const timeoutController = new AbortController();
  const timeoutId = window.setTimeout(() => timeoutController.abort(), 8000);
  const abortFromParent = () => timeoutController.abort();
  signal?.addEventListener("abort", abortFromParent, { once: true });

  try {
    const res = await fetch(
      `http://localhost:3000/api/search/songs?query=${encodeURIComponent(
        searchQuery
      )}&limit=${limit}`,
      { signal: timeoutController.signal }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const rawList =
      data?.data?.results ||
      data?.results ||
      (Array.isArray(data?.data) ? data.data : []);
    if (!Array.isArray(rawList)) return [];
    return deduplicateTracks(
      rawList
        .map((item: Record<string, unknown>, idx: number) =>
          mapSaavnTrack(item, idx)
        )
        .filter((t) => Boolean(t.title && t.title.trim().length > 0))
    );
  } catch {
    return [];
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener("abort", abortFromParent);
  }
}

function getCyronDirection(index: number) {
  const directions = ["left", "right", "top", "bottom"] as const;
  return directions[index % directions.length];
}

function CyronLyricStage({
  line,
  previousLine,
  lineIndex,
  activeRef,
  onSeek,
  expanded,
}: {
  line?: SyncedLyricLine;
  previousLine?: SyncedLyricLine;
  lineIndex: number;
  activeRef: React.RefObject<HTMLDivElement | null>;
  onSeek: (timeSec: number) => void;
  expanded: boolean;
}) {
  const direction = getCyronDirection(lineIndex);

  return (
    <div
      className={`cyron-stage relative overflow-hidden rounded-xl border border-rose-800/30 bg-black/20 perspective-[900px] transition-[height] duration-300 ${
        expanded ? "h-96" : "h-44"
      }`}
    >
      {previousLine && (
        <div
          aria-hidden="true"
          className="cyron-cube-exit absolute inset-0 flex items-center justify-center px-6 text-center text-lg font-bold leading-tight text-rose-100/55"
        >
          {previousLine.text}
        </div>
      )}

      {line && (
        <div
          key={`${line.timeSec}-${lineIndex}`}
          ref={activeRef}
          onClick={() => onSeek(line.timeSec)}
          title={`Jump to ${formatTime(line.timeSec)}`}
          className={`cyron-enter-${direction} absolute inset-0 flex cursor-pointer items-center justify-center px-6 text-center text-xl font-black leading-tight text-white`}
        >
          {line.text}
        </div>
      )}
    </div>
  );
}

function TrackActions({
  track,
  isLiked,
  playlists,
  open,
  onToggle,
  onLike,
  onQueue,
  onAddToPlaylist,
}: {
  track: TrackItem;
  isLiked: boolean;
  playlists: LibraryPlaylist[];
  open: boolean;
  onToggle: () => void;
  onLike: () => void;
  onQueue: () => void;
  onAddToPlaylist: (playlistId: string) => void;
}) {
  return (
    <div data-track-actions className="relative">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={`Actions for ${track.title}`}
        className="w-8 h-8 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
      >
        ...
      </button>

      {open && (
        <div className="absolute right-0 top-9 z-110 w-52 rounded-xl border border-zinc-700 bg-zinc-950 p-1.5 shadow-xl">
          <button
            type="button"
            onClick={onLike}
            className="w-full rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-800"
          >
            {isLiked ? "♥ Liked" : "♡ Like"}
          </button>
          <button
            type="button"
            onClick={onQueue}
            className="w-full rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-800"
          >
            Add to queue
          </button>
          {playlists.length > 0 && (
            <div className="mt-1 border-t border-zinc-800 pt-1">
              <p className="px-3 py-1 text-[10px] uppercase tracking-wide text-zinc-500">
                Add to playlist
              </p>
              {playlists.slice(0, 4).map((playlist) => (
                <button
                  key={playlist.id}
                  type="button"
                  onClick={() => onAddToPlaylist(playlist.id)}
                  className="w-full truncate rounded-lg px-3 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  {playlist.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MoodTag({ mood }: { mood?: MoodOption }) {
  if (!mood) return null;
  const label = MOOD_OPTIONS.find((option) => option.id === mood)?.label;
  return (
    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-emerald-300">
      {label}
    </span>
  );
}

async function fetchTrackLyricsData(
  title: string,
  artist: string,
  durationSec?: number,
  songUrl?: string
): Promise<{ synced: SyncedLyricLine[]; plain?: string }> {
  const cleanTitle = cleanSongTitleForLyrics(title) || title.trim();
  const primaryArtist = (artist.split(",")[0] || artist)
    .replace(/\b(feat\.?|ft\.?).*$/i, "")
    .trim();
  const durParam =
    durationSec && durationSec > 0 ? `&duration=${Math.round(durationSec)}` : "";

  try {
    const getUrl = `https://lrclib.net/api/get?track_name=${encodeURIComponent(
      cleanTitle
    )}&artist_name=${encodeURIComponent(primaryArtist)}${durParam}`;
    const getRes = await fetch(getUrl);
    if (getRes.ok) {
      const data = await getRes.json();
      const parsedSingle = pickBestLrclibCandidate(
        [data],
        durationSec,
        primaryArtist,
        cleanTitle
      );
      if (parsedSingle && parsedSingle.synced.length > 0) {
        return parsedSingle;
      }
    }

    const searchArtistUrl = `https://lrclib.net/api/search?track_name=${encodeURIComponent(
      cleanTitle
    )}&artist_name=${encodeURIComponent(primaryArtist)}`;
    const searchArtistRes = await fetch(searchArtistUrl);
    if (searchArtistRes.ok) {
      const candidates = await searchArtistRes.json();
      const parsedArtistMatch = pickBestLrclibCandidate(
        candidates,
        durationSec,
        primaryArtist,
        cleanTitle
      );
      if (parsedArtistMatch && parsedArtistMatch.synced.length > 0) {
        return parsedArtistMatch;
      }
    }

    const searchTitleUrl = `https://lrclib.net/api/search?q=${encodeURIComponent(
      `${cleanTitle} ${primaryArtist}`.trim()
    )}`;
    const searchTitleRes = await fetch(searchTitleUrl);
    if (searchTitleRes.ok) {
      const broadCandidates = await searchTitleRes.json();
      const parsedBroad = pickBestLrclibCandidate(
        broadCandidates,
        durationSec,
        primaryArtist,
        cleanTitle
      );
      if (parsedBroad) {
        return parsedBroad;
      }
    }
  } catch {
    // Fall through to plain lyrics fallback
  }

  try {
    if (songUrl) {
      const jioSaavnRes = await fetch(
        `/api/music/lyrics?url=${encodeURIComponent(songUrl)}`
      );
      if (jioSaavnRes.ok) {
        const jioSaavnData = await jioSaavnRes.json();
        if (
          typeof jioSaavnData?.lyrics === "string" &&
          jioSaavnData.lyrics.trim()
        ) {
          return { synced: [], plain: jioSaavnData.lyrics.trim() };
        }
      }
    }

    const ovhRes = await fetch(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(
        primaryArtist
      )}/${encodeURIComponent(cleanTitle)}`
    );
    if (ovhRes.ok) {
      const ovhData = await ovhRes.json();
      if (typeof ovhData?.lyrics === "string" && ovhData.lyrics.trim()) {
        return { synced: [], plain: ovhData.lyrics.trim() };
      }
    }
  } catch {
    // Return empty result if unavailable
  }

  return { synced: [], plain: undefined };
}

export default function CynthPage() {
  const mounted = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false
  );
  const [showIntro, setShowIntro] = useState(true);
  const [receding, setReceding] = useState(false);

  const [query, setQuery] = useState("");
  const [mediaTab, setMediaTab] = useState<MediaTab>("All");
  const [langFilter, setLangFilter] = useState<LanguageFilter>("all");
  const [libraryTab, setLibraryTab] = useState<LibraryTab>("playlists");
  const [librarySearch, setLibrarySearch] = useState("");
  const [playlists, setPlaylists] = useState<LibraryPlaylist[]>([]);
  const [artists, setArtists] = useState<FollowedArtist[]>([]);
  const [activePlaylistId, setActivePlaylistId] = useState<string | null>(null);
  const [isCreatingPlaylist, setIsCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState("");
  const [newPlaylistQuery, setNewPlaylistQuery] = useState("");

  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const [vibeTick, setVibeTick] = useState(0);

  const [latestTracks, setLatestTracks] = useState<TrackItem[]>([]);
  const [trendingTracks, setTrendingTracks] = useState<TrackItem[]>([]);
  const [recentTracks, setRecentTracks] = useState<TrackItem[]>([]);
  const [recommendTracks, setRecommendTracks] = useState<TrackItem[]>([]);
  const [vibeTracks, setVibeTracks] = useState<TrackItem[]>([]);
  const [searchTracks, setSearchTracks] = useState<TrackItem[]>([]);
  const [likedTrackIds, setLikedTrackIds] = useState<string[]>([]);
  const [queue, setQueue] = useState<TrackItem[]>([]);
  const [queueOpen, setQueueOpen] = useState(false);
  const [queueEditing, setQueueEditing] = useState(false);
  const [queueLoop, setQueueLoop] = useState(false);
  const [openTrackMenuId, setOpenTrackMenuId] = useState<string | null>(null);
  const [moodMenuOpen, setMoodMenuOpen] = useState(false);
  const [selectedMood, setSelectedMood] = useState<MoodOption | null>(null);
  const trendingTracksRef = useRef<TrackItem[]>([]);
  const vibeTracksRef = useRef<TrackItem[]>([]);

  const [loadingSearch, setLoadingSearch] = useState(false);
  const [loadingShelves, setLoadingShelves] = useState(true);
  const [currentTrack, setCurrentTrack] = useState<TrackItem | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [keepPlaying, setKeepPlaying] = useState(true);
  const [shuffle, setShuffle] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [lyricOffsetState, setLyricOffsetState] = useState({
    trackId: "",
    seconds: 0,
  });
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [volume, setVolume] = useState(0.8);
  const [isMuted, setIsMuted] = useState(false);
  const [showLyrics, setShowLyrics] = useState(true);
  const [lyricsExpanded, setLyricsExpanded] = useState(false);
  const [cyronMode, setCyronMode] = useState(false);
  const [statusNote, setStatusNote] = useState("");

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLyricRef = useRef<HTMLDivElement | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const isScrubbingRef = useRef(false);
  const seekCooldownRef = useRef(0);
  const keepPlayingRef = useRef(keepPlaying);
  const shuffleRef = useRef(shuffle);
  const currentTrackRef = useRef(currentTrack);
  const playedIdsRef = useRef<Set<string>>(new Set());
  const shufflePoolRef = useRef<TrackItem[]>([]);
  const shufflePoolKeyRef = useRef<string>("");

  const seedArtistRef = useRef<string>("");
  const seedArtistRemainingRef = useRef<number>(0);
  const burstArtistRef = useRef<string>("");
  const burstRemainingRef = useRef<number>(0);
  const queueRef = useRef<TrackItem[]>([]);
  const searchPopoverRef = useRef<HTMLDivElement | null>(null);
  const searchControlRef = useRef<HTMLDivElement | null>(null);
  const moodSearchPendingRef = useRef(false);

  useEffect(() => {
    const startRecedeTimer = window.setTimeout(() => {
      setReceding(true);
    }, 60);

    const hideIntroTimer = window.setTimeout(() => {
      setShowIntro(false);
    }, 920);

    return () => {
      window.clearTimeout(startRecedeTimer);
      window.clearTimeout(hideIntroTimer);
    };
  }, []);

  useEffect(() => {
    function handleOutsideClick(event: PointerEvent) {
      const target = event.target as Node;
      if (
        searchControlRef.current &&
        !searchControlRef.current.contains(target) &&
        (!searchPopoverRef.current ||
          !searchPopoverRef.current.contains(target))
      ) {
        setQuery("");
        setMoodMenuOpen(false);
      }
      if (
        target instanceof Element &&
        !target.closest("[data-track-actions]")
      ) {
        setOpenTrackMenuId(null);
      }
    }

    window.addEventListener("pointerdown", handleOutsideClick);
    return () => window.removeEventListener("pointerdown", handleOutsideClick);
  }, []);

  useEffect(() => {
    let cancelled = false;

    queueMicrotask(() => {
      if (cancelled) return;

      try {
        const savedRecents = window.localStorage.getItem(RECENTS_STORAGE_KEY);
        if (savedRecents) {
          const parsed = JSON.parse(savedRecents);
          if (Array.isArray(parsed)) {
            setRecentTracks(parsed);
          }
        }

        const savedHistory = window.localStorage.getItem(SEARCH_HISTORY_KEY);
        if (savedHistory) {
          const parsedHist = JSON.parse(savedHistory);
          if (Array.isArray(parsedHist)) {
            setSearchHistory(parsedHist.filter((x) => typeof x === "string"));
          }
        }

        const savedPlaylists = window.localStorage.getItem(
          LIBRARY_PLAYLISTS_KEY
        );
        if (savedPlaylists) {
          const parsedPl = JSON.parse(savedPlaylists);
          if (Array.isArray(parsedPl)) {
            setPlaylists(parsedPl);
          }
        }

        const savedArtists = window.localStorage.getItem(LIBRARY_ARTISTS_KEY);
        if (savedArtists) {
          const parsedArt = JSON.parse(savedArtists);
          if (Array.isArray(parsedArt)) {
            setArtists(parsedArt);
          }
        }

        const savedLikes = window.localStorage.getItem(LIKES_STORAGE_KEY);
        if (savedLikes) {
          const parsedLikes = JSON.parse(savedLikes);
          if (Array.isArray(parsedLikes)) {
            setLikedTrackIds(parsedLikes.filter((id) => typeof id === "string"));
          }
        }

        const savedQueue = window.localStorage.getItem(QUEUE_STORAGE_KEY);
        if (savedQueue) {
          const parsedQueue = JSON.parse(savedQueue);
          if (Array.isArray(parsedQueue)) {
            setQueue(parsedQueue);
          }
        }
      } catch {
        // Ignore storage read errors
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!mounted) return;
    try {
      window.localStorage.setItem(LIBRARY_PLAYLISTS_KEY, JSON.stringify(playlists));
    } catch {
      // Ignore storage write errors
    }
  }, [mounted, playlists]);

  useEffect(() => {
    if (!mounted) return;
    try {
      window.localStorage.setItem(LIBRARY_ARTISTS_KEY, JSON.stringify(artists));
    } catch {
      // Ignore storage write errors
    }
  }, [mounted, artists]);

  useEffect(() => {
    if (!mounted) return;
    try {
      window.localStorage.setItem(
        LIKES_STORAGE_KEY,
        JSON.stringify(likedTrackIds)
      );
    } catch {
      // Ignore storage write errors
    }
  }, [mounted, likedTrackIds]);

  useEffect(() => {
    if (!mounted) return;
    try {
      window.localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue));
    } catch {
      // Ignore storage write errors
    }
  }, [mounted, queue]);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);

  useEffect(() => {
    trendingTracksRef.current = trendingTracks;
  }, [trendingTracks]);

  useEffect(() => {
    vibeTracksRef.current = vibeTracks;
  }, [vibeTracks]);

  const loadBaseShelves = useCallback(async () => {
    setLoadingShelves(true);
    try {
      const [latest, trendingResults, savedHistoryRaw, savedRecentsRaw] =
        await Promise.all([
        fetchSaavnCatalog("new songs 2026 hits", 10),
        Promise.all([
          fetchSaavnCatalog("worldwide trending songs 2026", 10),
          fetchSaavnCatalog("global viral hits 2026", 10),
          fetchSaavnCatalog("international chart hits", 10),
        ]),
        Promise.resolve(window.localStorage.getItem(SEARCH_HISTORY_KEY)),
        Promise.resolve(window.localStorage.getItem(RECENTS_STORAGE_KEY)),
      ]);

      setLatestTracks(latest);
      const histList: string[] = savedHistoryRaw ? JSON.parse(savedHistoryRaw) : [];
      const recList: TrackItem[] = savedRecentsRaw ? JSON.parse(savedRecentsRaw) : [];

      const vibeQuery = buildTasteVibeQuery(histList, recList, Date.now());
      const recommendationQuery = buildRecommendationQuery(
        histList,
        recList,
        Date.now() + 1
      );
      const [vibeResults, recommendationResults] = await Promise.all([
        fetchSaavnCatalog(vibeQuery, 20),
        fetchSaavnCatalog(recommendationQuery, 20),
      ]);

      const trending = deduplicateTracks(trendingResults.flat()).slice(0, 10);
      const vibe = excludeTracks(vibeResults, trending).slice(0, 10);
      const recommendations = excludeTracks(recommendationResults, [
        ...trending,
        ...vibe,
      ]).slice(0, 10);

      setTrendingTracks(trending);
      setVibeTracks(vibe);
      setRecommendTracks(recommendations);
    } finally {
      setLoadingShelves(false);
    }
  }, []);

  useEffect(() => {
    queueMicrotask(() => {
      void loadBaseShelves();
    });
  }, [loadBaseShelves]);

  useEffect(() => {
    if (!mounted) return;
    let active = true;
    const vibeQuery = buildTasteVibeQuery(searchHistory, recentTracks, vibeTick);
    const recommendationQuery = buildRecommendationQuery(
      searchHistory,
      recentTracks,
      vibeTick + 1
    );

    void Promise.all([
      fetchSaavnCatalog(vibeQuery, 20),
      fetchSaavnCatalog(recommendationQuery, 20),
    ]).then(([vibeResults, recommendationResults]) => {
      if (active) {
        const vibe = excludeTracks(
          vibeResults,
          trendingTracksRef.current
        ).slice(0, 10);
        const recommendations = excludeTracks(recommendationResults, [
          ...trendingTracksRef.current,
          ...vibe,
        ]).slice(0, 10);
        setVibeTracks(vibe);
        setRecommendTracks(recommendations);
      }
    });
    return () => {
      active = false;
    };
  }, [mounted, searchHistory, recentTracks, vibeTick]);

  useEffect(() => {
    if (!currentTrack) return;
    let active = true;
    const activeTrack = currentTrack;
    const primaryArtist = (activeTrack.artist.split(",")[0] || "").trim();

    async function refreshContextualShelves() {
      const recQuery = buildRecommendationQuery(
        [...searchHistory, primaryArtist].filter(Boolean),
        [...recentTracks, activeTrack],
        activeTrack.id.length + Date.now()
      );
      const nextRec = await fetchSaavnCatalog(recQuery, 20);
      if (!active) return;
      const recommendations = excludeTracks(nextRec, [
        ...trendingTracksRef.current,
        ...vibeTracksRef.current,
      ]).slice(0, 10);
      if (recommendations.length > 0) setRecommendTracks(recommendations);
    }

    void refreshContextualShelves();
    return () => {
      active = false;
    };
  }, [currentTrack, searchHistory, recentTracks]);

  useEffect(() => {
    if (
      !currentTrack ||
      currentTrack.plainLyrics ||
      (currentTrack.syncedLyrics && currentTrack.syncedLyrics.length > 0)
    ) {
      return;
    }

    let cancelled = false;
    const targetId = currentTrack.id;
    const trackTitle = currentTrack.title;
    const trackArtist = currentTrack.artist;
    const trackSongUrl = currentTrack.songUrl;
    const liveAudioDur =
      audioRef.current &&
      Number.isFinite(audioRef.current.duration) &&
      audioRef.current.duration > 0
        ? audioRef.current.duration
        : 0;
    const trackDuration =
      liveAudioDur || duration || currentTrack.durationSec;

    async function loadLyrics() {
      const result = await fetchTrackLyricsData(
        trackTitle,
        trackArtist,
        trackDuration,
        trackSongUrl
      );
      if (cancelled) return;
      setCurrentTrack((prev) =>
        prev && prev.id === targetId
          ? {
              ...prev,
              artwork: prev.artwork,
              album: prev.album,
              syncedLyrics: result.synced,
              plainLyrics:
                result.plain ||
                `Search "${trackTitle}" lyrics online to view full verses.`,
            }
          : prev
      );
    }

    void loadLyrics();
    return () => {
      cancelled = true;
    };
  }, [currentTrack, duration]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;

    const tick = () => {
      const audio = audioRef.current;
      if (
        audio &&
        !isScrubbingRef.current &&
        Date.now() > seekCooldownRef.current &&
        !audio.paused
      ) {
        const nextTime = audio.currentTime || 0;
        setCurrentTime(nextTime);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying]);

  const lyricOffsetSec =
    lyricOffsetState.trackId === currentTrack?.id
      ? lyricOffsetState.seconds
      : 0;

  useEffect(() => {
    const trackId = currentTrack?.id;
    if (!trackId) return;

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;

      try {
        const stored = window.localStorage.getItem(LYRIC_OFFSETS_KEY);
        const offsets = stored ? JSON.parse(stored) : {};
        const savedOffset =
          offsets && typeof offsets === "object"
            ? Number((offsets as Record<string, unknown>)[trackId])
            : 0;
        setLyricOffsetState({
          trackId,
          seconds: Number.isFinite(savedOffset) ? savedOffset : 0,
        });
      } catch {
        setLyricOffsetState({ trackId, seconds: 0 });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [currentTrack?.id]);

  useEffect(() => {
    const trackId = currentTrack?.id;
    if (
      !mounted ||
      !trackId ||
      lyricOffsetState.trackId !== trackId
    ) {
      return;
    }

    queueMicrotask(() => {
      try {
        const raw = window.localStorage.getItem(LYRIC_OFFSETS_KEY);
        const map: Record<string, number> =
          raw && typeof JSON.parse(raw) === "object"
            ? (JSON.parse(raw) as Record<string, number>)
            : {};
        map[trackId] = lyricOffsetState.seconds;
        window.localStorage.setItem(LYRIC_OFFSETS_KEY, JSON.stringify(map));
      } catch {
        // Ignore storage write errors
      }
    });
  }, [mounted, currentTrack?.id, lyricOffsetState]);

  const adjustLyricOffset = useCallback(
    (delta: number) => {
      const trackId = currentTrack?.id;
      if (!trackId) return;

      const nextSeconds = Number(
        (
          (lyricOffsetState.trackId === trackId
            ? lyricOffsetState.seconds
            : 0) + delta
        ).toFixed(1)
      );

      setLyricOffsetState({
        trackId,
        seconds: nextSeconds,
      });
    },
    [currentTrack?.id, lyricOffsetState]
  );

  const effectiveLyricTime = currentTime + lyricOffsetSec;

  const activeLyricIndex = useMemo(() => {
    const lines = currentTrack?.syncedLyrics;
    if (!lines || lines.length === 0) return -1;

    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (effectiveLyricTime >= lines[i].timeSec - 0.15) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [currentTrack?.syncedLyrics, effectiveLyricTime]);

  useEffect(() => {
    const container = lyricsContainerRef.current;
    const activeEl = activeLyricRef.current;
    if (activeLyricIndex < 0 || !container || !activeEl) return;

    const containerRect = container.getBoundingClientRect();
    const activeRect = activeEl.getBoundingClientRect();
    const relativeTop = activeRect.top - containerRect.top + container.scrollTop;
    const targetScrollTop =
      relativeTop - container.clientHeight / 2 + activeEl.clientHeight / 2;

    container.scrollTop = Math.max(0, targetScrollTop);
  }, [activeLyricIndex]);

  useEffect(() => {
    keepPlayingRef.current = keepPlaying;
  }, [keepPlaying]);

  useEffect(() => {
    shuffleRef.current = shuffle;
  }, [shuffle]);

  useEffect(() => {
    currentTrackRef.current = currentTrack;
  }, [currentTrack]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  const filterByLanguage = useCallback(
    (list: TrackItem[]) => {
      if (langFilter === "all") return list;
      return list.filter((t) => (t.language || "").toLowerCase() === langFilter);
    },
    [langFilter]
  );

  const visibleSearchTracks = useMemo(
    () => filterByLanguage(searchTracks),
    [searchTracks, filterByLanguage]
  );

  const activePlaybackPool = useMemo(() => {
    if (visibleSearchTracks.length > 0) return visibleSearchTracks;
    return deduplicateTracks([
      ...trendingTracks,
      ...latestTracks,
      ...recommendTracks,
      ...vibeTracks,
    ]);
  }, [
    visibleSearchTracks,
    trendingTracks,
    latestTracks,
    recommendTracks,
    vibeTracks,
  ]);

  const recordSearchTerm = useCallback((term: string) => {
    const cleaned = term.trim();
    if (cleaned.length < 2) return;
    setSearchHistory((prev) => {
      const next = [
        cleaned,
        ...prev.filter((item) => item.toLowerCase() !== cleaned.toLowerCase()),
      ].slice(0, 20);
      try {
        window.localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
    setVibeTick((prev) => prev + 1);
  }, []);

  const runSearch = useCallback(
    async (searchText: string, options?: { saveHistory?: boolean }) => {
      const trimmed = searchText.trim();
      if (!trimmed) {
        setSearchTracks([]);
        setStatusNote("");
        return;
      }

      if (options?.saveHistory) {
        recordSearchTerm(trimmed);
      }

      if (searchAbortRef.current) {
        searchAbortRef.current.abort();
      }
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setLoadingSearch(true);
      setStatusNote("");
      try {
        const saavnRes = await fetch(
          `http://localhost:3000/api/search/songs?query=${encodeURIComponent(
            trimmed
          )}&limit=50`,
          { signal: controller.signal }
        );
        if (saavnRes.ok) {
          const saavnData = await saavnRes.json();
          const rawList =
            saavnData?.data?.results ||
            saavnData?.results ||
            (Array.isArray(saavnData?.data) ? saavnData.data : []);

          if (Array.isArray(rawList) && rawList.length > 0) {
            const sorted = deduplicateTracks(
              rawList.map((item: Record<string, unknown>, idx: number) =>
                mapSaavnTrack(item, idx)
              )
            ).sort(
              (a, b) => scoreSearchMatch(b, trimmed) - scoreSearchMatch(a, trimmed)
            );
            setSearchTracks(sorted);
            return;
          }
        }

        const itunesRes = await fetch(
          `https://itunes.apple.com/search?term=${encodeURIComponent(
            trimmed
          )}&entity=song&limit=50`,
          { signal: controller.signal }
        );
        const itunesData = await itunesRes.json();
        const itunesList = Array.isArray(itunesData?.results)
          ? itunesData.results
          : [];
        const sortedItunes = deduplicateTracks(
          itunesList.map((item: Record<string, unknown>, idx: number) =>
            withInferredMood({
            id: String(item.trackId || `${idx}`),
            title: decodeHtml(String(item.trackName || "Untitled")),
            artist: decodeHtml(String(item.artistName || "Unknown Artist")),
            album: decodeHtml(String(item.collectionName || "")),
            language: "",
            artwork: String(item.artworkUrl100 || ""),
            durationSec: 30,
            streamUrl:
              typeof item.previewUrl === "string" ? item.previewUrl : undefined,
            isFullTrack: false,
              source: "itunes",
            })
          )
        ).sort(
          (a, b) => scoreSearchMatch(b, trimmed) - scoreSearchMatch(a, trimmed)
        );
        setSearchTracks(sortedItunes);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setStatusNote(
          "Could not fetch tracks. Make sure jiosaavn-api is running on port 3000."
        );
      } finally {
        if (searchAbortRef.current === controller) {
          setLoadingSearch(false);
        }
      }
    },
    [recordSearchTerm]
  );

  useEffect(() => {
    if (moodSearchPendingRef.current) {
      moodSearchPendingRef.current = false;
      return;
    }

    const timer = window.setTimeout(() => {
      void runSearch(query, { saveHistory: query.trim().length >= 3 });
    }, 350);

    return () => window.clearTimeout(timer);
  }, [query, runSearch]);

  const recordRecentTrack = useCallback((track: TrackItem) => {
    setRecentTracks((prev) => {
      const next = [track, ...prev.filter((t) => t.id !== track.id)].slice(0, 12);
      try {
        window.localStorage.setItem(RECENTS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

  const handlePlay = useCallback(
    async (track: TrackItem, options?: { fromUserClick?: boolean }) => {
      setStatusNote("");
      setDuration(0);
      setCurrentTime(0);
      seekCooldownRef.current = 0;

      let rawUrl = track.streamUrl;
      let isFull = Boolean(track.isFullTrack && rawUrl);
      let resolvedDuration = track.durationSec || 0;

      if (!rawUrl) {
        try {
          const res = await fetch(
            `/api/music/resolve?query=${encodeURIComponent(
              track.title
            )}&artist=${encodeURIComponent(track.artist)}`
          );
          if (!res.ok) {
            throw new Error(`Track resolution failed (${res.status}).`);
          }

          const resolved = await res.json();
          rawUrl =
            typeof resolved.streamUrl === "string"
              ? resolved.streamUrl
              : undefined;
          isFull = Boolean(resolved.isFullTrack);
          if (Number(resolved.duration) > 0) {
            resolvedDuration = Number(resolved.duration);
          }
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "Track resolution failed.";
          setStatusNote(message);
          return;
        }
      }

      if (!rawUrl || !audioRef.current) {
        setStatusNote("No playable stream URL found for this track.");
        return;
      }

      const playbackSrc =
        track.source === "itunes" || rawUrl.includes("mzstatic.com")
          ? rawUrl
          : `/api/music/stream?url=${encodeURIComponent(rawUrl)}`;

      const updatedTrack: TrackItem = {
        ...track,
        streamUrl: rawUrl,
        isFullTrack: isFull,
        durationSec: resolvedDuration || track.durationSec,
      };

      if (options?.fromUserClick) {
        const primaryKey = getPrimaryArtistKey(updatedTrack.artist);
        seedArtistRef.current = primaryKey;
        seedArtistRemainingRef.current = primaryKey
          ? Math.floor(Math.random() * 2) + 2
          : 0;
        burstArtistRef.current = "";
        burstRemainingRef.current = 0;
      }

      playedIdsRef.current.add(updatedTrack.id);
      recordRecentTrack(updatedTrack);
      setCurrentTrack(updatedTrack);
      setVibeTick((prev) => prev + 1);
      setDuration(resolvedDuration || 0);

      audioRef.current.pause();
      audioRef.current.src = playbackSrc;
      audioRef.current.load();

      try {
        await audioRef.current.play();
        setIsPlaying(true);
      } catch (err) {
        setIsPlaying(false);
        const msg = err instanceof Error ? err.message : "Playback error";
        setStatusNote(
          `Could not play audio (${msg}). Check terminal logs or try another track.`
        );
      }
    },
    [recordRecentTrack]
  );

  const fetchMixedGenrePool = useCallback(
    async (seed: TrackItem, currentList: TrackItem[]): Promise<TrackItem[]> => {
      const primaryArtist = (seed.artist.split(",")[0] || "").trim();
      const lang = (seed.language || "").trim().toLowerCase();
      const queries = buildGenreSeedQueries(primaryArtist, lang);

      const merged = new Map<string, TrackItem>();
      for (const item of currentList) {
        if (!item.streamUrl) continue;
        if (!lang || !item.language || item.language === lang) {
          merged.set(item.id, item);
        }
      }

      await Promise.all(
        queries.map(async (q) => {
          try {
            const res = await fetch(
              `http://localhost:3000/api/search/songs?query=${encodeURIComponent(
                q
              )}&limit=20`
            );
            if (!res.ok) return;

            const data = await res.json();
            const rawList =
              data?.data?.results ||
              data?.results ||
              (Array.isArray(data?.data) ? data.data : []);
            if (!Array.isArray(rawList)) return;

            for (let i = 0; i < rawList.length; i++) {
              const mapped = mapSaavnTrack(rawList[i], i);
              if (!mapped.streamUrl) continue;
              if (lang && mapped.language && mapped.language !== lang) continue;
              merged.set(mapped.id, mapped);
            }
          } catch {
            // Keep partial pool if a single query fails
          }
        })
      );

      return Array.from(merged.values());
    },
    []
  );

  const getNextShuffleTrack = useCallback(
    async (active: TrackItem, list: TrackItem[]): Promise<TrackItem | null> => {
      const lang = (active.language || "").trim().toLowerCase();
      const activeArtistKey = getPrimaryArtistKey(active.artist);
      const anchorArtistKey = seedArtistRef.current || activeArtistKey;
      const poolKey = `${lang || "any"}::${anchorArtistKey}`;

      if (
        shufflePoolKeyRef.current !== poolKey ||
        shufflePoolRef.current.length < 8
      ) {
        const built = await fetchMixedGenrePool(active, list);
        if (built.length > 0) {
          shufflePoolRef.current = built;
          shufflePoolKeyRef.current = poolKey;
        }
      }

      const rawPool =
        shufflePoolRef.current.length > 0
          ? shufflePoolRef.current
          : list.filter((track) => Boolean(track.streamUrl));
      const filteredPool = rawPool.filter((track) => {
        if (track.id === active.id) return false;
        if (lang && track.language) return track.language === lang;
        return true;
      });
      const unplayed = filteredPool.filter(
        (track) => !playedIdsRef.current.has(track.id)
      );
      let candidates = unplayed;

      if (candidates.length === 0 && filteredPool.length > 0) {
        playedIdsRef.current.clear();
        playedIdsRef.current.add(active.id);
        candidates = filteredPool;
      }

      if (candidates.length === 0) {
        candidates = list.filter((track) => track.id !== active.id);
      }

      if (seedArtistRemainingRef.current > 0 && anchorArtistKey) {
        const sameArtist = candidates.filter(
          (track) => getPrimaryArtistKey(track.artist) === anchorArtistKey
        );
        if (sameArtist.length > 0) {
          seedArtistRemainingRef.current -= 1;
          return sameArtist[Math.floor(Math.random() * sameArtist.length)];
        }
        seedArtistRemainingRef.current = 0;
      }

      if (burstRemainingRef.current <= 0 || !burstArtistRef.current) {
        const artists = Array.from(
          new Set(
            candidates
              .map((track) => getPrimaryArtistKey(track.artist))
              .filter(Boolean)
          )
        );
        const otherArtists = artists.filter(
          (artist) => artist !== anchorArtistKey
        );
        burstArtistRef.current =
          otherArtists.length > 0
            ? otherArtists[Math.floor(Math.random() * otherArtists.length)]
            : artists[Math.floor(Math.random() * artists.length)] || "";
        burstRemainingRef.current = Math.floor(Math.random() * 3) + 1;
      }

      const artistMatches = candidates.filter(
        (track) =>
          getPrimaryArtistKey(track.artist) === burstArtistRef.current
      );
      const pickFrom = artistMatches.length > 0 ? artistMatches : candidates;
      const nextTrack =
        pickFrom[Math.floor(Math.random() * pickFrom.length)] || null;

      burstRemainingRef.current -= 1;
      if (artistMatches.length <= 1) {
        burstRemainingRef.current = 0;
      }
      return nextTrack;
    },
    [fetchMixedGenrePool]
  );

  const handleTrackEnded = useCallback(async () => {
    const list = activePlaybackPool;
    const active = currentTrackRef.current;

    if (!keepPlayingRef.current) {
      setIsPlaying(false);
      return;
    }

    const queuedTracks = queueRef.current;
    if (queuedTracks.length > 0) {
      const activeQueueIndex = active
        ? queuedTracks.findIndex((track) => track.id === active.id)
        : -1;
      const nextQueueIndex =
        activeQueueIndex >= 0
          ? activeQueueIndex + 1
          : 0;
      if (nextQueueIndex < queuedTracks.length) {
        void handlePlay(queuedTracks[nextQueueIndex]);
        return;
      }
      if (queueLoop && queuedTracks.length > 0) {
        void handlePlay(queuedTracks[0]);
        return;
      }
    }

    if (shuffleRef.current && active) {
      const nextTrack = await getNextShuffleTrack(active, list);
      if (nextTrack) {
        void handlePlay(nextTrack);
        return;
      }
    }

    if (list.length === 0) {
      setIsPlaying(false);
      return;
    }

    const currentIndex = active
      ? list.findIndex((item) => item.id === active.id)
      : -1;
    const nextIndex = currentIndex >= 0 ? (currentIndex + 1) % list.length : 0;
    const nextTrack = list[nextIndex];

    if (nextTrack) {
      void handlePlay(nextTrack);
    } else {
      setIsPlaying(false);
    }
  }, [activePlaybackPool, getNextShuffleTrack, handlePlay, queueLoop]);

  const handleStepTrack = useCallback(
    async (direction: "next" | "prev") => {
      const queuedTracks = queueRef.current;
      const active = currentTrackRef.current;
      if (direction === "next" && queuedTracks.length > 0) {
        const activeQueueIndex = active
          ? queuedTracks.findIndex((track) => track.id === active.id)
          : -1;
        const nextQueueIndex =
          activeQueueIndex >= 0
            ? (activeQueueIndex + 1) % queuedTracks.length
            : 0;
        void handlePlay(queuedTracks[nextQueueIndex]);
        return;
      }

      const list = activePlaybackPool;
      if (list.length === 0) return;

      if (direction === "next" && shuffleRef.current && active) {
        const nextTrack = await getNextShuffleTrack(active, list);
        if (nextTrack) {
          void handlePlay(nextTrack);
          return;
        }
      }

      const currentIndex = active
        ? list.findIndex((item) => item.id === active.id)
        : -1;
      const delta = direction === "next" ? 1 : -1;
      const nextIndex =
        currentIndex >= 0
          ? (currentIndex + delta + list.length) % list.length
          : 0;
      const target = list[nextIndex];
      if (target) {
        void handlePlay(target, { fromUserClick: true });
      }
    },
    [activePlaybackPool, getNextShuffleTrack, handlePlay]
  );

  function togglePlayPause() {
    if (!audioRef.current || !currentTrack?.streamUrl) return;
    if (audioRef.current.paused) {
      audioRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setStatusNote("Unable to resume playback."));
    } else {
      audioRef.current.pause();
      setIsPlaying(false);
    }
  }

  function toggleShuffle() {
    setShuffle((prev) => {
      const next = !prev;
      if (next && currentTrack) {
        const primaryKey = getPrimaryArtistKey(currentTrack.artist);
        seedArtistRef.current = primaryKey;
        seedArtistRemainingRef.current = primaryKey
          ? Math.floor(Math.random() * 2) + 2
          : 0;
        burstArtistRef.current = "";
        burstRemainingRef.current = 0;
        shufflePoolRef.current = [];
        shufflePoolKeyRef.current = "";
      }
      return next;
    });
  }

  function toggleLiked(track: TrackItem) {
    setLikedTrackIds((prev) =>
      prev.includes(track.id)
        ? prev.filter((id) => id !== track.id)
        : [...prev, track.id]
    );
  }

  function addToQueue(track: TrackItem) {
    setQueue((prev) => {
      if (prev.some((item) => item.id === track.id)) return prev;
      const next = [...prev, track];
      queueRef.current = next;
      return next;
    });
    setOpenTrackMenuId(null);
    setStatusNote(`Added "${track.title}" to the queue.`);
  }

  function addTrackToPlaylist(playlistId: string, track: TrackItem) {
    setPlaylists((prev) =>
      prev.map((playlist) =>
        playlist.id === playlistId
          ? {
              ...playlist,
              tracks: [
                ...(playlist.tracks || []).filter(
                  (item) => item.id !== track.id
                ),
                track,
              ],
            }
          : playlist
      )
    );
    setOpenTrackMenuId(null);
    setStatusNote(`Added "${track.title}" to the playlist.`);
  }

  function handleCreatePlaylist() {
    const cleanName = newPlaylistName.trim();
    if (!cleanName) return;
    const cleanQuery = (newPlaylistQuery.trim() || cleanName).trim();
    const newPl: LibraryPlaylist = {
      id: `pl-custom-${Date.now()}`,
      name: cleanName,
      subtitle: "Playlist • Your Library",
      query: cleanQuery,
      artwork:
        "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?w=240&q=80",
      accent: "from-emerald-900/70 to-zinc-900",
      tracks: [],
    };
    setPlaylists((prev) => [newPl, ...prev]);
    setNewPlaylistName("");
    setNewPlaylistQuery("");
    setIsCreatingPlaylist(false);
  }

  function moveQueueItem(index: number, direction: -1 | 1) {
    setQueue((prev) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  }

  function removeQueueItem(trackId: string) {
    setQueue((prev) => prev.filter((track) => track.id !== trackId));
  }

  function selectMood(mood: MoodOption) {
    const option = MOOD_OPTIONS.find((item) => item.id === mood);
    if (!option) return;
    setSelectedMood(mood);
    setMoodMenuOpen(false);
    setQuery(option.query);
    moodSearchPendingRef.current = true;
    setLoadingSearch(true);
    setStatusNote("");

    const controller = new AbortController();
    searchAbortRef.current?.abort();
    searchAbortRef.current = controller;
    recordSearchTerm(option.query);

    void Promise.allSettled(
      MOOD_QUERY_VARIANTS[mood].map((moodQuery) =>
        fetchSaavnCatalog(moodQuery, 20, controller.signal)
      )
    )
      .then((results) => {
        if (controller.signal.aborted) return;
        const merged = deduplicateTracks(
          results.flatMap((result) =>
            result.status === "fulfilled" ? result.value : []
          )
        );
        setSearchTracks(merged.slice(0, 50));
        if (merged.length === 0) {
          setStatusNote("No mood matches found. Try another mood.");
        }
      })
      .finally(() => {
        if (searchAbortRef.current === controller) {
          setLoadingSearch(false);
        }
      });
  }

  function handleSelectPlaylist(pl: LibraryPlaylist) {
    setActivePlaylistId(pl.id);
    setQuery(pl.query);
    void runSearch(pl.query, { saveHistory: true });
  }

  function handleSelectArtist(art: FollowedArtist) {
    setQuery(art.query);
    void runSearch(art.query, { saveHistory: true });
  }

  const totalDisplaySec =
    duration > 0 ? duration : currentTrack?.durationSec || 0;
  const progressPct =
    totalDisplaySec > 0
      ? Math.min(100, (currentTime / totalDisplaySec) * 100)
      : 0;

  const getScrubTimeFromClientX = useCallback(
    (clientX: number): number | null => {
      const bar = progressBarRef.current;
      if (!bar || totalDisplaySec <= 0) return null;

      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return null;

      const ratio = Math.min(
        1,
        Math.max(0, (clientX - rect.left) / rect.width)
      );
      return ratio * totalDisplaySec;
    },
    [totalDisplaySec]
  );

  const commitSeekTime = useCallback((nextTime: number) => {
    setCurrentTime(nextTime);
    seekCooldownRef.current = Date.now() + 400;

    const audio = audioRef.current;
    if (!audio) return;

    const clamped =
      Number.isFinite(audio.duration) && audio.duration > 0
        ? Math.min(nextTime, Math.max(0, audio.duration - 0.25))
        : nextTime;

    try {
      if (typeof audio.fastSeek === "function") {
        audio.fastSeek(clamped);
      } else {
        audio.currentTime = clamped;
      }
    } catch {
      audio.currentTime = clamped;
    }
  }, []);

  useEffect(() => {
    if (!isScrubbing) return;

    function handlePointerMove(e: PointerEvent) {
      const nextTime = getScrubTimeFromClientX(e.clientX);
      if (nextTime !== null) {
        setCurrentTime(nextTime);
      }
    }

    function handlePointerUp(e: PointerEvent) {
      const nextTime = getScrubTimeFromClientX(e.clientX);
      isScrubbingRef.current = false;
      setIsScrubbing(false);
      if (nextTime !== null) {
        commitSeekTime(nextTime);
      }
    }

    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [isScrubbing, getScrubTimeFromClientX, commitSeekTime]);

  function handleTimelinePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (totalDisplaySec <= 0) return;
    e.preventDefault();
    isScrubbingRef.current = true;
    setIsScrubbing(true);
    const nextTime = getScrubTimeFromClientX(e.clientX);
    if (nextTime !== null) {
      setCurrentTime(nextTime);
    }
  }

  const filteredPlaylists = useMemo(() => {
    const q = librarySearch.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.subtitle.toLowerCase().includes(q)
    );
  }, [playlists, librarySearch]);

  const filteredArtists = useMemo(() => {
    const q = librarySearch.trim().toLowerCase();
    if (!q) return artists;
    return artists.filter(
      (a) =>
        a.name.toLowerCase().includes(q) || a.tag.toLowerCase().includes(q)
    );
  }, [artists, librarySearch]);

  const renderShelfRow = (
    title: string,
    subtitle: string,
    items: TrackItem[],
    emptyText: string,
    onRefresh?: () => void
  ) => {
    const list = filterByLanguage(items);
    return (
      <section className="rounded-2xl bg-[#121212] border border-zinc-800/70 p-4">
        <div className="flex items-baseline justify-between gap-2 mb-3">
          <div>
            <h2 className="text-sm font-bold tracking-wider uppercase text-white">
              {title}
            </h2>
            <p className="text-[11px] text-zinc-400">{subtitle}</p>
          </div>
          <div className="flex items-center gap-2">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
              >
                Refresh Vibe
              </button>
            )}
            <span
              suppressHydrationWarning
              className="text-[11px] text-zinc-500 tabular-nums"
            >
              {mounted ? list.length : 0}{" "}
              {mounted && list.length === 1 ? "song" : "songs"}
            </span>
          </div>
        </div>

        {loadingShelves && list.length === 0 ? (
          <div className="py-6 text-xs text-zinc-400">
            Loading from JioSaavn...
          </div>
        ) : list.length === 0 ? (
          <div className="py-5 text-xs text-zinc-500">{emptyText}</div>
        ) : (
          <div className="space-y-1.5">
            {list.slice(0, 6).map((track, idx) => {
              const active = currentTrack?.id === track.id;
              return (
                <div
                  key={`${title}-${track.id}-${idx}`}
                  className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 border transition ${
                    active
                      ? "bg-emerald-950/30 border-emerald-500/50"
                      : "bg-zinc-900/60 border-transparent hover:bg-zinc-800/70"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {track.artwork && track.artwork.startsWith("http") ? (
                      <button
                        type="button"
                        onClick={() =>
                          void handlePlay(track, { fromUserClick: true })
                        }
                        aria-label={`Play ${track.title}`}
                        title={`Play ${track.title}`}
                        className="rounded-md cursor-pointer shrink-0 transition hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                      >
                        <Image
                          key={`shelf-${title}-${track.id}-${idx}-${track.artwork}`}
                          src={track.artwork}
                          alt={track.title}
                          width={40}
                          height={40}
                          unoptimized
                          className="w-10 h-10 rounded-md object-cover bg-zinc-800"
                        />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          void handlePlay(track, { fromUserClick: true })
                        }
                        aria-label={`Play ${track.title}`}
                        className="w-10 h-10 rounded-md bg-zinc-800 shrink-0 cursor-pointer hover:bg-zinc-700"
                      />
                    )}
                    <div className="min-w-0">
                      <p
                        className={`text-xs font-semibold truncate ${
                          active ? "text-emerald-400" : "text-zinc-100"
                        }`}
                      >
                        {track.title}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {track.artist}
                        {track.language ? ` • ${track.language}` : ""}
                      </p>
                    </div>
                    <MoodTag mood={track.mood} />
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-[11px] text-zinc-500 tabular-nums hidden sm:inline">
                      {track.durationSec ? formatTime(track.durationSec) : "--:--"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void handlePlay(track, { fromUserClick: true })
                      }
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                        active && isPlaying
                          ? "bg-emerald-500 text-zinc-950"
                          : "bg-zinc-800 hover:bg-zinc-700 text-zinc-100"
                      }`}
                    >
                      {active && isPlaying ? "Playing" : "Play"}
                    </button>
                    <TrackActions
                      track={track}
                      isLiked={likedTrackIds.includes(track.id)}
                      playlists={playlists}
                      open={openTrackMenuId === track.id}
                      onToggle={() =>
                        setOpenTrackMenuId((prev) =>
                          prev === track.id ? null : track.id
                        )
                      }
                      onLike={() => toggleLiked(track)}
                      onQueue={() => addToQueue(track)}
                      onAddToPlaylist={(playlistId) =>
                        addTrackToPlaylist(playlistId, track)
                      }
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  };

  const syncedLines = currentTrack?.syncedLyrics || [];
  const hasSyncedLines = syncedLines.length > 0;

  return (
    <div className="min-h-screen bg-black text-zinc-100 flex flex-col relative pb-24 overflow-x-clip">
      {showIntro && (
        <div
          className={`fixed inset-0 z-60 bg-black flex flex-col items-center justify-center select-none transition-opacity duration-700 ease-in ${
            receding ? "opacity-0 pointer-events-none" : "opacity-100"
          }`}
          aria-hidden="true"
        >
          <Image
            src="/cynth-logo.png"
            alt="Cynth"
            width={640}
            height={640}
            unoptimized
            priority
            className={`w-64 sm:w-120 h-auto transition-all duration-700 ease-in ${
              receding
                ? "scale-75 opacity-0"
                : "scale-100 opacity-100"
            }`}
          />
          <button
            type="button"
            onClick={() => setShowIntro(false)}
            className="mt-8 text-[11px] uppercase tracking-widest text-zinc-400 hover:text-white cursor-pointer"
          >
            Skip
          </button>
        </div>
      )}

      <div
        className={`flex-1 flex flex-col transition-all duration-700 ease-out ${
          showIntro && !receding
            ? "scale-105 opacity-0 pointer-events-none"
            : "scale-100 opacity-100"
        }`}
      >
        <header className="h-14 px-4 flex items-center justify-between gap-3 bg-black sticky top-0 z-30">
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setActivePlaylistId(null);
              }}
              title="Home"
              className="h-9 w-28 rounded-lg bg-zinc-900 hover:bg-zinc-800 flex items-center justify-center cursor-pointer overflow-hidden"
            >
              <Image
                src="/cynth-logo.png"
                alt="Cynth home"
                width={112}
                height={112}
                unoptimized
                className="w-24 h-8 object-contain"
              />
            </button>
            <span className="text-sm font-black uppercase tracking-[0.18em] text-white hidden sm:inline">
              CYNTH
            </span>
          </div>

          <div className="flex-1 max-w-xl flex items-center gap-2">
            <div ref={searchControlRef} className="relative flex-1">
              <button
                type="button"
                onClick={() => setMoodMenuOpen((prev) => !prev)}
                aria-expanded={moodMenuOpen}
                title="AI mood recommender"
                className={`absolute left-2 top-1/2 z-10 -translate-y-1/2 rounded-full px-2 py-1 text-[10px] font-semibold cursor-pointer ${
                  selectedMood
                    ? "bg-emerald-500 text-zinc-950"
                    : "bg-zinc-800 text-emerald-300 hover:bg-zinc-700"
                }`}
              >
                {selectedMood ? selectedMood : "Mood"}
              </button>
              {selectedMood && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMood(null);
                    setQuery("");
                    setSearchTracks([]);
                  }}
                  aria-label={`Remove ${selectedMood} mood`}
                  className="absolute left-[5.4rem] top-1/2 z-20 -translate-y-1/2 rounded-full bg-emerald-950 px-1.5 py-0.5 text-[10px] text-emerald-200 hover:text-white"
                >
                  ×
                </button>
              )}
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setSelectedMood(null);
                  setQuery(e.target.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && query.trim()) {
                    void runSearch(query, { saveHistory: true });
                  }
                }}
                placeholder="What do you want to play?"
                className={`w-full h-10 rounded-full bg-[#1f1f1f] hover:bg-[#262626] focus:bg-[#262626] border border-transparent focus:border-zinc-500 pr-8 text-xs sm:text-sm text-white placeholder:text-zinc-400 focus:outline-none transition ${
                  selectedMood ? "pl-28" : "pl-16"
                }`}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setActivePlaylistId(null);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-white text-xs cursor-pointer"
                >
                  ✕
                </button>
              )}

              {moodMenuOpen && (
                <div className="absolute left-0 top-[calc(100%+0.5rem)] z-110 w-64 rounded-xl border border-zinc-700 bg-zinc-950 p-2 shadow-2xl">
                  <p className="px-2 pb-2 text-[10px] uppercase tracking-wider text-zinc-500">
                    AI mood recommender
                  </p>
                  {MOOD_OPTIONS.map((mood) => (
                    <button
                      key={mood.id}
                      type="button"
                      onClick={() => selectMood(mood.id)}
                      className={`w-full rounded-lg px-3 py-2 text-left text-xs transition ${
                        selectedMood === mood.id
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "text-zinc-200 hover:bg-zinc-800"
                      }`}
                    >
                      {mood.label}
                    </button>
                  ))}
                </div>
              )}

              {query.trim() && (
                <section
                  ref={searchPopoverRef}
                  className="fixed left-1/2 top-14 z-100 w-[min(44rem,calc(100vw-1rem))] -translate-x-1/2 rounded-2xl border border-zinc-700 bg-[#181818] p-4 shadow-2xl shadow-black/70"
                >
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-sm font-bold text-white">
                      Search Results for &ldquo;{query.trim()}&rdquo;
                    </h2>
                    <span className="text-xs text-zinc-400 tabular-nums">
                      {loadingSearch
                        ? "Searching..."
                        : `${visibleSearchTracks.length} tracks`}
                    </span>
                  </div>

                  {loadingSearch ? (
                    <div className="py-6 text-xs text-zinc-400">
                      Searching JioSaavn catalog...
                    </div>
                  ) : visibleSearchTracks.length === 0 ? (
                    <div className="py-5 text-xs text-zinc-500">
                      No matching tracks found.
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-[min(70vh,32rem)] overflow-y-auto pr-1">
                      {visibleSearchTracks.map((track, index) => {
                        const active = currentTrack?.id === track.id;
                        return (
                          <div
                            key={`search-${track.id}-${index}`}
                            className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 border transition ${
                              active
                                ? "bg-emerald-950/30 border-emerald-500/50"
                                : "bg-zinc-900/60 border-transparent hover:bg-zinc-800/70"
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {track.artwork &&
                              track.artwork.startsWith("http") ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handlePlay(track, {
                                      fromUserClick: true,
                                    })
                                  }
                                  aria-label={`Play ${track.title}`}
                                  title={`Play ${track.title}`}
                                  className="rounded-md cursor-pointer shrink-0 transition hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                                >
                                  <Image
                                    key={`search-img-${track.id}-${index}-${track.artwork}`}
                                    src={track.artwork}
                                    alt={track.title}
                                    width={40}
                                    height={40}
                                    unoptimized
                                    className="w-10 h-10 rounded-md object-cover bg-zinc-800"
                                  />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handlePlay(track, {
                                      fromUserClick: true,
                                    })
                                  }
                                  aria-label={`Play ${track.title}`}
                                  className="w-10 h-10 rounded-md bg-zinc-800 shrink-0 cursor-pointer hover:bg-zinc-700"
                                />
                              )}
                              <div className="min-w-0">
                                <p
                                  className={`text-xs font-semibold truncate ${
                                    active
                                      ? "text-emerald-400"
                                      : "text-zinc-100"
                                  }`}
                                >
                                  {track.title}
                                </p>
                                <p className="text-[11px] text-zinc-400 truncate">
                                  {track.artist}
                                  {track.album ? ` • ${track.album}` : ""}
                                </p>
                              </div>
                              <MoodTag mood={track.mood} />
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="text-[11px] text-zinc-500 tabular-nums">
                                {track.durationSec
                                  ? formatTime(track.durationSec)
                                  : "--:--"}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  void handlePlay(track, {
                                    fromUserClick: true,
                                  })
                                }
                                className={`px-3 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                                  active && isPlaying
                                    ? "bg-emerald-500 text-zinc-950"
                                    : "bg-zinc-800 hover:bg-zinc-700 text-zinc-100"
                                }`}
                              >
                                {active && isPlaying ? "Playing" : "Play"}
                              </button>
                              <TrackActions
                                track={track}
                                isLiked={likedTrackIds.includes(track.id)}
                                playlists={playlists}
                                open={openTrackMenuId === track.id}
                                onToggle={() =>
                                  setOpenTrackMenuId((prev) =>
                                    prev === track.id ? null : track.id
                                  )
                                }
                                onLike={() => toggleLiked(track)}
                                onQueue={() => addToQueue(track)}
                                onAddToPlaylist={(playlistId) =>
                                  addTrackToPlaylist(playlistId, track)
                                }
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] px-2.5 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-emerald-400 hidden md:inline-flex">
              JioSaavn • 3000
            </span>
            <div className="w-8 h-8 rounded-full bg-emerald-600 text-zinc-950 font-bold text-xs flex items-center justify-center">
              U
            </div>
          </div>
        </header>

        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-2.5 px-2.5 pb-6">
          <aside className="lg:col-span-3 rounded-2xl bg-[#121212] border border-zinc-800/70 p-3.5 flex flex-col gap-3 lg:h-[calc(100vh-8rem)] lg:sticky lg:top-16 overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white">Your Library</h2>
              <button
                type="button"
                onClick={() => setIsCreatingPlaylist((prev) => !prev)}
                className="text-xs px-2.5 py-1 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium cursor-pointer"
              >
                {isCreatingPlaylist ? "Cancel" : "+ Create"}
              </button>
            </div>

            {isCreatingPlaylist && (
              <div className="rounded-xl border border-emerald-700/40 bg-zinc-900 p-3 space-y-2">
                <input
                  type="text"
                  value={newPlaylistName}
                  onChange={(event) => setNewPlaylistName(event.target.value)}
                  placeholder="Playlist name"
                  autoFocus
                  className="w-full rounded-lg border border-zinc-700 bg-black/40 px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                />
                <input
                  type="text"
                  value={newPlaylistQuery}
                  onChange={(event) => setNewPlaylistQuery(event.target.value)}
                  placeholder="Search query or vibe"
                  className="w-full rounded-lg border border-zinc-700 bg-black/40 px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") handleCreatePlaylist();
                  }}
                />
                <button
                  type="button"
                  onClick={handleCreatePlaylist}
                  disabled={!newPlaylistName.trim()}
                  className="w-full rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Create playlist
                </button>
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setLibraryTab("playlists")}
                className={`text-xs px-3 py-1 rounded-full font-medium cursor-pointer transition ${
                  libraryTab === "playlists"
                    ? "bg-white text-black"
                    : "bg-zinc-800/90 text-zinc-300 hover:bg-zinc-700"
                }`}
              >
                Playlists
              </button>
              <button
                type="button"
                onClick={() => setLibraryTab("artists")}
                className={`text-xs px-3 py-1 rounded-full font-medium cursor-pointer transition ${
                  libraryTab === "artists"
                    ? "bg-white text-black"
                    : "bg-zinc-800/90 text-zinc-300 hover:bg-zinc-700"
                }`}
              >
                Artists
              </button>
            </div>

            <input
              type="text"
              value={librarySearch}
              onChange={(e) => setLibrarySearch(e.target.value)}
              placeholder={
                libraryTab === "playlists"
                  ? "Search in Playlists..."
                  : "Search in Artists..."
              }
              className="h-8 rounded-lg bg-zinc-900 border border-zinc-800 px-3 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
            />

            {libraryTab === "playlists" ? (
              filteredPlaylists.length === 0 ? (
                <div className="py-8 px-3 text-center rounded-xl bg-zinc-900/50 border border-zinc-800/60">
                  <p className="text-xs font-medium text-zinc-300">
                    No playlists in your library yet
                  </p>
                  <p className="text-[11px] text-zinc-500 mt-1">
                    Click + Create to add your own playlists.
                  </p>
                </div>
              ) : (
                <div className="space-y-1">
                  {filteredPlaylists.map((pl) => {
                    const isSelected = activePlaylistId === pl.id;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => handleSelectPlaylist(pl)}
                        className={`w-full text-left flex items-center gap-3 p-2 rounded-xl transition cursor-pointer ${
                          isSelected
                            ? "bg-zinc-800 text-emerald-400"
                            : "hover:bg-zinc-800/60 text-zinc-100"
                        }`}
                      >
                        <Image
                          src={pl.artwork}
                          alt={pl.name}
                          width={44}
                          height={44}
                          unoptimized
                          className="w-11 h-11 rounded-md object-cover shrink-0 bg-zinc-800"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{pl.name}</p>
                          <p className="text-[11px] text-zinc-400 truncate">
                            {pl.subtitle}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )
            ) : filteredArtists.length === 0 ? (
              <div className="py-8 px-3 text-center rounded-xl bg-zinc-900/50 border border-zinc-800/60">
                <p className="text-xs font-medium text-zinc-300">
                  No artists saved yet
                </p>
                <p className="text-[11px] text-zinc-500 mt-1">
                  Search for an artist or create a playlist to build your library.
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {filteredArtists.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => handleSelectArtist(art)}
                    className="w-full text-left flex items-center gap-3 p-2 rounded-xl hover:bg-zinc-800/60 transition cursor-pointer"
                  >
                    <Image
                      src={art.artwork}
                      alt={art.name}
                      width={44}
                      height={44}
                      unoptimized
                      className="w-11 h-11 rounded-full object-cover shrink-0 bg-zinc-800"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-zinc-100 truncate">
                        {art.name}
                      </p>
                      <p className="text-[11px] text-zinc-400 truncate">
                        {art.tag}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </aside>

          <main className="lg:col-span-6 rounded-2xl bg-linear-to-b from-[#1e1e1e] via-[#121212] to-[#121212] border border-zinc-800/70 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(["All", "Music", "Podcasts", "Audiobooks"] as MediaTab[]).map(
                  (tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setMediaTab(tab)}
                      className={`text-xs px-3 py-1 rounded-full font-medium cursor-pointer transition ${
                        mediaTab === tab
                          ? "bg-white text-black"
                          : "bg-zinc-800/90 text-zinc-200 hover:bg-zinc-700"
                      }`}
                    >
                      {tab}
                    </button>
                  )
                )}
              </div>

              <div className="flex items-center gap-1">
                {(
                  [
                    ["all", "All Lang"],
                    ["punjabi", "Punjabi"],
                    ["hindi", "Hindi"],
                    ["english", "English"],
                  ] as Array<[LanguageFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setLangFilter(key)}
                    className={`text-[11px] px-2.5 py-0.5 rounded-full border cursor-pointer transition ${
                      langFilter === key
                        ? "bg-emerald-500/20 border-emerald-500/60 text-emerald-300"
                        : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {playlists.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {playlists.slice(0, 8).map((item) => (
                  <button
                    key={`grid-${item.id}`}
                    type="button"
                    onClick={() => handleSelectPlaylist(item)}
                    className="flex items-center gap-2.5 rounded-lg bg-zinc-800/70 hover:bg-zinc-700/80 overflow-hidden pr-2 text-left transition cursor-pointer"
                  >
                    <Image
                      src={item.artwork}
                      alt={item.name}
                      width={42}
                      height={42}
                      unoptimized
                      className="w-11 h-11 object-cover shrink-0"
                    />
                    <span className="text-xs font-semibold text-white truncate">
                      {item.name}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {statusNote && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-950/30 px-4 py-2.5 text-xs text-amber-300">
                {statusNote}
              </div>
            )}

            <div className="space-y-4">
              {renderShelfRow(
                "LATEST",
                "Fresh releases from JioSaavn",
                latestTracks,
                "No latest tracks available right now."
              )}
              {renderShelfRow(
                "TRENDING",
                "Popular right now on JioSaavn",
                trendingTracks,
                "No trending tracks available right now."
              )}
              {renderShelfRow(
                "RECENTS",
                "Only tracks you have played in Cynth",
                recentTracks,
                "Play any track to build your Recents history."
              )}
              {renderShelfRow(
                "RECOMMEND",
                "Picked from JioSaavn for your listening",
                recommendTracks,
                "No recommendations available right now."
              )}
              {renderShelfRow(
                "VIBE MATCHING",
                searchHistory.length > 0
                  ? `Tailored from your search history (${searchHistory
                      .slice(0, 3)
                      .join(", ")})`
                  : "Search songs or artists to build your taste profile",
                vibeTracks,
                "Search a song or artist to generate your taste vibe.",
                () => setVibeTick((prev) => prev + 1)
              )}
            </div>
          </main>

          <aside className="lg:col-span-3 rounded-2xl bg-[#121212] border border-zinc-800/70 p-4 flex flex-col gap-4 lg:h-[calc(100vh-8rem)] lg:sticky lg:top-16 overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white truncate">
                {currentTrack?.album || "Now Playing"}
              </h2>
              <button
                type="button"
                onClick={() => setShowLyrics((prev) => !prev)}
                className="text-[11px] text-zinc-400 hover:text-white cursor-pointer"
              >
                {showLyrics ? "Hide Lyrics" : "Lyrics"}
              </button>
            </div>

            {currentTrack ? (
              <>
                <div className="rounded-xl overflow-hidden bg-zinc-900 border border-zinc-800 aspect-square relative shrink-0">
                  {currentTrack.artwork && currentTrack.artwork.startsWith("http") ? (
                    <Image
                      key={`${currentTrack.id}-${currentTrack.artwork}`}
                      src={currentTrack.artwork}
                      alt={currentTrack.title}
                      fill
                      unoptimized
                      className="object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-zinc-600 text-xs">
                      No Artwork
                    </div>
                  )}
                </div>

                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-white truncate">
                      {currentTrack.title}
                    </h3>
                    <p className="text-xs text-zinc-400 truncate mt-0.5">
                      {currentTrack.artist}
                    </p>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shrink-0">
                    {currentTrack.isFullTrack ? "Full Track" : "Preview"}
                  </span>
                </div>

                {showLyrics && (
                  <div className="rounded-xl bg-linear-to-b from-rose-950/75 to-zinc-900/95 border border-rose-900/40 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-white">Lyrics</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-black/40 text-rose-200/80">
                          {hasSyncedLines ? "Synced" : "Plain"}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        {hasSyncedLines && (
                          <>
                            <button
                              type="button"
                              onClick={() => adjustLyricOffset(-0.5)}
                              title="Shift lyrics earlier by 0.5s"
                              className="text-[10px] px-1.5 py-0.5 rounded bg-black/40 hover:bg-black/60 text-rose-200 cursor-pointer"
                            >
                              -0.5s
                            </button>
                            <button
                              type="button"
                              onClick={() => adjustLyricOffset(0.5)}
                              title="Shift lyrics later by 0.5s"
                              className="text-[10px] px-1.5 py-0.5 rounded bg-black/40 hover:bg-black/60 text-rose-200 cursor-pointer"
                            >
                              +0.5s
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => setCyronMode((prev) => !prev)}
                          aria-pressed={cyronMode}
                          title="Cyron kinetic lyrics"
                          className={`text-[11px] px-2.5 py-0.5 rounded-full border transition cursor-pointer ${
                            cyronMode
                              ? "bg-rose-500 text-white border-rose-300 font-semibold shadow-sm"
                              : "bg-black/40 hover:bg-black/60 text-rose-100 border-white/10"
                          }`}
                        >
                          Cyron
                        </button>
                        <button
                          type="button"
                          onClick={() => setLyricsExpanded((prev) => !prev)}
                          className="text-[11px] px-2.5 py-0.5 rounded-full bg-black/40 hover:bg-black/60 text-rose-100 border border-white/10 transition cursor-pointer"
                        >
                          {lyricsExpanded ? "Show less" : "Show more"}
                        </button>
                      </div>
                    </div>

                    {hasSyncedLines ? (
                      cyronMode ? (
                        <CyronLyricStage
                          line={syncedLines[activeLyricIndex]}
                          previousLine={
                            activeLyricIndex > 0
                              ? syncedLines[activeLyricIndex - 1]
                              : undefined
                          }
                          lineIndex={activeLyricIndex}
                          activeRef={activeLyricRef}
                          onSeek={commitSeekTime}
                          expanded={lyricsExpanded}
                        />
                      ) : (
                        <div
                          ref={lyricsContainerRef}
                          className={`overflow-y-auto pr-1 space-y-2 transition-all duration-300 ${
                            lyricsExpanded ? "max-h-96" : "max-h-44"
                          }`}
                        >
                          {syncedLines.map((line, idx) => {
                            const isActive = idx === activeLyricIndex;
                            const isPast =
                              activeLyricIndex > -1 && idx < activeLyricIndex;

                            return (
                              <div
                                key={`${line.timeSec}-${idx}`}
                                ref={isActive ? activeLyricRef : undefined}
                                onClick={() => commitSeekTime(line.timeSec)}
                                title={`Jump to ${formatTime(line.timeSec)}`}
                                className={`text-xs leading-snug transition-colors duration-150 cursor-pointer ${
                                  isActive
                                    ? "text-white font-bold text-sm"
                                    : isPast
                                    ? "text-rose-200/50 hover:text-rose-100/80"
                                    : "text-rose-200/75 hover:text-rose-100"
                                }`}
                              >
                                {line.text}
                              </div>
                            );
                          })}
                        </div>
                      )
                    ) : (
                      <p
                        className={`text-xs leading-relaxed text-rose-100/90 whitespace-pre-line overflow-y-auto pr-1 transition-all duration-300 ${
                          lyricsExpanded ? "max-h-96" : "max-h-40"
                        }`}
                      >
                        {currentTrack.plainLyrics ||
                          `Syncing lyrics for "${currentTrack.title}"... Search "${currentTrack.title} ${currentTrack.artist} lyrics" on Google for full verses.`}
                      </p>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center text-center py-10 px-3 rounded-xl bg-zinc-900/50 border border-zinc-800/60">
                <p className="text-xs font-semibold text-zinc-300">
                  No song playing yet
                </p>
                <p className="text-[11px] text-zinc-500 mt-1">
                  Pick any song from Latest, Trending, Recents, or Search to view
                  artwork and synced lyrics here.
                </p>
              </div>
            )}
          </aside>
        </div>
      </div>

      {queueOpen && (
        <aside className="fixed bottom-24 right-3 z-80 w-[min(26rem,calc(100vw-1.5rem))] rounded-2xl border border-zinc-700 bg-[#151515] p-4 shadow-2xl shadow-black/80">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white">Queue</h2>
              <p className="text-[10px] text-zinc-500">
                {queue.length} {queue.length === 1 ? "song" : "songs"}
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setQueueEditing((prev) => !prev)}
                aria-pressed={queueEditing}
                className={`rounded-full px-2.5 py-1 text-[11px] cursor-pointer ${
                  queueEditing
                    ? "bg-emerald-500 text-zinc-950"
                    : "bg-zinc-800 text-zinc-200"
                }`}
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => setQueueLoop((prev) => !prev)}
                aria-pressed={queueLoop}
                className={`rounded-full px-2.5 py-1 text-[11px] cursor-pointer ${
                  queueLoop
                    ? "bg-emerald-500 text-zinc-950"
                    : "bg-zinc-800 text-zinc-200"
                }`}
              >
                Loop
              </button>
              <button
                type="button"
                onClick={() => setQueueOpen(false)}
                aria-label="Close queue"
                className="rounded-full px-2 py-1 text-zinc-400 hover:text-white"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="mt-3 max-h-[55vh] space-y-1.5 overflow-y-auto pr-1">
            {queue.length === 0 ? (
              <p className="rounded-xl border border-zinc-800 bg-zinc-900/60 px-3 py-8 text-center text-xs text-zinc-500">
                Add songs from their ... menu.
              </p>
            ) : (
              queue.map((track, index) => (
                <div
                  key={`${track.id}-${index}`}
                  className={`flex items-center gap-2 rounded-xl border px-2 py-2 ${
                    currentTrack?.id === track.id
                      ? "border-emerald-500/50 bg-emerald-950/30"
                      : "border-transparent bg-zinc-900/70"
                  }`}
                >
                  <span className="w-5 text-center text-[10px] text-zinc-500">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-white">
                      {track.title}
                    </p>
                    <p className="truncate text-[10px] text-zinc-400">
                      {track.artist}
                    </p>
                  </div>
                  {queueEditing ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveQueueItem(index, -1)}
                        disabled={index === 0}
                        className="rounded bg-zinc-800 px-2 py-1 text-xs disabled:opacity-30"
                        aria-label={`Move ${track.title} up`}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        onClick={() => moveQueueItem(index, 1)}
                        disabled={index === queue.length - 1}
                        className="rounded bg-zinc-800 px-2 py-1 text-xs disabled:opacity-30"
                        aria-label={`Move ${track.title} down`}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => removeQueueItem(track.id)}
                        className="rounded bg-red-950/60 px-2 py-1 text-xs text-red-300"
                        aria-label={`Remove ${track.title}`}
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handlePlay(track)}
                      className="rounded-full bg-zinc-800 px-2 py-1 text-[10px] text-zinc-200"
                    >
                      Play
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </aside>
      )}

      <footer
        style={{ position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 50 }}
        className="fixed bottom-0 inset-x-0 z-50 bg-black/95 backdrop-blur-md border-t border-zinc-900 text-zinc-100"
      >
        <div className="px-4 py-2.5 grid grid-cols-1 md:grid-cols-12 items-center gap-3">
          <div className="md:col-span-3 flex items-center gap-3 min-w-0">
            {currentTrack?.artwork && currentTrack.artwork.startsWith("http") ? (
              <Image
                key={`footer-${currentTrack.id}-${currentTrack.artwork}`}
                src={currentTrack.artwork}
                alt={currentTrack.title}
                width={44}
                height={44}
                unoptimized
                className="w-11 h-11 rounded-md object-cover shrink-0 bg-zinc-800"
              />
            ) : (
              <div className="w-11 h-11 rounded-md bg-zinc-900 border border-zinc-800 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">
                {currentTrack ? currentTrack.title : "Nothing playing"}
              </p>
              <p className="text-[11px] text-zinc-400 truncate">
                {currentTrack ? currentTrack.artist : "Select a track"}
              </p>
            </div>
          </div>

          <div className="md:col-span-6 flex flex-col items-center justify-center gap-1.5">
            <div className="flex items-center gap-5">
              <button
                type="button"
                onClick={toggleShuffle}
                aria-pressed={shuffle}
                title="Smart genre shuffle"
                className={`text-sm px-2 py-1 rounded-full cursor-pointer transition ${
                  shuffle
                    ? "bg-emerald-500/20 text-emerald-400 ring-1 ring-inset ring-emerald-400/60 shadow-[0_0_10px_rgba(52,211,153,0.25)]"
                    : "text-zinc-500 hover:bg-zinc-800 hover:text-emerald-300"
                }`}
              >
                🔀
              </button>

              <button
                type="button"
                onClick={() => handleStepTrack("prev")}
                title="Previous"
                className="text-sm text-emerald-400/80 hover:text-emerald-300 cursor-pointer transition"
              >
                ⏮
              </button>

              <button
                type="button"
                onClick={togglePlayPause}
                aria-label={isPlaying ? "Pause" : "Play"}
                className="w-9 h-9 rounded-full bg-emerald-500 hover:bg-emerald-400 hover:scale-105 text-zinc-950 flex items-center justify-center text-xs font-bold transition cursor-pointer shadow-[0_0_14px_rgba(16,185,129,0.35)]"
              >
                {isPlaying ? "❚❚" : "▶"}
              </button>

              <button
                type="button"
                onClick={() => handleStepTrack("next")}
                title="Next"
                className="text-sm text-emerald-400/80 hover:text-emerald-300 cursor-pointer transition"
              >
                ⏭
              </button>

              <button
                type="button"
                onClick={() => setKeepPlaying((prev) => !prev)}
                aria-pressed={keepPlaying}
                title="Keep playing"
                className={`text-sm px-2 py-1 rounded-full cursor-pointer transition ${
                  keepPlaying
                    ? "bg-emerald-500/20 text-emerald-400 ring-1 ring-inset ring-emerald-400/60 shadow-[0_0_10px_rgba(52,211,153,0.25)]"
                    : "text-zinc-500 hover:bg-zinc-800 hover:text-emerald-300"
                }`}
              >
                🔁
              </button>
            </div>

            <div className="w-full max-w-xl flex items-center gap-2.5 text-[11px] text-zinc-400 tabular-nums">
              <span>{formatTime(currentTime)}</span>
              <div
                ref={progressBarRef}
                onPointerDown={handleTimelinePointerDown}
                role="slider"
                aria-label="Drag song timeline"
                aria-valuemin={0}
                aria-valuemax={Math.round(totalDisplaySec)}
                aria-valuenow={Math.round(currentTime)}
                tabIndex={0}
                className={`flex-1 bg-zinc-800 rounded-full overflow-hidden select-none touch-none cursor-ew-resize ${
                  isScrubbing ? "h-2" : "h-1 hover:h-1.5"
                }`}
              >
                <div
                  className="h-full bg-emerald-400 rounded-full"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <span>{formatTime(totalDisplaySec)}</span>
            </div>
          </div>

          <div className="md:col-span-3 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={() => setQueueOpen((prev) => !prev)}
              aria-pressed={queueOpen}
              title="Queue"
              className={`text-sm px-2 py-1 rounded-full cursor-pointer transition ${
                queueOpen
                  ? "bg-emerald-500/20 text-emerald-400 ring-1 ring-inset ring-emerald-400/60"
                  : "text-zinc-500 hover:bg-zinc-800 hover:text-emerald-300"
              }`}
            >
              Queue
            </button>

            <button
              type="button"
              onClick={() => setShowLyrics((prev) => !prev)}
              title="Toggle Lyrics panel"
              aria-pressed={showLyrics}
              className={`text-sm px-2 py-1 rounded-full cursor-pointer transition ${
                showLyrics
                  ? "bg-emerald-500/20 text-emerald-400 ring-1 ring-inset ring-emerald-400/60"
                  : "text-zinc-500 hover:bg-zinc-800 hover:text-emerald-300"
              }`}
            >
              🎤
            </button>

            <button
              type="button"
              onClick={() => setIsMuted((prev) => !prev)}
              aria-label={isMuted || volume === 0 ? "Unmute" : "Mute"}
              className="text-sm text-emerald-400 hover:text-emerald-300 cursor-pointer transition"
            >
              {isMuted || volume === 0 ? "🔇" : "🔊"}
            </button>

            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={(e) => {
                const nextVol = Number(e.target.value);
                setVolume(nextVol);
                if (nextVol > 0) setIsMuted(false);
              }}
              aria-label="Volume"
              className="w-24 accent-emerald-400 cursor-pointer"
            />
          </div>
        </div>
      </footer>

      <audio
        ref={audioRef}
        onTimeUpdate={() => {
          if (
            !isScrubbingRef.current &&
            Date.now() > seekCooldownRef.current &&
            audioRef.current
          ) {
            const nextTime = audioRef.current.currentTime || 0;
            setCurrentTime(nextTime);
          }
        }}
        onSeeked={() => {
          if (audioRef.current) {
            const nextTime = audioRef.current.currentTime || 0;
            setCurrentTime(nextTime);
          }
        }}
        onLoadedMetadata={() => {
          if (
            audioRef.current &&
            Number.isFinite(audioRef.current.duration) &&
            audioRef.current.duration > 0
          ) {
            setDuration(audioRef.current.duration);
          }
        }}
        onError={() => {
          setIsPlaying(false);
          setStatusNote(
            "Audio stream failed to decode or load. Check jiosaavn-api logs on port 3000."
          );
        }}
        onEnded={() => {
          void handleTrackEnded();
        }}
      />
    </div>
  );
}