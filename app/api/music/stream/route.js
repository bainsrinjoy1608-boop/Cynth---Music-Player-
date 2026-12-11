import { NextResponse } from "next/server";

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const targetUrl = searchParams.get("url");

    if (!targetUrl) {
      return NextResponse.json({ error: "Missing url parameter" }, { status: 400 });
    }

    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      return NextResponse.json({ error: "Invalid url" }, { status: 400 });
    }

    if (!["http:", "https:"].includes(parsed.protocol)) {
      return NextResponse.json({ error: "Unsupported protocol" }, { status: 400 });
    }

    const reqHeaders = new Headers({
      "User-Agent": "Mozilla/5.0",
      Referer: "https://www.jiosaavn.com/",
    });

    const rangeHeader = request.headers.get("range");
    if (rangeHeader) {
      reqHeaders.set("Range", rangeHeader);
    }

    const upstream = await fetch(targetUrl, {
      headers: reqHeaders,
      cache: "no-store",
    });

    if (!upstream.ok || !upstream.body) {
      return NextResponse.json(
        { error: `Upstream audio failed (${upstream.status})` },
        { status: 502 }
      );
    }

    const headers = new Headers();
    headers.set("Content-Type", upstream.headers.get("content-type") || "audio/mpeg");
    headers.set("Accept-Ranges", upstream.headers.get("accept-ranges") || "bytes");
    headers.set("Cache-Control", "no-store");

    for (const key of ["content-length", "content-range"]) {
      const val = upstream.headers.get(key);
      if (val) headers.set(key, val);
    }

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Audio proxy error" },
      { status: 500 }
    );
  }
}