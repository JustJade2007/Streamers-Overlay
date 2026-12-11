'use strict';

const { EventEmitter } = require('events');

const YT_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Cookie: 'CONSENT=YES+cb'
};

const MAX_CONCURRENT_STREAMS = 4;

function runsToText(runsOrSimple) {
  if (!runsOrSimple) return '';
  if (typeof runsOrSimple === 'string') return runsOrSimple;
  if (typeof runsOrSimple.simpleText === 'string') return runsOrSimple.simpleText;
  if (typeof runsOrSimple.content === 'string') return runsOrSimple.content;
  if (!Array.isArray(runsOrSimple.runs)) return '';
  return runsOrSimple.runs
    .map((run) => {
      if (typeof run.text === 'string') return run.text;
      if (run.emoji?.shortcuts?.[0]) return run.emoji.shortcuts[0];
      if (run.emoji?.emojiId) return run.emoji.emojiId;
      return '';
    })
    .join('');
}

function runsToParts(runsOrSimple) {
  if (!runsOrSimple) return [];
  if (typeof runsOrSimple === 'string') return [{ type: 'text', text: runsOrSimple }];
  if (typeof runsOrSimple.simpleText === 'string') return [{ type: 'text', text: runsOrSimple.simpleText }];
  if (typeof runsOrSimple.content === 'string') return [{ type: 'text', text: runsOrSimple.content }];
  if (!Array.isArray(runsOrSimple.runs)) return [];

  const parts = [];
  for (const run of runsOrSimple.runs) {
    if (typeof run?.text === 'string') {
      if (run.text) parts.push({ type: 'text', text: run.text });
      continue;
    }
    const emoji = run?.emoji;
    if (!emoji) continue;
    const label = emoji.shortcuts?.[0] || emoji.emojiId || 'emote';
    const thumbs = Array.isArray(emoji.image?.thumbnails) ? emoji.image.thumbnails : [];
    const lastUrl = thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url : '';
    if (typeof lastUrl === 'string' && /^https:\/\//i.test(lastUrl)) {
      parts.push({ type: 'emote', name: label, url: lastUrl });
    } else if (label) {
      parts.push({ type: 'text', text: label });
    }
  }
  return parts;
}

function isPortraitTitle(title) {
  return /portrait/i.test(String(title || ''));
}

function mapYouTubeBadges(authorBadges) {
  const badges = [];
  if (!Array.isArray(authorBadges)) return badges;
  const seen = new Set();

  for (const entry of authorBadges) {
    const r = entry?.liveChatAuthorBadgeRenderer;
    if (!r) continue;
    const iconType = String(r.icon?.iconType || '').toUpperCase();
    const tooltip = String(r.tooltip || '').toLowerCase();
    let mapped = null;

    if (iconType === 'OWNER') mapped = 'broadcaster';
    else if (iconType === 'MODERATOR') mapped = 'mod';
    else if (iconType === 'VERIFIED') mapped = 'verified';
    else if (r.customThumbnail || tooltip.includes('member')) mapped = 'sub';

    if (mapped && !seen.has(mapped)) {
      seen.add(mapped);
      badges.push(mapped);
    }
  }
  return badges;
}

function parseNumericAmount(amountStr) {
  if (!amountStr) return 0;
  const match = String(amountStr).replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  return match ? Number(match[1]) : 0;
}

