import { NextResponse } from 'next/server';
import { parsePlaylistContent, generateM3UFromChannels } from '@/lib/playlist-parser';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const targetUrl = searchParams.get('url');

  if (!targetUrl) {
    return NextResponse.json({ error: 'URL is required' }, { status: 400 });
  }

  const referrer = searchParams.get('referrer') || searchParams.get('referer') || searchParams.get('http-referrer');
  const format = searchParams.get('format');

  try {
    const fetchHeaders: Record<string, string> = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'Accept': 'application/json, text/plain, application/vnd.apple.mpegurl, */*',
    };
    if (referrer) {
      fetchHeaders['Referer'] = referrer;
    }

    const response = await fetch(targetUrl, {
      headers: fetchHeaders,
      cache: 'no-store',
      redirect: 'follow',
    });

    if (!response.ok) {
      throw new Error(`Remote server responded with ${response.status} (${response.statusText})`);
    }

    const text = await response.text();
    const contentType = response.headers.get('content-type') || 'text/plain';

    // If caller specifically requested M3U format from a JSON source
    if (format === 'm3u') {
      const parsedChannels = parsePlaylistContent(text);
      const m3uOutput = generateM3UFromChannels(parsedChannels);
      return new Response(m3uOutput, {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
          'Content-Disposition': 'inline; filename="converted_playlist.m3u"',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    return new Response(text, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || 'Failed to fetch remote playlist' }, { status: 500 });
  }
}
