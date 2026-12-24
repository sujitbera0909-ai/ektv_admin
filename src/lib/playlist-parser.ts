/**
 * Universal Playlist Parser & Generator
 * Supports standard M3U / M3U8 formats and JSON playlist feeds (e.g. Cloudflare Workers, JioTV, OTT feeds)
 */

export interface ParsedChannel {
  name: string;
  logo: string;
  group: string;
  tvgId: string;
  url: string;
  type?: 'hls' | 'dash' | 'm3u8' | 'ts';
  mimeType?: string;
  user_agent?: string | null;
  referrer?: string | null;
  headers?: Record<string, string> | null;
  drm?: {
    licenseType?: string;
    licenseUrl?: string;
    kid?: string;
    key?: string;
  } | null;
}

/**
 * Parses raw playlist string (auto-detects JSON or M3U)
 */
export function parsePlaylistContent(content: string): ParsedChannel[] {
  if (!content || typeof content !== 'string') return [];

  // Strip UTF-8 BOM if present and trim whitespace
  const clean = content.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];

  // 1. Check if it's JSON
  if (clean.startsWith('[') || clean.startsWith('{')) {
    try {
      const parsedJson = JSON.parse(clean);
      return parseJsonPlaylist(parsedJson);
    } catch {
      // Fallback to M3U parser if JSON parse fails
    }
  }

  // 2. Parse as standard M3U
  return parseM3UPlaylist(clean);
}

/**
 * Parses JSON playlist format (like the Cloudflare Worker output or custom API arrays)
 */
export function parseJsonPlaylist(json: any): ParsedChannel[] {
  let items: any[] = [];

  if (Array.isArray(json)) {
    items = json;
  } else if (json && typeof json === 'object') {
    // Handle wrapped formats { channels: [...] }, { data: [...] }, { streams: [...] }
    items = json.channels || json.data || json.streams || json.list || json.result || json.items || [json];
  }

  if (!Array.isArray(items)) return [];

  const channels: ParsedChannel[] = [];

  items.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;

    // Stream URL
    const streamUrl = (item.url || item.streamUrl || item.stream_url || item.link || item.uri || "").trim();
    if (!streamUrl) return;

    // Name
    const name = (item.name || item.title || item.channelName || item.channel_name || `Channel ${item.id || index + 1}`).trim();

    // Logo
    const logo = (item.logo || item.logoUrl || item.logo_url || item.icon || item.image || item.poster || "").trim();

    // Group / Category
    const group = (item.category || item.group || item.genre || item.category_name || "General").trim();

    // TVG ID
    const tvgId = String(item.id || item.tvgId || item.tvg_id || item.channelId || index + 1).trim();

    // Headers & Token / Cookie
    const headers: Record<string, string> = {};
    if (item.headers && typeof item.headers === 'object') {
      Object.entries(item.headers).forEach(([k, v]) => {
        if (k && v && typeof v === 'string') headers[k.trim()] = v.trim();
      });
    }

    const cookieVal = item.cookie || item.Cookie || item.hdnea || item.__hdnea__;
    if (cookieVal && typeof cookieVal === 'string' && cookieVal.trim()) {
      headers['Cookie'] = cookieVal.trim();
    }

    const uaVal = item.userAgent || item.user_agent || item['User-Agent'] || item.ua;
    if (uaVal && typeof uaVal === 'string' && uaVal.trim()) {
      headers['User-Agent'] = uaVal.trim();
    }

    const refVal = item.referrer || item.referer || item.Referer;
    if (refVal && typeof refVal === 'string' && refVal.trim()) {
      headers['Referer'] = refVal.trim();
    }

    const originVal = item.origin || item.Origin;
    if (originVal && typeof originVal === 'string' && originVal.trim()) {
      headers['Origin'] = originVal.trim();
    }

    // DRM Handling (ClearKey / Widevine)
    let drm: ParsedChannel['drm'] = null;

    const kid = item.keyId || item.key_id || item.kid || (item.drm && (item.drm.keyId || item.drm.kid));
    const key = item.key || (item.drm && item.drm.key);

    if (key && kid) {
      drm = {
        kid: String(kid).trim(),
        key: String(key).trim(),
        licenseType: 'clearkey'
      };
    } else if (item.drm && typeof item.drm === 'object') {
      const d: any = {
        licenseType: item.drm.licenseType || (item.drm.keyId && item.drm.key ? 'clearkey' : 'widevine'),
      };
      if (item.drm.licenseUrl) d.licenseUrl = String(item.drm.licenseUrl).trim();
      if (item.drm.keyId || item.drm.kid) d.kid = String(item.drm.keyId || item.drm.kid).trim();
      if (item.drm.key) d.key = String(item.drm.key).trim();
      drm = d;
    } else if (item.license_key || item.licenseKey) {
      const lk = String(item.license_key || item.licenseKey).trim();
      if (lk.includes(':') && !lk.startsWith('http')) {
        const [kIdPart, keyPart] = lk.split(':');
        drm = {
          kid: (kIdPart || '').trim(),
          key: (keyPart || '').trim(),
          licenseType: 'clearkey'
        };
      } else {
        drm = {
          licenseUrl: lk,
          licenseType: item.license_type || item.licenseType || 'widevine'
        };
      }
    }

    // MIME type
    const isDash = streamUrl.toLowerCase().includes('.mpd');
    const mimeType = item.mimeType || item.mimetype || (isDash ? 'application/dash+xml' : 'application/x-mpegURL');

    channels.push({
      name,
      logo,
      group,
      tvgId,
      url: streamUrl,
      type: isDash ? 'dash' : 'hls',
      mimeType,
      user_agent: headers['User-Agent'] || null,
      referrer: headers['Referer'] || null,
      headers: Object.keys(headers).length > 0 ? headers : null,
      drm: drm || null
    });
  });

  return channels;
}