function parseYouTubeActions(actions, streamMeta = {}) {
  const chats = [];
  const alerts = [];
  if (!Array.isArray(actions)) return { chats, alerts };

  const isPortrait = Boolean(streamMeta?.isPortrait);

  for (const action of actions) {
    const item = action?.addChatItemAction?.item;
    if (!item) continue;

    if (item.liveChatTextMessageRenderer) {
      const r = item.liveChatTextMessageRenderer;
      const displayName = runsToText(r.authorName) || 'YouTube User';
      const ts = r.timestampUsec ? Math.floor(Number(r.timestampUsec) / 1000) : Date.now();
      chats.push({
        id: r.id || `yt-${ts}-${Math.random().toString(36).slice(2, 8)}`,
        platform: 'youtube',
        username: displayName,
        displayName,
        color: '',
        badges: mapYouTubeBadges(r.authorBadges),
        message: runsToText(r.message),
        messageParts: runsToParts(r.message),
        isAction: false,
        isPortrait,
        timestamp: ts
      });
    } else if (item.liveChatPaidMessageRenderer) {
      const r = item.liveChatPaidMessageRenderer;
      const displayName = runsToText(r.authorName) || 'YouTube Supporter';
      const amountText = runsToText(r.purchaseAmountText) || 'Super Chat';
      const text = runsToText(r.message);
      const ts = r.timestampUsec ? Math.floor(Number(r.timestampUsec) / 1000) : Date.now();
      const value = Math.max(100, Math.round(parseNumericAmount(amountText) * 100));

      chats.push({
        id: r.id || `yt-sc-${ts}`,
        platform: 'youtube',
        username: displayName,
        displayName,
        color: '#f59e0b',
        badges: [...new Set([...mapYouTubeBadges(r.authorBadges), 'top_donator'])],
        message: `[Super Chat ${amountText}] ${text}`.trim(),
        messageParts: [
          { type: 'text', text: `[Super Chat ${amountText}] ` },
          ...runsToParts(r.message)
        ],
        isAction: false,
        isPortrait,
        timestamp: ts
      });

      alerts.push({
        id: `yt-sc-alert-${r.id || ts}`,
        platform: 'youtube',
        type: 'donation',
        username: displayName,
        displayName,
        detail: `Super Chat (${amountText})`,
        message: text,
        value,
        isPortrait,
        timestamp: ts
      });
    } else if (item.liveChatPaidStickerRenderer) {
      const r = item.liveChatPaidStickerRenderer;
      const displayName = runsToText(r.authorName) || 'YouTube Supporter';
      const amountText = runsToText(r.purchaseAmountText) || 'Super Sticker';
      const ts = r.timestampUsec ? Math.floor(Number(r.timestampUsec) / 1000) : Date.now();
      const value = Math.max(100, Math.round(parseNumericAmount(amountText) * 100));

      alerts.push({
        id: `yt-ss-${r.id || ts}`,
        platform: 'youtube',
        type: 'donation',
        username: displayName,
        displayName,
        detail: `Super Sticker (${amountText})`,
        message: '',
        value,
        isPortrait,
        timestamp: ts
      });
    } else if (item.liveChatMembershipItemRenderer) {
      const r = item.liveChatMembershipItemRenderer;
      const displayName = runsToText(r.authorName) || 'New Member';
      const detail = runsToText(r.headerSubtext) || 'Joined Membership';
      const ts = r.timestampUsec ? Math.floor(Number(r.timestampUsec) / 1000) : Date.now();

      alerts.push({
        id: `yt-mem-${r.id || ts}`,
        platform: 'youtube',
        type: 'sub',
        username: displayName,
        displayName,
        detail,
        message: runsToText(r.message),
        value: 500,
        isPortrait,
        timestamp: ts
      });
    } else if (item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer) {
      const r = item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer;
      const header = r.header?.liveChatSponsorshipsHeaderRenderer;
      const displayName = runsToText(header?.authorName) || 'YouTube Member';
      const detail = runsToText(header?.primaryText) || 'Gifted Memberships';
      const ts = r.timestampUsec ? Math.floor(Number(r.timestampUsec) / 1000) : Date.now();
      const countMatch = detail.match(/(\d+)/);
      const count = countMatch ? Number(countMatch[1]) : 1;

      alerts.push({
        id: `yt-gmem-${r.id || ts}`,
        platform: 'youtube',
        type: 'gift_sub',
        username: displayName,
        displayName,
        detail,
        message: '',
        value: count * 500,
        isPortrait,
        timestamp: ts
      });
    }
  }

  return { chats, alerts };
}

function buildYouTubeLiveUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('@')) return `https://www.youtube.com/${raw}/live`;
  if (/^UC[a-zA-Z0-9_-]{20,}$/.test(raw)) return `https://www.youtube.com/channel/${raw}/live`;
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return `https://www.youtube.com/watch?v=${raw}`;
  return `https://www.youtube.com/@${raw}/live`;
}

