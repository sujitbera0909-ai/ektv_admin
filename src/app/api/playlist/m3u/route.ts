import { NextResponse } from 'next/server';
import { db } from '@/lib/firebase';
import { collection, getDocs, orderBy, query } from 'firebase/firestore';
import { Channel, Playlist } from '@/types';
import { parsePlaylistContent, generateM3UFromChannels } from '@/lib/playlist-parser';

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const remoteUrl = searchParams.get('url');
    const categoryFilter = searchParams.get('category');

    // 1. If remote URL provided (e.g. ?url=https://yashuu1.streamxlive.workers.dev/)
    // Directly fetch, parse JSON or M3U, and output standard M3U
    if (remoteUrl) {
      try {
        const fetchHeaders: Record<string, string> = {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          'Accept': 'application/json, text/plain, */*',
        };

        const res = await fetch(remoteUrl, {
          headers: fetchHeaders,
          cache: 'no-store',
          redirect: 'follow',
        });

        if (!res.ok) {
          throw new Error(`Remote source responded with status ${res.status}`);
        }

        const rawText = await res.text();
        const parsedChannels = parsePlaylistContent(rawText);

        const filteredChannels = categoryFilter 
          ? parsedChannels.filter(c => c.group?.toLowerCase() === categoryFilter.toLowerCase())
          : parsedChannels;

        const m3uContent = generateM3UFromChannels(filteredChannels);

        return new Response(m3uContent, {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'Content-Disposition': 'inline; filename="gramin_tv_feed.m3u"',
            'Access-Control-Allow-Origin': '*',
          },
        });
      } catch (fetchErr: any) {
        return NextResponse.json(
          { error: `Failed to fetch remote source: ${fetchErr.message}` },
          { status: 502 }
        );
      }
    }

    // 2. Otherwise: Build M3U from Database Channels & External Source Channels
    const channelsQuery = query(collection(db, 'channels'), orderBy('channelNumber', 'asc'));
    const snapshot = await getDocs(channelsQuery);

    let m3uContent = '#EXTM3U\n';

    // Output imported database channels
    snapshot.docs.forEach((docSnap) => {
      const channel = { id: docSnap.id, ...docSnap.data() } as Channel;

      if (categoryFilter && channel.category?.toLowerCase() !== categoryFilter.toLowerCase()) {
        return;
      }

      const source = channel.sources?.[0];
      if (!source || !source.url) return;

      const tvgId = channel.id || '';
      const tvgName = (channel.name || 'Channel').replace(/"/g, '');
      const tvgLogo = channel.logoUrl || channel.img || '';
      const groupTitle = (channel.category || 'General').replace(/"/g, '');
      const channelDisplayName = channel.name || 'Channel';
      const watermarkAttr = (source.watermarkEnabled ?? channel.watermarkEnabled) ? '1' : '0';

      // #EXTINF line
      m3uContent += `#EXTINF:-1 tvg-id="${tvgId}" tvg-name="${tvgName}" tvg-logo="${tvgLogo}" group-title="${groupTitle}" watermark="${watermarkAttr}",${channelDisplayName}\n`;

      // Extract Headers: Referer, Origin, User-Agent, Cookie
      const referer = source.referrer || source.headers?.Referer || source.headers?.referer;
      const origin = source.headers?.Origin || source.headers?.origin;
      const userAgent = source.userAgent || source.headers?.['User-Agent'] || source.headers?.['user-agent'];
      const cookie = source.headers?.Cookie || source.headers?.cookie;

      if (referer) {
        m3uContent += `#EXTVLCOPT:http-referrer=${referer}\n`;
      }
      if (userAgent) {
        m3uContent += `#EXTVLCOPT:http-user-agent=${userAgent}\n`;
      }
      if (cookie) {
        m3uContent += `#EXTVLCOPT:http-cookie=${cookie}\n`;
      }

      // Adaptive streaming flag
      const isDash = source.type === 'dash' || source.url.includes('.mpd') || source.mimeType?.includes('dash');
      const isTs = source.type === 'ts' || source.mimeType?.includes('mp2t') || /\.ts(\?|$|\|)/i.test(source.url);
      const isHls = source.type === 'hls' || source.url.includes('.m3u8') || source.mimeType?.includes('mpegurl');

      if (isDash || isHls || source.drm) {
        m3uContent += `#KODIPROP:inputstream=inputstream.adaptive\n`;
      }

      // Manifest & Stream Headers for tokenized / Akamai / JioTV streams
      const headerParts: string[] = [];
      if (referer) headerParts.push(`Referer=${referer}`);
      if (origin) headerParts.push(`Origin=${origin}`);
      if (userAgent) headerParts.push(`User-Agent=${userAgent}`);
      if (cookie) headerParts.push(`Cookie=${cookie}`);
      
      if (headerParts.length > 0) {
        const headerStr = headerParts.join('&');
        m3uContent += `#KODIPROP:inputstream.adaptive.manifest_headers="${headerStr}"\n`;
        m3uContent += `#KODIPROP:inputstream.adaptive.stream_headers="${headerStr}"\n`;
      }

      // #KODIPROP:mimetype
      const mimeType = source.mimeType || (isDash ? 'application/dash+xml' : (isTs ? 'video/mp2t' : 'application/x-mpegURL'));
      m3uContent += `#KODIPROP:mimetype=${mimeType}\n`;

      // DRM support (ClearKey / Widevine)
      if (source.drm) {
        const licenseType = source.drm.licenseType || (source.drm.kid && source.drm.key ? 'clearkey' : 'widevine');
        m3uContent += `#KODIPROP:inputstream.adaptive.license_type=${licenseType}\n`;

        if (source.drm.kid && source.drm.key) {
          m3uContent += `#KODIPROP:inputstream.adaptive.license_key=${source.drm.kid}:${source.drm.key}\n`;
        } else if (source.drm.licenseUrl) {
          m3uContent += `#KODIPROP:inputstream.adaptive.license_key=${source.drm.licenseUrl}\n`;
        }
      }

      // Stream URL
      m3uContent += `${source.url}\n`;
    });

    // Also include any active externalChannels from direct-linked playlists
    try {
      const playlistsSnap = await getDocs(collection(db, 'playlists'));
      playlistsSnap.docs.forEach((pDoc) => {
        const pData = pDoc.data() as Playlist;
        if (pData.syncStrategy === 'EXTERNAL' && Array.isArray(pData.externalChannels)) {
          pData.externalChannels.forEach((extCh) => {
            if (!extCh.url) return;
            if (categoryFilter && extCh.targetCategoryName?.toLowerCase() !== categoryFilter.toLowerCase()) return;

            const tvgId = extCh.id || '';
            const tvgName = (extCh.name || 'Channel').replace(/"/g, '');
            const tvgLogo = extCh.logo || '';
            const groupTitle = (extCh.targetCategoryName || extCh.group || 'General').replace(/"/g, '');
            const displayName = extCh.name || 'Channel';
            const extWatermarkAttr = extCh.watermarkEnabled ? '1' : '0';

            m3uContent += `#EXTINF:-1 tvg-id="${tvgId}" tvg-name="${tvgName}" tvg-logo="${tvgLogo}" group-title="${groupTitle}" watermark="${extWatermarkAttr}",${displayName}\n`;

            const referer = extCh.referrer || extCh.headers?.Referer || extCh.headers?.referer;
            const origin = extCh.headers?.Origin || extCh.headers?.origin;
            const userAgent = extCh.userAgent || extCh.headers?.['User-Agent'] || extCh.headers?.['user-agent'];
            const cookie = extCh.headers?.Cookie || extCh.headers?.cookie;

            if (referer) m3uContent += `#EXTVLCOPT:http-referrer=${referer}\n`;
            if (userAgent) m3uContent += `#EXTVLCOPT:http-user-agent=${userAgent}\n`;
            if (cookie) m3uContent += `#EXTVLCOPT:http-cookie=${cookie}\n`;

            const isDash = extCh.url.includes('.mpd');
            const isTs = /\.ts(\?|$|\|)/i.test(extCh.url);
            if (!isTs) {
              m3uContent += `#KODIPROP:inputstream=inputstream.adaptive\n`;
            }

            const headerParts: string[] = [];
            if (referer) headerParts.push(`Referer=${referer}`);
            if (origin) headerParts.push(`Origin=${origin}`);
            if (userAgent) headerParts.push(`User-Agent=${userAgent}`);
            if (cookie) headerParts.push(`Cookie=${cookie}`);
            
            if (headerParts.length > 0) {
              const headerStr = headerParts.join('&');
              m3uContent += `#KODIPROP:inputstream.adaptive.manifest_headers="${headerStr}"\n`;
              m3uContent += `#KODIPROP:inputstream.adaptive.stream_headers="${headerStr}"\n`;
            }

            m3uContent += `#KODIPROP:mimetype=${isDash ? 'application/dash+xml' : (isTs ? 'video/mp2t' : 'application/x-mpegURL')}\n`;

            if (extCh.drm) {
              const licenseType = extCh.drm.licenseType || (extCh.drm.kid && extCh.drm.key ? 'clearkey' : 'widevine');
              m3uContent += `#KODIPROP:inputstream.adaptive.license_type=${licenseType}\n`;
              if (extCh.drm.kid && extCh.drm.key) {
                m3uContent += `#KODIPROP:inputstream.adaptive.license_key=${extCh.drm.kid}:${extCh.drm.key}\n`;
              } else if (extCh.drm.licenseUrl) {
                m3uContent += `#KODIPROP:inputstream.adaptive.license_key=${extCh.drm.licenseUrl}\n`;
              }
            }

            m3uContent += `${extCh.url}\n`;
          });
        }
      });
    } catch {
      // non-fatal
    }

    return new Response(m3uContent, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'Content-Disposition': 'inline; filename="gramin_tv_playlist.m3u"',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || 'Failed to generate M3U playlist' },
      { status: 500 }
    );
  }
}