/**
 * Standard M3U parser with full support for #KODIPROP, #EXTVLCOPT, pipe parameters, and ClearKey
 */
export function parseM3UPlaylist(text: string): ParsedChannel[] {
  const lines = text.split('\n');
  const channels: ParsedChannel[] = [];
  let currentMeta: { name: string; logo: string; group: string; tvgId: string } | null = null;
  let currentLicense: string | null = null;
  let currentLicenseType: string | null = null;
  let currentUA: string | null = null;
  let currentHeaders: Record<string, string> = {};

  for (let line of lines) {
    line = line.trim();
    if (!line || line.startsWith('#EXTM3U')) continue;
    if (line.startsWith('##') || line.startsWith('#DATE')) continue;

    if (line.startsWith('#EXTINF')) {
      const nameMatch = line.split(',').pop()?.trim() || "Unknown Channel";
      const logoMatch = line.match(/tvg-logo="([^"]+)"/i);
      const groupMatch = line.match(/group-title="([^"]+)"/i);
      const idMatch = line.match(/tvg-id="([^"]+)"/i);
      
      currentMeta = {
        name: nameMatch,
        logo: logoMatch ? logoMatch[1] : "",
        group: groupMatch ? groupMatch[1] : "",
        tvgId: idMatch ? idMatch[1] : ""
      };
    } 
    else if (line.startsWith('#KODIPROP:inputstream.adaptive.license_type=')) {
      currentLicenseType = line.split('=').pop()?.trim().toLowerCase() || null;
    }
    else if (line.startsWith('#KODIPROP:inputstream.adaptive.license_key=')) {
      currentLicense = line.split('=').slice(1).join('=').trim() || null;
    }
    else if (line.startsWith('#KODIPROP:inputstream.adaptive.manifest_headers=')) {
      const rawHeaders = line.replace('#KODIPROP:inputstream.adaptive.manifest_headers=', '').trim().replace(/^["']|["']$/g, '');
      rawHeaders.split('&').forEach(pair => {
        const [hKey, ...hVal] = pair.split('=');
        if (hKey && hVal.length > 0) {
          currentHeaders[hKey.trim()] = hVal.join('=').trim();
        }
      });
    }
    else if (line.startsWith('#KODIPROP:inputstream.adaptive.stream_headers=')) {
      const rawHeaders = line.replace('#KODIPROP:inputstream.adaptive.stream_headers=', '').trim().replace(/^["']|["']$/g, '');
      rawHeaders.split('&').forEach(pair => {
        const [hKey, ...hVal] = pair.split('=');
        if (hKey && hVal.length > 0) {
          currentHeaders[hKey.trim()] = hVal.join('=').trim();
        }
      });
    }
    else if (line.startsWith('#KODIPROP:mimetype=')) {
      const mime = line.split('=').pop()?.trim().toLowerCase() || "";
      (currentHeaders as any)._mimeType = mime;
    }
    else if (line.startsWith('#EXTVLCOPT:http-user-agent=')) {
      currentUA = line.split('=').slice(1).join('=').trim() || null;
    }
    else if (line.startsWith('#EXTVLCOPT:http-referrer=') || line.startsWith('#EXTVLCOPT:http-referer=')) {
      const ref = line.split('=').slice(1).join('=').trim();
      currentHeaders['Referer'] = ref;
    }
    else if (line.startsWith('#EXTVLCOPT:http-cookie=')) {
      const cookie = line.split('=').slice(1).join('=').trim();
      currentHeaders['Cookie'] = cookie;
    }
    else if (line.startsWith('#EXTVLCOPT:http-origin=')) {
      const origin = line.split('=').slice(1).join('=').trim();
      currentHeaders['Origin'] = origin;
    }
    else if (line.startsWith('#EXTHTTP:')) {
      try {
        const jsonStr = line.replace('#EXTHTTP:', '').trim();
        const httpMeta = JSON.parse(jsonStr);
        if (httpMeta.cookie && typeof httpMeta.cookie === 'string') currentHeaders['Cookie'] = httpMeta.cookie;
        if (httpMeta.Cookie && typeof httpMeta.Cookie === 'string') currentHeaders['Cookie'] = httpMeta.Cookie;
        if (httpMeta.headers && typeof httpMeta.headers === 'object') {
          Object.entries(httpMeta.headers).forEach(([k, v]) => {
            if (k && v && typeof v === 'string') currentHeaders[k.trim()] = v.trim();
          });
        }
      } catch (e) {
        // ignore malformed EXTHTTP
      }
    }
    else if (line.startsWith('http://') || line.startsWith('https://')) {
      const meta = currentMeta || { name: line, logo: "", group: "", tvgId: "" };
      let streamUrl = line;
      let userAgent = currentUA;
      const headers = { ...currentHeaders };
      
      // Pipe headers support: url|User-Agent=...&Cookie=...&Referer=...
      if (line.includes('|')) {
        const parts = line.split('|');
        streamUrl = parts[0].trim();
        const pipedStr = parts.slice(1).join('&');
        const params = pipedStr.split('&');
        params.forEach(param => {
          const [k, ...vParts] = param.split('=');
          const key = k.toLowerCase().trim();
          const val = vParts.join('=').trim();
          if (key === 'user-agent' || key === 'ua' || key === 'http-user-agent') userAgent = val;
          if (key === 'cookie' || key === 'http-cookie') headers.Cookie = val;
          if (key === 'origin' || key === 'http-origin') headers.Origin = val;
          if (key === 'referer' || key === 'referrer' || key === 'http-referrer' || key === 'http-referer') headers.Referer = val;
        });
      }

      let drm: ParsedChannel['drm'] = null;
      if (currentLicense) {
        if (currentLicense.includes(':') && !currentLicense.startsWith('http')) {
          const [kid, key] = currentLicense.split(':');
          drm = { kid: (kid || '').trim(), key: (key || '').trim(), licenseType: currentLicenseType || 'clearkey' };
        } else {
          drm = { licenseUrl: currentLicense.trim(), licenseType: currentLicenseType || 'widevine' };
        }
      }

      const isDash = streamUrl.toLowerCase().includes('.mpd');
      const rawMime = (headers as any)._mimeType;
      delete (headers as any)._mimeType;
      const mimeType = rawMime || (isDash ? 'application/dash+xml' : 'application/x-mpegURL');
      const referrerVal = headers['Referer'] || headers['referrer'] || headers['http-referrer'];

      channels.push({
        ...meta,
        url: streamUrl,
        type: isDash ? 'dash' : 'hls',
        mimeType,
        user_agent: userAgent || null,
        referrer: referrerVal || null,
        headers: Object.keys(headers).length > 0 ? headers : null,
        drm: drm || null
      });
      
      currentMeta = null;
      currentLicense = null;
      currentLicenseType = null;
      currentUA = null;
      currentHeaders = {};
    }
  }

  return channels;
}

/**
 * Converts a list of channels into standard M3U playlist format
 */
export function generateM3UFromChannels(channels: ParsedChannel[]): string {
  let m3u = '#EXTM3U\n';

  channels.forEach((ch, idx) => {
    if (!ch.url) return;

    const tvgId = (ch.tvgId || String(idx + 1)).replace(/"/g, '');
    const tvgName = (ch.name || 'Channel').replace(/"/g, '');
    const tvgLogo = ch.logo || '';
    const groupTitle = (ch.group || 'General').replace(/"/g, '');
    const displayName = ch.name || 'Channel';

    m3u += `#EXTINF:-1 tvg-id="${tvgId}" tvg-name="${tvgName}" tvg-logo="${tvgLogo}" group-title="${groupTitle}",${displayName}\n`;

    const referer = ch.referrer || ch.headers?.Referer || ch.headers?.referer;
    const origin = ch.headers?.Origin || ch.headers?.origin;
    const userAgent = ch.user_agent || ch.headers?.['User-Agent'] || ch.headers?.['user-agent'];
    const cookie = ch.headers?.Cookie || ch.headers?.cookie;

    if (referer) {
      m3u += `#EXTVLCOPT:http-referrer=${referer}\n`;
    }
    if (userAgent) {
      m3u += `#EXTVLCOPT:http-user-agent=${userAgent}\n`;
    }
    if (cookie) {
      m3u += `#EXTVLCOPT:http-cookie=${cookie}\n`;
    }

    const isDash = ch.type === 'dash' || ch.url.includes('.mpd') || (ch.mimeType && ch.mimeType.includes('dash'));
    const isHls = ch.type === 'hls' || ch.url.includes('.m3u8') || (ch.mimeType && ch.mimeType.includes('mpegurl'));

    if (isDash || isHls || ch.drm) {
      m3u += `#KODIPROP:inputstream=inputstream.adaptive\n`;
    }

    // Manifest and stream headers
    const headerParts: string[] = [];
    if (referer) headerParts.push(`Referer=${referer}`);
    if (origin) headerParts.push(`Origin=${origin}`);
    if (userAgent) headerParts.push(`User-Agent=${userAgent}`);
    if (cookie) headerParts.push(`Cookie=${cookie}`);

    if (headerParts.length > 0) {
      const headerStr = headerParts.join('&');
      m3u += `#KODIPROP:inputstream.adaptive.manifest_headers="${headerStr}"\n`;
      m3u += `#KODIPROP:inputstream.adaptive.stream_headers="${headerStr}"\n`;
    }

    const mime = ch.mimeType || (isDash ? 'application/dash+xml' : 'application/x-mpegURL');
    m3u += `#KODIPROP:mimetype=${mime}\n`;

    // DRM ClearKey or Widevine
    if (ch.drm) {
      const licenseType = ch.drm.licenseType || (ch.drm.kid && ch.drm.key ? 'clearkey' : 'widevine');
      m3u += `#KODIPROP:inputstream.adaptive.license_type=${licenseType}\n`;

      if (ch.drm.kid && ch.drm.key) {
        m3u += `#KODIPROP:inputstream.adaptive.license_key=${ch.drm.kid}:${ch.drm.key}\n`;
      } else if (ch.drm.licenseUrl) {
        m3u += `#KODIPROP:inputstream.adaptive.license_key=${ch.drm.licenseUrl}\n`;
      }
    }

    m3u += `${ch.url}\n`;
  });

  return m3u;
}