function buildYouTubeChannelTargets(input) {
  const rawParts = String(input || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  const targets = [];
  for (const raw of rawParts) {
    if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) {
      targets.push({
        kind: 'video',
        videoId: raw,
        url: `https://www.youtube.com/watch?v=${raw}`
      });
      continue;
    }

    if (/^https?:\/\//i.test(raw)) {
      try {
        const parsed = new URL(raw);
        const vParam = parsed.searchParams.get('v');
        const liveMatch = parsed.pathname.match(/^\/live\/([a-zA-Z0-9_-]{11})/);
        const shortsMatch = parsed.pathname.match(/^\/shorts\/([a-zA-Z0-9_-]{11})/);
        const directId = vParam || liveMatch?.[1] || shortsMatch?.[1];
        if (directId) {
          targets.push({
            kind: 'video',
            videoId: directId,
            url: `https://www.youtube.com/watch?v=${directId}`
          });
          continue;
        }
        const basePath = parsed.pathname.replace(/\/(live|streams|videos|shorts|featured)?\/?$/, '');
        targets.push({
          kind: 'channel',
          streamsUrl: `${parsed.origin}${basePath}/streams`,
          liveUrl: `${parsed.origin}${basePath}/live`
        });
        continue;
      } catch (_) {
        // Fall through to handle parsing
      }
    }

    if (raw.startsWith('@')) {
      targets.push({
        kind: 'channel',
        streamsUrl: `https://www.youtube.com/${raw}/streams`,
        liveUrl: `https://www.youtube.com/${raw}/live`
      });
    } else if (/^UC[a-zA-Z0-9_-]{20,}$/.test(raw)) {
      targets.push({
        kind: 'channel',
        streamsUrl: `https://www.youtube.com/channel/${raw}/streams`,
        liveUrl: `https://www.youtube.com/channel/${raw}/live`
      });
    } else {
      targets.push({
        kind: 'channel',
        streamsUrl: `https://www.youtube.com/@${raw}/streams`,
        liveUrl: `https://www.youtube.com/@${raw}/live`
      });
    }
  }

  return targets;
}

function extractAssignedJson(html, markers) {
  const source = String(html || '');
  for (const marker of markers) {
    const idx = source.indexOf(marker);
    if (idx === -1) continue;
    const braceStart = source.indexOf('{', idx + marker.length);
    if (braceStart === -1) continue;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = braceStart; i < source.length; i++) {
      const ch = source[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          try {
            return JSON.parse(source.slice(braceStart, i + 1));
          } catch (_) {
            break;
          }
        }
      }
    }
  }
  return null;
}

function extractYtInitialData(html) {
  return extractAssignedJson(html, [
    'var ytInitialData =',
    'window["ytInitialData"] =',
    "window['ytInitialData'] =",
    'ytInitialData ='
  ]);
}

function hasLiveIndicator(renderer) {
  if (!renderer || typeof renderer !== 'object') return false;
  if (renderer.upcomingEventData) return false;

  if (Array.isArray(renderer.thumbnailOverlays)) {
    for (const overlay of renderer.thumbnailOverlays) {
      if (overlay?.thumbnailOverlayLiveBadgeRenderer) {
        const style = String(overlay.thumbnailOverlayLiveBadgeRenderer.style || '').toUpperCase();
        if (style === 'LIVE' || !style) return true;
      }
      const ts = overlay?.thumbnailOverlayTimeStatusRenderer;
      if (!ts) continue;
      const style = String(ts.style || '').toUpperCase();
      if (style === 'UPCOMING') return false;
      if (style === 'LIVE') return true;
      const text = runsToText(ts.text).trim().toUpperCase();
      if (text === 'LIVE') return true;
    }
  }

  if (Array.isArray(renderer.badges)) {
    for (const badge of renderer.badges) {
      const mb = badge?.metadataBadgeRenderer;
      if (!mb) continue;
      const style = String(mb.style || '').toUpperCase();
      const iconType = String(mb.icon?.iconType || '').toUpperCase();
      const label = String(mb.label || '').trim().toUpperCase();
      if (style === 'BADGE_STYLE_TYPE_LIVE_NOW' || iconType === 'LIVE' || label === 'LIVE') {
        return true;
      }
    }
  }

  return false;
}

