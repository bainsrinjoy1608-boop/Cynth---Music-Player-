import { NextResponse } from "next/server";

const JIOSAAVN_HOST = "www.jiosaavn.com";

function decodeHtmlEntities(value) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, code) =>
      String.fromCodePoint(Number(code))
    )
    .replace(/&#x([\da-f]+);/gi, (_, code) =>
      String.fromCodePoint(parseInt(code, 16))
    );
}

function extractLyrics(html) {
  const poweredByIndex = html.indexOf("Lyrics powered by JioSaavn");
  const poweredParagraphStart =
    poweredByIndex >= 0 ? html.lastIndexOf("<p", poweredByIndex) : -1;
  const lyricsParagraphStart =
    poweredParagraphStart >= 0
      ? html.lastIndexOf("<p", poweredParagraphStart - 1)
      : -1;
  const lyricHtml =
    lyricsParagraphStart >= 0
      ? html.slice(lyricsParagraphStart, poweredByIndex)
      : html;

  const lyricSpans = Array.from(
    lyricHtml.matchAll(/<span[^>]*>([\s\S]*?)<\/span>/gi),
    (match) => match[1]
  );

  const lyrics = lyricSpans
    .map((fragment) =>
      decodeHtmlEntities(
        fragment
          .replace(/<br\s*\/?>/gi, "\n")
          .replace(/<[^>]+>/g, "")
      )
    )
    .filter((line) => line.trim().length > 0)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return lyrics || null;
}

function getLyricsUrl(rawUrl) {
  let url;

  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" || url.hostname !== JIOSAAVN_HOST) {
    return null;
  }

  const match = url.pathname.match(/^\/song\/([^/]+)\/([^/]+)$/);
  if (!match) return null;

  url.pathname = `/lyrics/${match[1]}-lyrics/${match[2]}`;
  url.search = "";
  url.hash = "";
  return url.toString();
}

export async function GET(request) {
  const rawUrl = new URL(request.url).searchParams.get("url");
  const lyricsUrl = rawUrl ? getLyricsUrl(rawUrl) : null;

  if (!lyricsUrl) {
    return NextResponse.json({ error: "Invalid JioSaavn URL" }, { status: 400 });
  }

  try {
    const response = await fetch(lyricsUrl, {
      cache: "no-store",
      headers: {
        Accept: "text/html",
        "User-Agent": "Cynth/1.0",
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: "JioSaavn lyrics request failed" },
        { status: response.status }
      );
    }

    const lyrics = extractLyrics(await response.text());
    if (!lyrics) {
      return NextResponse.json(
        { error: "Lyrics not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({ lyrics });
  } catch (error) {
    const isTimeout =
      error?.name === "TimeoutError" || error?.name === "AbortError";
    return NextResponse.json(
      {
        error: isTimeout
          ? "JioSaavn lyrics request timed out"
          : "JioSaavn lyrics request failed",
      },
      { status: isTimeout ? 504 : 502 }
    );
  }
}