function parseLockupLiveStream(lockup) {
  if (!lockup || typeof lockup !== 'object') return null;

  const videoId =
    lockup.contentId ||
    lockup.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint?.videoId ||
    lockup.rendererContext?.commandContext?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
    '';
  if (!videoId) return null;

  const overlays = lockup.contentImage?.thumbnailViewModel?.overlays || [];
  const badges = [];
  for (const ov of overlays) {
    if (Array.isArray(ov?.thumbnailBottomOverlayViewModel?.badges)) {
      badges.push(...ov.thumbnailBottomOverlayViewModel.badges);
    }
    if (Array.isArray(ov?.thumbnailOverlayBadgeViewModel?.thumbnailBadges)) {
      badges.push(...ov.thumbnailOverlayBadgeViewModel.thumbnailBadges);
    }
  }

  const metaRows =
    lockup.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || [];
  const metaParts = [];
  for (const row of metaRows) {
    for (const part of row?.metadataParts || []) {
      const txt = part?.text?.content || runsToText(part?.text);
      if (txt) metaParts.push(String(txt).trim());
    }
  }

  // Reject upcoming / scheduled / past VOD items
  for (const b of badges) {
    const vm = b?.thumbnailBadgeViewModel || b;
    const style = String(vm?.badgeStyle || '').toUpperCase();
    const text = String(vm?.text || '').trim().toUpperCase();
    if (style.includes('UPCOMING') || text === 'UPCOMING') return null;
  }
  for (const p of metaParts) {
    if (/\b(scheduled|streamed|ago|premieres)\b/i.test(p)) return null;
  }

  let isLive = false;
  for (const b of badges) {
    const vm = b?.thumbnailBadgeViewModel || b;
    const style = String(vm?.badgeStyle || '').toUpperCase();
    const text = String(vm?.text || '').trim().toUpperCase();
    const iconName = String(vm?.icon?.sources?.[0]?.clientResource?.imageName || '').toUpperCase();
    if (style === 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE' || iconName === 'LIVE' || text === 'LIVE') {
      isLive = true;
      break;
    }
  }
  if (!isLive && metaParts.some((p) => /\bwatching\b/i.test(p))) {
    isLive = true;
  }
  if (!isLive) return null;

  const title =
    lockup.metadata?.lockupMetadataViewModel?.title?.content ||
    runsToText(lockup.metadata?.lockupMetadataViewModel?.title) ||
    '';

  let viewers = 0;
  for (const p of metaParts) {
    if (/watching/i.test(p)) {
      viewers = parseViewerCountString(p);
      break;
    }
  }

  return { videoId, title, viewers };
}

function extractLiveStreamsFromHtml(html) {
  const initialData = extractYtInitialData(html);
  if (!initialData) return [];

  const found = new Map();

  function addStream(videoId, title, viewers = 0) {
    if (!videoId || found.has(videoId)) return;
    const cleanTitle = String(title || '').trim();
    found.set(videoId, {
      videoId,
      title: cleanTitle,
      isPortrait: isPortraitTitle(cleanTitle),
      viewers: Math.max(0, Number(viewers) || 0)
    });
  }

  function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }

    const vr = node.videoRenderer || node.gridVideoRenderer;
    if (vr && vr.videoId && hasLiveIndicator(vr)) {
      const vc = parseViewerCountString(runsToText(vr.viewCountText) || runsToText(vr.shortViewCountText));
      addStream(vr.videoId, runsToText(vr.title), vc);
    }

    if (node.lockupViewModel) {
      const parsed = parseLockupLiveStream(node.lockupViewModel);
      if (parsed) {
        addStream(parsed.videoId, parsed.title, parsed.viewers);
      }
    }

    const reel = node.reelItemRenderer;
    if (reel && reel.videoId && hasLiveIndicator(reel)) {
      addStream(reel.videoId, runsToText(reel.headline) || runsToText(reel.title));
    }

    const shorts = node.shortsLockupViewModel;
    if (shorts) {
      const vid =
        shorts.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId ||
        shorts.onTap?.innertubeCommand?.watchEndpoint?.videoId ||
        shorts.entityId?.replace(/^shorts-shelf-item-/, '');
      const badgeText = JSON.stringify(shorts.thumbnailOverlayBadgeViewModel || shorts.inlinePlayerData || '');
      const isLiveShorts = /\bLIVE\b/i.test(badgeText) && !/\bUPCOMING\b/i.test(badgeText);
      if (vid && isLiveShorts) {
        const title =
          shorts.overlayMetadata?.primaryText?.content ||
          shorts.accessibilityText ||
          '';
        addStream(vid, title);
      }
    }

    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') walk(val);
    }
  }

  walk(initialData);
  return Array.from(found.values());
}

function parseViewerCountString(str) {
  if (typeof str === 'number') return Number.isFinite(str) ? Math.max(0, Math.round(str)) : 0;
  const text = String(str || '').trim();
  if (!text) return 0;
  const match = text.replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*([kmb])?/i);
  if (!match) return 0;
  let num = Number(match[1]);
  const suffix = (match[2] || '').toUpperCase();
  if (suffix === 'K') num *= 1e3;
  else if (suffix === 'M') num *= 1e6;
  else if (suffix === 'B') num *= 1e9;
  return Number.isFinite(num) ? Math.max(0, Math.round(num)) : 0;
}

function parseYouTubeViewersFromMetadata(json) {
  const actions = json?.actions;
  if (!Array.isArray(actions)) return null;
  for (const action of actions) {
    const renderer = action?.updateViewershipAction?.viewCount?.videoViewCountRenderer;
    if (!renderer) continue;
    if (renderer.originalViewCount !== undefined) {
      const n = parseViewerCountString(renderer.originalViewCount);
      return n;
    }
    const text = runsToText(renderer.viewCount);
    if (text) return parseViewerCountString(text);
  }
  return null;
}

function parseYouTubeViewersFromWatchHtml(html) {
  const source = String(html || '');
  if (!source) return 0;
  const concMatch = source.match(/"concurrentViewers":"(\d+)"/);
  if (concMatch) return Number(concMatch[1]) || 0;
  const origMatch = source.match(/"originalViewCount":"(\d+)"/);
  if (origMatch) return Number(origMatch[1]) || 0;
  return 0;
}

function clampPollInterval(ms) {
  const num = Number(ms);
  if (!Number.isFinite(num)) return 1000;
  return Math.max(500, Math.min(5000, Math.round(num)));
}

function extractLiveChatContinuation(rootObj) {
  if (!rootObj || typeof rootObj !== 'object') return null;

  let foundMenu = null;
  function findChatMenu(node, insideChatHeader = false) {
    if (!node || typeof node !== 'object' || foundMenu) return;
    if (Array.isArray(node)) {
      for (const item of node) findChatMenu(item, insideChatHeader);
      return;
    }

    if (node.liveChatHeaderRenderer) {
      findChatMenu(node.liveChatHeaderRenderer, true);
      return;
    }

    const inHeader = insideChatHeader || Boolean(node.viewSelector);
    if (inHeader && node.sortFilterSubMenuRenderer && Array.isArray(node.sortFilterSubMenuRenderer.subMenuItems)) {
      foundMenu = node.sortFilterSubMenuRenderer.subMenuItems;
      return;
    }

    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') findChatMenu(val, insideChatHeader);
    }
  }

  findChatMenu(rootObj, Boolean(rootObj.viewSelector || rootObj.overflowMenu));
  if (!Array.isArray(foundMenu) || foundMenu.length === 0) return null;

  const targetItem = foundMenu.find((item) =>
    /^(live chat|all chat|all messages)$/i.test(String(item?.title || '').trim())
  );
  if (!targetItem) return null;

  const continuation =
    targetItem.continuation?.reloadContinuationData?.continuation ||
    targetItem.continuation?.continuationCommand?.token ||
    targetItem.serviceEndpoint?.continuationCommand?.token ||
    '';

  if (!continuation) return null;
  return {
    continuation,
    selected: Boolean(targetItem.selected)
  };
}

function extractLiveVideoFromWatchHtml(html, fallbackTitle = '') {
  const source = String(html || '');
  if (!source) return null;

  const apiKeyMatch = source.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
  const versionMatch = source.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/);
  const initialData = extractYtInitialData(source);
  const lcr = initialData?.contents?.twoColumnWatchNextResults?.conversationBar?.liveChatRenderer || null;
  const lcrCont = lcr?.continuations?.[0]?.reloadContinuationData?.continuation || '';
  const continuationMatch =
    source.match(/"liveChatRenderer":\{.*?"continuation":"([^"]+)"/) ||
    source.match(/"reloadContinuationData":\{"continuation":"([^"]+)"/);

  const continuation = lcrCont || continuationMatch?.[1] || '';
  if (!apiKeyMatch || !continuation) return null;

  const playerResp = extractAssignedJson(source, [
    'var ytInitialPlayerResponse =',
    'window["ytInitialPlayerResponse"] ='
  ]);

  const videoIdMatch =
    source.match(/"videoId":"([a-zA-Z0-9_-]{11})"/) ||
    source.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})">/);

  const metaTitleMatch = source.match(/<meta name="title" content="([^"]+)">/);
  const htmlTitleMatch = source.match(/<title>([^<]+)<\/title>/i);

  const rawTitle =
    playerResp?.videoDetails?.title ||
    metaTitleMatch?.[1] ||
    (htmlTitleMatch?.[1] ? htmlTitleMatch[1].replace(/\s*-\s*YouTube\s*$/i, '') : '') ||
    fallbackTitle;

  const videoId = playerResp?.videoDetails?.videoId || videoIdMatch?.[1] || '';
  const title = String(rawTitle || '').trim();

  return {
    videoId,
    title,
    isPortrait: isPortraitTitle(title),
    apiKey: apiKeyMatch[1],
    clientVersion: versionMatch ? versionMatch[1] : '2.20250101.00.00',
    continuation,
    switchedToLiveChat: false,
    viewers: parseYouTubeViewersFromWatchHtml(source)
  };
}

class YouTubeConnector extends EventEmitter {
  constructor(options = {}) {
    super();
    this.fetchImpl = options.fetchImpl || ((url, init) => fetch(url, init));
    this.pollIntervalMs = clampPollInterval(options.pollIntervalMs ?? 1000);
    this.target = '';
    this.stopped = true;
    this.discoveryTimer = null;
    this.viewerTimer = null;
    this.streams = new Map(); // videoId -> stream state
    this.seenIds = new Set();
  }

  _emitCombinedViewers() {
    if (this.stopped) return;
    const active = Array.from(this.streams.values());
    const totalViewers = active.reduce((sum, s) => sum + (Number(s.viewers) || 0), 0);
    this.emit('viewers', {
      platform: 'youtube',
      live: active.length > 0,
      viewers: totalViewers,
      streamCount: active.length
    });
  }

  async _refreshAllStreamViewers() {
    if (this.stopped || this.streams.size === 0) return;
    const active = Array.from(this.streams.values());
    let changed = false;

    await Promise.all(active.map(async (stream) => {
      if (this.stopped || !stream.apiKey || !stream.videoId) return;
      try {
        const res = await this.fetchImpl(
          `https://www.youtube.com/youtubei/v1/updated_metadata?key=${encodeURIComponent(stream.apiKey)}`,
          {
            method: 'POST',
            headers: {
              ...YT_HEADERS,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              context: {
                client: {
                  clientName: 'WEB',
                  clientVersion: stream.clientVersion
                }
              },
              videoId: stream.videoId
            })
          }
        );
        if (!res.ok || this.stopped) return;
        const json = await res.json();
        const count = parseYouTubeViewersFromMetadata(json);
        if (count !== null && this.streams.has(stream.videoId)) {
          stream.viewers = count;
          changed = true;
        }
      } catch (_) {}
    }));

    if (changed && !this.stopped) {
      this._emitCombinedViewers();
    }
  }

  _ensureViewerPolling() {
    if (this.streams.size === 0) {
      clearInterval(this.viewerTimer);
      this.viewerTimer = null;
      return;
    }
    if (!this.viewerTimer) {
      this.viewerTimer = setInterval(() => this._refreshAllStreamViewers(), 15000);
    }
  }

  setPollInterval(ms) {
    this.pollIntervalMs = clampPollInterval(ms);
    return this.pollIntervalMs;
  }

  _emitStatus(state, message) {
    this.emit('status', { platform: 'youtube', state, message });
  }

  _updateStatus() {
    if (this.stopped) return;
    const active = Array.from(this.streams.values());
    if (active.length === 0) {
      this._emitStatus('offline', 'No active YouTube live streams — checking every 30s');
      return;
    }

    const portraitCount = active.filter((s) => s.isPortrait).length;
    if (active.length === 1) {
      const s = active[0];
      this._emitStatus(
        'connected',
        `Connected to YouTube (1 live stream${s.isPortrait ? ' • Portrait' : ''})`
      );
      return;
    }

    this._emitStatus(
      'connected',
      `Connected to YouTube (${active.length} live streams${portraitCount > 0 ? ` • ${portraitCount} Portrait` : ''})`
    );
  }

  async connect(usernameOrHandle, options = {}) {
    if (options.pollIntervalMs !== undefined) {
      this.setPollInterval(options.pollIntervalMs);
    }
    const clean = String(usernameOrHandle || '').trim();
    this.disconnect();

    if (!clean) {
      this._emitStatus('idle', 'Disabled');
      return;
    }

    this.target = clean;
    this.stopped = false;
    this.seenIds.clear();
    this._emitStatus('connecting', `Checking YouTube live streams for "${this.target}"...`);
    await this._discoverAllStreams();
  }

  _scheduleNextDiscovery() {
    if (this.stopped) return;
    clearTimeout(this.discoveryTimer);
    const delayMs = this.streams.size > 0 ? 45000 : 30000;
    this.discoveryTimer = setTimeout(() => this._discoverAllStreams(), delayMs);
  }

  async _discoverAllStreams() {
    if (this.stopped) return;

    const targets = buildYouTubeChannelTargets(this.target);
    const candidates = new Map(); // videoId -> { videoId, title, preloadedWatch }

    await Promise.all(targets.map(async (t) => {
      if (this.stopped) return;

      if (t.kind === 'video') {
        if (!candidates.has(t.videoId)) {
          candidates.set(t.videoId, { videoId: t.videoId, title: '', preloadedWatch: null });
        }
        return;
      }

      const [streamsRes, liveRes] = await Promise.all([
        this.fetchImpl(t.streamsUrl, { headers: YT_HEADERS, redirect: 'follow' }).catch(() => null),
        this.fetchImpl(t.liveUrl, { headers: YT_HEADERS, redirect: 'follow' }).catch(() => null)
      ]);

      if (this.stopped) return;

      if (streamsRes?.ok) {
        try {
          const html = await streamsRes.text();
          for (const s of extractLiveStreamsFromHtml(html)) {
            if (!candidates.has(s.videoId)) {
              candidates.set(s.videoId, {
                videoId: s.videoId,
                title: s.title,
                viewers: s.viewers || 0,
                preloadedWatch: null
              });
            }
          }
        } catch (_) {}
      }

      if (liveRes?.ok) {
        try {
          const html = await liveRes.text();
          const liveWatch = extractLiveVideoFromWatchHtml(html);
          if (liveWatch?.videoId && !candidates.has(liveWatch.videoId)) {
            candidates.set(liveWatch.videoId, {
              videoId: liveWatch.videoId,
              title: liveWatch.title,
              preloadedWatch: liveWatch
            });
          }
        } catch (_) {}
      }
    }));

    if (this.stopped) return;

    const toOpen = Array.from(candidates.values())
      .filter((cand) => !this.streams.has(cand.videoId))
      .slice(0, Math.max(0, MAX_CONCURRENT_STREAMS - this.streams.size));

    await Promise.all(toOpen.map(async (cand) => {
      if (this.stopped) return;

      let watchInfo = cand.preloadedWatch;
      if (!watchInfo) {
        try {
          const res = await this.fetchImpl(
            `https://www.youtube.com/watch?v=${encodeURIComponent(cand.videoId)}`,
            { headers: YT_HEADERS, redirect: 'follow' }
          );
          if (res.ok) {
            const html = await res.text();
            watchInfo = extractLiveVideoFromWatchHtml(html, cand.title);
          }
        } catch (_) {}
      }

      if (this.stopped || !watchInfo || !watchInfo.continuation || !watchInfo.apiKey) return;
      if (this.streams.size >= MAX_CONCURRENT_STREAMS) return;

      const finalTitle = watchInfo.title || cand.title;
      const vid = watchInfo.videoId || cand.videoId;
      if (this.streams.has(vid)) return;

      const streamObj = {
        videoId: vid,
        title: finalTitle,
        isPortrait: isPortraitTitle(finalTitle),
        apiKey: watchInfo.apiKey,
        clientVersion: watchInfo.clientVersion,
        continuation: watchInfo.continuation,
        switchedToLiveChat: Boolean(watchInfo.switchedToLiveChat),
        viewers: Math.max(0, Number(watchInfo.viewers || cand.viewers) || 0),
        isFirstPoll: true,
        consecutiveErrors: 0,
        pollTimer: null
      };

      this.streams.set(streamObj.videoId, streamObj);
      this._scheduleStreamPoll(streamObj.videoId, 150);
    }));

    this._updateStatus();
    this._emitCombinedViewers();
    this._ensureViewerPolling();
    if (this.streams.size > 0) {
      this._refreshAllStreamViewers();
    }
    this._scheduleNextDiscovery();
  }

  _scheduleStreamPoll(videoId, delayMs) {
    if (this.stopped) return;
    const stream = this.streams.get(videoId);
    if (!stream) return;
    clearTimeout(stream.pollTimer);
    stream.pollTimer = setTimeout(() => this._pollStream(videoId), delayMs);
  }

  async _pollStream(videoId) {
    if (this.stopped) return;
    const stream = this.streams.get(videoId);
    if (!stream || !stream.continuation || !stream.apiKey) return;

    try {
      const res = await this.fetchImpl(
        `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${encodeURIComponent(stream.apiKey)}`,
        {
          method: 'POST',
          headers: {
            ...YT_HEADERS,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            context: {
              client: {
                clientName: 'WEB',
                clientVersion: stream.clientVersion
              }
            },
            continuation: stream.continuation
          })
        }
      );

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const json = await res.json();
      if (this.stopped || !this.streams.has(videoId)) return;

      const contBlock = json?.continuationContents?.liveChatContinuation;
      if (!contBlock) {
        this._removeStream(videoId);
        return;
      }

      stream.consecutiveErrors = 0;

      const actions = contBlock.actions || [];
      const { chats, alerts } = parseYouTubeActions(actions, {
        videoId: stream.videoId,
        title: stream.title,
        isPortrait: stream.isPortrait
      });

      if (stream.isFirstPoll) {
        stream.isFirstPoll = false;
        for (const c of chats) this._markSeen(c.id);
        for (const a of alerts) this._markSeen(a.id);

        if (!stream.switchedToLiveChat) {
          const liveSwitch = extractLiveChatContinuation(contBlock);
          stream.switchedToLiveChat = true;
          if (liveSwitch && !liveSwitch.selected && liveSwitch.continuation) {
            stream.continuation = liveSwitch.continuation;
            stream.isFirstPoll = true;
            this._scheduleStreamPoll(videoId, 200);
            return;
          }
        }
      } else {
        for (const chat of chats) {
          if (this._markSeen(chat.id)) this.emit('chat', chat);
        }
        for (const alert of alerts) {
          if (this._markSeen(alert.id)) this.emit('alert', alert);
        }
      }

      const contItem = contBlock.continuations?.[0];
      const nextData = contItem?.invalidationContinuationData || contItem?.timedContinuationData;
      if (!nextData?.continuation) {
        this._removeStream(videoId);
        return;
      }

      stream.continuation = nextData.continuation;
      const baseWait = clampPollInterval(this.pollIntervalMs);
      const timedWait = contItem?.timedContinuationData?.timeoutMs
        ? Number(contItem.timedContinuationData.timeoutMs)
        : baseWait;
      const waitMs = Math.max(500, Math.min(baseWait, Number.isFinite(timedWait) ? timedWait : baseWait));
      this._scheduleStreamPoll(videoId, waitMs);
    } catch (_) {
      if (this.stopped || !this.streams.has(videoId)) return;
      stream.consecutiveErrors += 1;
      if (stream.consecutiveErrors <= 3) {
        const backoffs = [1500, 3000, 5000];
        this._scheduleStreamPoll(videoId, backoffs[stream.consecutiveErrors - 1]);
      } else {
        this._removeStream(videoId);
      }
    }
  }

  _removeStream(videoId) {
    const stream = this.streams.get(videoId);
    if (!stream) return;
    clearTimeout(stream.pollTimer);
    this.streams.delete(videoId);
    this._updateStatus();
    this._emitCombinedViewers();
    this._ensureViewerPolling();
  }

  _markSeen(id) {
    if (this.seenIds.has(id)) return false;
    this.seenIds.add(id);
    if (this.seenIds.size > 2000) {
      const oldest = this.seenIds.values().next().value;
      this.seenIds.delete(oldest);
    }
    return true;
  }

  disconnect() {
    this.stopped = true;
    clearTimeout(this.discoveryTimer);
    clearInterval(this.viewerTimer);
    this.discoveryTimer = null;
    this.viewerTimer = null;
    for (const stream of this.streams.values()) {
      clearTimeout(stream.pollTimer);
    }
    this.streams.clear();
    this.emit('viewers', { platform: 'youtube', live: false, viewers: null, streamCount: 0 });
    this._emitStatus('idle', 'Disconnected');
  }
}

module.exports = {
  YouTubeConnector,
  runsToParts,
  parseYouTubeActions,
  buildYouTubeLiveUrl,
  buildYouTubeChannelTargets,
  extractYtInitialData,
  extractLiveStreamsFromHtml,
  parseLockupLiveStream,
  extractLiveVideoFromWatchHtml,
  extractLiveChatContinuation,
  parseViewerCountString,
  parseYouTubeViewersFromMetadata,
  parseYouTubeViewersFromWatchHtml,
  clampPollInterval,
  isPortraitTitle
};
