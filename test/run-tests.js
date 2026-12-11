'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { DEFAULT_ICONS, DEFAULT_SETTINGS, mergeSettings, parsePlatformUsernames } = require('../src/shared/defaults');
const { extractChangelogSection } = require('../scripts/extract-release-notes');
const { evaluateTtsMessage } = require('../src/shared/ttsEvaluator');
const { isRegularUser, resolveMessageHighlight } = require('../src/shared/regularsHelper');
const { DonatorTracker } = require('../src/core/donatorTracker');
const { ConnectorManager } = require('../src/connectors/manager');
const { parseIrcLine, handleIrcMessage, parseTwitchGqlViewers, parseTwitchMessageParts } = require('../src/connectors/twitch');
const { parseKickPusherFrame, parseKickChannelViewers, parseKickMessageParts } = require('../src/connectors/kick');
const {
  YouTubeConnector,
  runsToParts,
  parseYouTubeActions,
  extractLiveStreamsFromHtml,
  extractLiveVideoFromWatchHtml,
  extractLiveChatContinuation,
  parseViewerCountString,
  parseYouTubeViewersFromMetadata,
  isPortraitTitle
} = require('../src/connectors/youtube');
const { parseTikTokRoomViewers, parseTikTokMessageParts } = require('../src/connectors/tiktok');
const { SilenceAwareChime } = require('../src/renderer/shared/soundEngine');

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

test('DEFAULT_SETTINGS contains empty usernames and no fake users', () => {
  for (const platform of ['twitch', 'kick', 'youtube', 'tiktok']) {
    assert.strictEqual(DEFAULT_SETTINGS.platforms[platform].enabled, false);
    assert.strictEqual(DEFAULT_SETTINGS.platforms[platform].username, '');
  }
  assert.strictEqual(DEFAULT_SETTINGS.platforms.youtube.pollIntervalMs, 1000);
  assert.strictEqual(DEFAULT_SETTINGS.viewersOverlay.enabled, true);
  assert.strictEqual(DEFAULT_SETTINGS.viewersOverlay.showTotal, true);
  assert.strictEqual(DEFAULT_SETTINGS.tts.enabled, false);
  assert.strictEqual(DEFAULT_SETTINGS.tts.stripUsernameNumbers, false);
  assert.deepStrictEqual(DEFAULT_SETTINGS.platforms.twitch.usernames, []);
  assert.strictEqual(DEFAULT_SETTINGS.tts.ignoredUsers, '');
  assert.strictEqual(DEFAULT_SETTINGS.tts.blockedWords, '');
  assert.ok(DEFAULT_ICONS.regular);
  assert.deepStrictEqual(DEFAULT_SETTINGS.regulars.entries, []);
  assert.strictEqual(DEFAULT_SETTINGS.regulars.highlightEnabled, true);
  assert.strictEqual(DEFAULT_SETTINGS.regulars.vipHighlightEnabled, false);
});

test('mergeSettings preserves defaults when given partial overrides', () => {
  const merged = mergeSettings({
    platforms: { twitch: { enabled: true, username: 'streamer' } },
    chatOverlay: { maxMessages: 25 }
  });
  assert.strictEqual(merged.platforms.twitch.username, 'streamer');
  assert.strictEqual(merged.platforms.kick.username, '');
  assert.strictEqual(merged.chatOverlay.maxMessages, 25);
  assert.strictEqual(merged.chatOverlay.fadeSeconds, 30);
  assert.strictEqual(merged.sound.silenceSeconds, 20);
});

test('Twitch IRC parser extracts PRIVMSG badges, color, action, and bits', () => {
  const line = '@badge-info=;badges=broadcaster/1,subscriber/12,vip/1;bits=250;color=#9146FF;display-name=TestUser;id=abc-123;tmi-sent-ts=1700000000000 :testuser!testuser@testuser.tmi.twitch.tv PRIVMSG #chan :\x01ACTION cheers cheer250 hello!\x01';
  const parsed = parseIrcLine(line);
  const { chats, alerts } = handleIrcMessage(parsed);

  assert.strictEqual(chats.length, 1);
  assert.strictEqual(chats[0].platform, 'twitch');
  assert.strictEqual(chats[0].displayName, 'TestUser');
  assert.strictEqual(chats[0].isAction, true);
  assert.strictEqual(chats[0].message, 'cheers cheer250 hello!');
  assert.deepStrictEqual(chats[0].badges, ['broadcaster', 'sub', 'vip']);

  assert.strictEqual(alerts.length, 1);
  assert.strictEqual(alerts[0].type, 'donation');
  assert.strictEqual(alerts[0].value, 250);
});

test('Twitch IRC parser extracts USERNOTICE sub, gift sub, and raid', () => {
  const subLine = '@badges=subscriber/6;display-name=SubUser;id=u1;login=subuser;msg-id=resub;msg-param-cumulative-months=6;tmi-sent-ts=1700000001000 :tmi.twitch.tv USERNOTICE #chan :Love the stream!';
  const giftLine = '@display-name=Gifter;id=u2;login=gifter;msg-id=submysterygift;msg-param-mass-gift-count=5;tmi-sent-ts=1700000002000 :tmi.twitch.tv USERNOTICE #chan';
  const raidLine = '@display-name=Raider;id=u3;login=raider;msg-id=raid;msg-param-displayName=Raider;msg-param-viewerCount=80;tmi-sent-ts=1700000003000 :tmi.twitch.tv USERNOTICE #chan';

  const r1 = handleIrcMessage(parseIrcLine(subLine));
  assert.strictEqual(r1.alerts[0].type, 'sub');
  assert.strictEqual(r1.alerts[0].message, 'Love the stream!');

  const r2 = handleIrcMessage(parseIrcLine(giftLine));
  assert.strictEqual(r2.alerts[0].type, 'gift_sub');
  assert.strictEqual(r2.alerts[0].value, 2500);

  const r3 = handleIrcMessage(parseIrcLine(raidLine));
  assert.strictEqual(r3.alerts[0].type, 'raid');
  assert.ok(r3.alerts[0].detail.includes('80'));
});

test('Kick Pusher parser handles chat, sub, gift sub, follow, and host', () => {
  const chatFrame = JSON.stringify({
    event: 'App\\Events\\ChatMessageEvent',
    data: JSON.stringify({
      id: 'k1',
      content: 'Hi [emote:123:KEKW]',
      sender: {
        username: 'KickChatter',
        slug: 'kickchatter',
        identity: { color: '#53FC18', badges: [{ type: 'moderator' }, { type: 'subscriber' }] }
      }
    })
  });
  const c = parseKickPusherFrame(chatFrame);
  assert.strictEqual(c.chats.length, 1);
  assert.strictEqual(c.chats[0].message, 'Hi :KEKW:');
  assert.deepStrictEqual(c.chats[0].badges, ['mod', 'sub']);

  const subFrame = JSON.stringify({
    event: 'App\\Events\\SubscriptionEvent',
    data: JSON.stringify({ username: 'KickSub', months: 3 })
  });
  assert.strictEqual(parseKickPusherFrame(subFrame).alerts[0].type, 'sub');

  const giftFrame = JSON.stringify({
    event: 'App\\Events\\GiftedSubscriptionsEvent',
    data: JSON.stringify({ gifter_username: 'KickGifter', gifted_usernames: ['A', 'B'] })
  });
  const g = parseKickPusherFrame(giftFrame);
  assert.strictEqual(g.alerts[0].type, 'gift_sub');
  assert.strictEqual(g.alerts[0].value, 1000);

  const followFrame = JSON.stringify({
    event: 'App\\Events\\FollowersUpdated',
    data: JSON.stringify({ username: 'KickFollower' })
  });
  assert.strictEqual(parseKickPusherFrame(followFrame).alerts[0].type, 'follow');

  const hostFrame = JSON.stringify({
    event: 'App\\Events\\StreamHostEvent',
    data: JSON.stringify({ host_username: 'KickHost', number_viewers: 25 })
  });
  assert.strictEqual(parseKickPusherFrame(hostFrame).alerts[0].type, 'raid');
});

test('YouTube Innertube parser handles text, Super Chat, Super Sticker, Membership, Gift', () => {
  const actions = [
    {
      addChatItemAction: {
        item: {
          liveChatTextMessageRenderer: {
            id: 'yt1',
            authorName: { simpleText: 'YTMod' },
            authorBadges: [{ liveChatAuthorBadgeRenderer: { icon: { iconType: 'MODERATOR' } } }],
            message: { runs: [{ text: 'Hello ' }, { emoji: { shortcuts: [':wave:'] } }] },
            timestampUsec: '1700000000000000'
          }
        }
      }
    },
    {
      addChatItemAction: {
        item: {
          liveChatPaidMessageRenderer: {
            id: 'yt2',
            authorName: { simpleText: 'YTSupporter' },
            purchaseAmountText: { simpleText: '$10.00' },
            message: { runs: [{ text: 'Great stream!' }] }
          }
        }
      }
    },
    {
      addChatItemAction: {
        item: {
          liveChatPaidStickerRenderer: {
            id: 'yt3',
            authorName: { simpleText: 'YTSticker' },
            purchaseAmountText: { simpleText: '$5.00' }
          }
        }
      }
    },
    {
      addChatItemAction: {
        item: {
          liveChatMembershipItemRenderer: {
            id: 'yt4',
            authorName: { simpleText: 'YTMember' },
            headerSubtext: { runs: [{ text: 'Welcome to Channel Member!' }] }
          }
        }
      }
    },
    {
      addChatItemAction: {
        item: {
          liveChatSponsorshipsGiftPurchaseAnnouncementRenderer: {
            id: 'yt5',
            header: {
              liveChatSponsorshipsHeaderRenderer: {
                authorName: { simpleText: 'YTGifter' },
                primaryText: { runs: [{ text: 'Gifted 5 memberships' }] }
              }
            }
          }
        }
      }
    }
  ];

  const { chats, alerts } = parseYouTubeActions(actions);
  assert.strictEqual(chats.length, 2);
  assert.strictEqual(chats[0].message, 'Hello :wave:');
  assert.deepStrictEqual(chats[0].badges, ['mod']);
  assert.strictEqual(alerts.length, 4);
  assert.deepStrictEqual(alerts.map((a) => a.type), ['donation', 'donation', 'sub', 'gift_sub']);
});

test('Portrait phone icon exists in defaults and is enabled', () => {
  assert.ok(DEFAULT_ICONS.portrait);
  assert.ok(DEFAULT_ICONS.portrait.svg.includes('<svg'));
  assert.strictEqual(DEFAULT_SETTINGS.icons.portrait.enabled, true);
});

test('extractLiveStreamsFromHtml detects both landscape and Portrait streams while ignoring upcoming and VODs', () => {
  const ytInitialData = {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [{
          tabRenderer: {
            content: {
              richGridRenderer: {
                contents: [
                  {
                    richItemRenderer: {
                      content: {
                        videoRenderer: {
                          videoId: 'LIVE_LAND_1',
                          title: { runs: [{ text: 'Main Gaming Stream' }] },
                          thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: 'LIVE', text: { runs: [{ text: 'LIVE' }] } } }]
                        }
                      }
                    }
                  },
                  {
                    richItemRenderer: {
                      content: {
                        videoRenderer: {
                          videoId: 'LIVE_PORT_2',
                          title: { runs: [{ text: 'Gaming (portrait) Vertical View' }] },
                          badges: [{ metadataBadgeRenderer: { style: 'BADGE_STYLE_TYPE_LIVE_NOW', label: 'LIVE' } }]
                        }
                      }
                    }
                  },
                  {
                    richItemRenderer: {
                      content: {
                        videoRenderer: {
                          videoId: 'UPCOMING_03',
                          title: { runs: [{ text: 'Tomorrow Portrait Stream' }] },
                          upcomingEventData: { startTime: '1800000000' },
                          thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: 'UPCOMING' } }]
                        }
                      }
                    }
                  },
                  {
                    richItemRenderer: {
                      content: {
                        videoRenderer: {
                          videoId: 'PAST_VOD_04',
                          title: { runs: [{ text: 'Yesterday VOD' }] },
                          thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: 'DEFAULT', text: { simpleText: '2:14:00' } } }]
                        }
                      }
                    }
                  }
                ]
              }
            }
          }
        }]
      }
    }
  };

  const html = `<html><script>var ytInitialData = ${JSON.stringify(ytInitialData)};</script></html>`;
  const streams = extractLiveStreamsFromHtml(html);

  assert.strictEqual(streams.length, 2);
  assert.deepStrictEqual(streams[0], { videoId: 'LIVE_LAND_1', title: 'Main Gaming Stream', isPortrait: false, viewers: 0 });
  assert.deepStrictEqual(streams[1], { videoId: 'LIVE_PORT_2', title: 'Gaming (portrait) Vertical View', isPortrait: true, viewers: 0 });
  assert.strictEqual(isPortraitTitle('My Stream - Portrait'), true);
  assert.strictEqual(isPortraitTitle('My Stream - Landscape'), false);
});

test('parseYouTubeActions tags chats and alerts with isPortrait from stream metadata', () => {
  const actions = [
    {
      addChatItemAction: {
        item: {
          liveChatTextMessageRenderer: {
            id: 'ytp1',
            authorName: { simpleText: 'PhoneViewer' },
            message: { runs: [{ text: 'Watching on Shorts!' }] }
          }
        }
      }
    },
    {
      addChatItemAction: {
        item: {
          liveChatMembershipItemRenderer: {
            id: 'ytp2',
            authorName: { simpleText: 'PhoneMember' },
            headerSubtext: { runs: [{ text: 'New Member' }] }
          }
        }
      }
    }
  ];

  const { chats, alerts } = parseYouTubeActions(actions, { isPortrait: true });
  assert.strictEqual(chats[0].isPortrait, true);
  assert.strictEqual(alerts[0].isPortrait, true);
});

test('extractLiveChatContinuation selects Live chat over Top chat and YouTubeConnector clamps pollIntervalMs', () => {
  const menuObj = {
    header: {
      liveChatHeaderRenderer: {
        viewSelector: {
          sortFilterSubMenuRenderer: {
            subMenuItems: [
              {
                title: 'Top chat',
                selected: true,
                continuation: { reloadContinuationData: { continuation: 'TOP_TOKEN' } }
              },
              {
                title: 'Live chat',
                selected: false,
                continuation: { reloadContinuationData: { continuation: 'LIVE_TOKEN' } }
              }
            ]
          }
        }
      }
    }
  };

  const picked = extractLiveChatContinuation(menuObj);
  assert.deepStrictEqual(picked, { continuation: 'LIVE_TOKEN', selected: false });

  const yt = new YouTubeConnector();
  assert.strictEqual(yt.setPollInterval(100), 500);
  assert.strictEqual(yt.setPollInterval(9000), 5000);
  assert.strictEqual(yt.setPollInterval(1250), 1250);
});

test('DonatorTracker ranks top donators and resets cleanly', () => {
  const tracker = new DonatorTracker();
  tracker.recordContribution('twitch', 'alice', 'Alice', 100, '100 Bits');
  tracker.recordContribution('tiktok', 'bob', 'Bob', 500, 'Galaxy');
  tracker.recordContribution('twitch', 'alice', 'Alice', 600, '600 Bits');
  tracker.recordContribution('kick', 'carol', 'Carol', 50, 'Gift');
  tracker.recordContribution('youtube', 'dave', 'Dave', 200, 'Super Chat');

  const board = tracker.getLeaderboard(10);
  assert.strictEqual(board[0].username, 'alice');
  assert.strictEqual(board[0].total, 700);
  assert.strictEqual(tracker.isTopDonator('twitch', 'alice', 3), true);
  assert.strictEqual(tracker.isTopDonator('kick', 'carol', 3), false);

  tracker.reset();
  assert.strictEqual(tracker.getLeaderboard().length, 0);
});

test('SilenceAwareChime fires only after silence threshold and resets timer on activity', () => {
  const chime = new SilenceAwareChime(20);
  assert.strictEqual(chime.shouldPlay(100000), true);  // first message after silence
  assert.strictEqual(chime.shouldPlay(105000), false); // 5s later -> suppressed
  assert.strictEqual(chime.shouldPlay(120000), false); // 15s since previous -> suppressed
  assert.strictEqual(chime.shouldPlay(140000), true);  // 20s since previous -> plays!
});

test('Viewer parsers handle Twitch, Kick, TikTok, and summed YouTube multi-streams', () => {
  assert.deepStrictEqual(
    parseTwitchGqlViewers({ data: { user: { stream: { viewersCount: 342 } } } }),
    { live: true, viewers: 342 }
  );
  assert.deepStrictEqual(
    parseTwitchGqlViewers({ data: { user: { stream: null } } }),
    { live: false, viewers: 0 }
  );

  assert.deepStrictEqual(
    parseKickChannelViewers({ livestream: { is_live: true, viewer_count: 128 } }),
    { live: true, viewers: 128 }
  );
  assert.deepStrictEqual(
    parseKickChannelViewers({ livestream: null }),
    { live: false, viewers: 0 }
  );

  assert.strictEqual(parseTikTokRoomViewers({ total: '89' }), 89);
  assert.strictEqual(parseTikTokRoomViewers({ viewerCount: 412 }), 412);

  assert.strictEqual(parseViewerCountString('1,234 watching now'), 1234);
  assert.strictEqual(parseViewerCountString('2.5K watching'), 2500);
  assert.strictEqual(
    parseYouTubeViewersFromMetadata({
      actions: [{ updateViewershipAction: { viewCount: { videoViewCountRenderer: { originalViewCount: '640' } } } }]
    }),
    640
  );

  const yt = new YouTubeConnector();
  yt.stopped = false;
  let lastViewers = null;
  yt.on('viewers', (v) => { lastViewers = v; });
  yt.streams.set('VID_LAND', { videoId: 'VID_LAND', viewers: 120 });
  yt.streams.set('VID_PORT', { videoId: 'VID_PORT', viewers: 85 });
  yt._emitCombinedViewers();
  assert.deepStrictEqual(lastViewers, {
    platform: 'youtube',
    live: true,
    viewers: 205,
    streamCount: 2
  });
});

test('TTS evaluator supports command/auto modes, role & platform filters, cooldowns, and text filters', () => {
  const baseTts = mergeSettings({
    tts: {
      enabled: true,
      platforms: { twitch: true, kick: false, youtube: true, tiktok: true },
      commandEnabled: true,
      commandPrefix: '!tts',
      commandRoles: { everyone: false, follower: true, sub: true, vip: true },
      autoEnabled: true,
      autoRoles: { everyone: false, vip: true, top_donator: true },
      userCooldownSeconds: 10,
      maxChars: 35,
      ignoreLinks: true,
      ignoreOtherCommands: true,
      ignoredUsers: 'badbot',
      blockedWords: 'spoiler'
    }
  }).tts;

  const cd = { lastGlobalAt: 0, byUser: new Map() };

  // Disabled by default check
  assert.strictEqual(
    evaluateTtsMessage({ platform: 'twitch', username: 'a', message: '!tts hi', badges: ['vip'] }, DEFAULT_SETTINGS.tts, cd, 1000).speak,
    false
  );

  // Command mode allowed for sub, strips prefix, strips links, formats username
  const r1 = evaluateTtsMessage(
    { platform: 'twitch', username: 'alice', displayName: 'Alice', badges: ['sub'], message: '!tts hello https://example.com world' },
    baseTts,
    cd,
    10000
  );
  assert.strictEqual(r1.speak, true);
  assert.strictEqual(r1.mode, 'command');
  assert.strictEqual(r1.text, 'Alice says hello world');

  // Cooldown blocks same user within 10s
  const rCd = evaluateTtsMessage(
    { platform: 'twitch', username: 'alice', displayName: 'Alice', badges: ['sub'], message: '!tts again' },
    baseTts,
    cd,
    15000
  );
  assert.strictEqual(rCd.speak, false);

  // Follower permission via isFollower
  const rFollower = evaluateTtsMessage(
    { platform: 'tiktok', username: 'fol', displayName: 'Fol', badges: [], isFollower: true, message: '!tts hey!' },
    baseTts,
    cd,
    16000
  );
  assert.strictEqual(rFollower.speak, true);

  // Unauthorized command user rejected
  const rNoRole = evaluateTtsMessage(
    { platform: 'twitch', username: 'rando', badges: [], message: '!tts nope' },
    baseTts,
    cd,
    17000
  );
  assert.strictEqual(rNoRole.speak, false);

  // Disabled platform rejected
  const rPlat = evaluateTtsMessage(
    { platform: 'kick', username: 'vipuser', badges: ['vip'], message: '!tts hi' },
    baseTts,
    cd,
    18000
  );
  assert.strictEqual(rPlat.speak, false);

  // Auto mode speaks VIP without command, skips other ! commands, and truncates long text
  const rAuto = evaluateTtsMessage(
    { platform: 'youtube', username: 'vipyt', displayName: 'VIPYT', badges: ['vip'], message: 'This is a very long automatic message for testing truncation' },
    baseTts,
    cd,
    19000
  );
  assert.strictEqual(rAuto.speak, true);
  assert.strictEqual(rAuto.mode, 'auto');
  assert.strictEqual(rAuto.text, 'VIPYT says This is a very long automatic messa');

  assert.strictEqual(
    evaluateTtsMessage({ platform: 'youtube', username: 'vip2', badges: ['vip'], message: '!uptime' }, baseTts, cd, 20000).speak,
    false
  );

  // Blocked word & ignored user
  assert.strictEqual(
    evaluateTtsMessage({ platform: 'twitch', username: 'vip3', badges: ['vip'], message: 'big SPOILER alert' }, baseTts, cd, 21000).speak,
    false
  );
  assert.strictEqual(
    evaluateTtsMessage({ platform: 'twitch', username: 'BadBot', badges: ['vip'], message: 'hi' }, baseTts, cd, 22000).speak,
    false
  );

  // Strip numbers from username (off by default, strips digits when enabled)
  const numPreserved = evaluateTtsMessage(
    { platform: 'twitch', username: 'justjade2007', displayName: 'JustJade2007', badges: ['vip'], message: 'hello' },
    baseTts,
    cd,
    23000
  );
  assert.strictEqual(numPreserved.speak, true);
  assert.strictEqual(numPreserved.text, 'JustJade2007 says hello');

  const stripNumsTts = { ...baseTts, stripUsernameNumbers: true };
  const numStripped = evaluateTtsMessage(
    { platform: 'twitch', username: 'justjade2007', displayName: 'JustJade2007', badges: ['vip'], message: 'hello' },
    stripNumsTts,
    { lastGlobalAt: 0, byUser: new Map() },
    24000
  );
  assert.strictEqual(numStripped.speak, true);
  assert.strictEqual(numStripped.text, 'JustJade says hello');

  const allDigitsStripped = evaluateTtsMessage(
    { platform: 'twitch', username: '12345', displayName: '12345', badges: ['vip'], message: 'hi' },
    stripNumsTts,
    { lastGlobalAt: 0, byUser: new Map() },
    25000
  );
  assert.strictEqual(allDigitsStripped.speak, true);
  assert.strictEqual(allDigitsStripped.text, 'Someone says hi');

  // Emotes & emojis are stripped from TTS speech
  const emoteTextRes = evaluateTtsMessage(
    {
      platform: 'twitch',
      username: 'emoteuser',
      displayName: 'EmoteUser',
      badges: ['vip'],
      message: '🔥 Kappa hello :KEKW: 😂🎉 world',
      messageParts: [
        { type: 'text', text: '🔥 ' },
        { type: 'emote', name: 'Kappa', url: 'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0' },
        { type: 'text', text: ' hello :KEKW: 😂🎉 world' }
      ]
    },
    baseTts,
    { lastGlobalAt: 0, byUser: new Map() },
    26000
  );
  assert.strictEqual(emoteTextRes.speak, true);
  assert.strictEqual(emoteTextRes.text, 'EmoteUser says hello world');

  const emoteOnlyRes = evaluateTtsMessage(
    {
      platform: 'twitch',
      username: 'emoteonly',
      displayName: 'EmoteOnly',
      badges: ['vip'],
      message: 'Kappa 🔥😂',
      messageParts: [
        { type: 'emote', name: 'Kappa', url: 'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0' },
        { type: 'text', text: ' 🔥😂' }
      ]
    },
    baseTts,
    { lastGlobalAt: 0, byUser: new Map() },
    27000
  );
  assert.strictEqual(emoteOnlyRes.speak, false);
  assert.strictEqual(emoteOnlyRes.reason, 'empty-after-strip');
});

test('extractLiveStreamsFromHtml detects modern lockupViewModel live Landscape and Portrait cards while ignoring VODs and upcoming', () => {
  const ytInitialData = {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [{
          tabRenderer: {
            content: {
              richGridRenderer: {
                contents: [
                  {
                    richItemRenderer: {
                      content: {
                        lockupViewModel: {
                          contentId: 'LOCKUP_LAND1',
                          contentImage: {
                            thumbnailViewModel: {
                              overlays: [{
                                thumbnailBottomOverlayViewModel: {
                                  badges: [{ thumbnailBadgeViewModel: { text: 'LIVE', badgeStyle: 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE' } }]
                                }
                              }]
                            }
                          },
                          metadata: {
                            lockupMetadataViewModel: {
                              title: { content: 'Main Broadcast' },
                              metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: '1.2K watching' } }] }] } }
                            }
                          }
                        }
                      }
                    }
                  },
                  {
                    richItemRenderer: {
                      content: {
                        lockupViewModel: {
                          contentId: 'LOCKUP_PORT2',
                          contentImage: {
                            thumbnailViewModel: {
                              overlays: [{
                                thumbnailBottomOverlayViewModel: {
                                  badges: [{ thumbnailBadgeViewModel: { text: 'LIVE', badgeStyle: 'THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE' } }]
                                }
                              }]
                            }
                          },
                          metadata: {
                            lockupMetadataViewModel: {
                              title: { content: 'Stream - Portrait' },
                              metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: '450 watching' } }] }] } }
                            }
                          }
                        }
                      }
                    }
                  },
                  {
                    richItemRenderer: {
                      content: {
                        lockupViewModel: {
                          contentId: 'LOCKUP_VOD3',
                          contentImage: {
                            thumbnailViewModel: {
                              overlays: [{
                                thumbnailBottomOverlayViewModel: {
                                  badges: [{ thumbnailBadgeViewModel: { text: '2:10:00', badgeStyle: 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT' } }]
                                }
                              }]
                            }
                          },
                          metadata: {
                            lockupMetadataViewModel: {
                              title: { content: 'Old VOD' },
                              metadata: { contentMetadataViewModel: { metadataRows: [{ metadataParts: [{ text: { content: '10K' } }, { text: { content: 'Streamed 2d ago' } }] }] } }
                            }
                          }
                        }
                      }
                    }
                  },
                  {
                    richItemRenderer: {
                      content: {
                        lockupViewModel: {
                          contentId: 'LOCKUP_UPC4',
                          contentImage: {
                            thumbnailViewModel: {
                              overlays: [{
                                thumbnailBottomOverlayViewModel: {
                                  badges: [{ thumbnailBadgeViewModel: { text: 'UPCOMING', badgeStyle: 'THUMBNAIL_OVERLAY_BADGE_STYLE_UPCOMING' } }]
                                }
                              }]
                            }
                          },
                          metadata: {
                            lockupMetadataViewModel: {
                              title: { content: 'Scheduled Portrait' },
                              metadata: { contentMetadataViewModel: { metadataRows: [] } }
                            }
                          }
                        }
                      }
                    }
                  }
                ]
              }
            }
          }
        }]
      }
    }
  };

  const html = `<html><script>var ytInitialData = ${JSON.stringify(ytInitialData)};</script></html>`;
  const streams = extractLiveStreamsFromHtml(html);

  assert.strictEqual(streams.length, 2);
  assert.deepStrictEqual(streams[0], { videoId: 'LOCKUP_LAND1', title: 'Main Broadcast', isPortrait: false, viewers: 1200 });
  assert.deepStrictEqual(streams[1], { videoId: 'LOCKUP_PORT2', title: 'Stream - Portrait', isPortrait: true, viewers: 450 });
});

test('Regulars helper matches usernames across configured platforms and resolves separate Regular/VIP highlights', () => {
  const entries = [
    { id: 'r1', username: 'LoyaltyFan', platforms: ['twitch', 'youtube'] },
    { id: 'r2', username: 'TikTokPal', platforms: ['tiktok'] }
  ];

  assert.strictEqual(isRegularUser({ platform: 'twitch', username: 'loyaltyfan' }, entries), true);
  assert.strictEqual(isRegularUser({ platform: 'youtube', displayName: '@LoyaltyFan' }, entries), true);
  assert.strictEqual(isRegularUser({ platform: 'kick', username: 'loyaltyfan' }, entries), false);
  assert.strictEqual(isRegularUser({ platform: 'tiktok', username: 'tiktokpal' }, entries), true);

  const regOnly = {
    entries,
    highlightEnabled: true,
    highlightColor: '#14b8a6',
    highlightOpacity: 0.24,
    vipHighlightEnabled: false,
    vipHighlightColor: '#ec4899',
    vipHighlightOpacity: 0.24
  };
  assert.strictEqual(
    resolveMessageHighlight({ platform: 'twitch', username: 'loyaltyfan', badges: [] }, regOnly).kind,
    'regular'
  );
  assert.strictEqual(
    resolveMessageHighlight({ platform: 'twitch', username: 'somevip', badges: ['vip'] }, regOnly).active,
    false
  );

  const vipOnRegOff = { ...regOnly, highlightEnabled: false, vipHighlightEnabled: true };
  assert.strictEqual(
    resolveMessageHighlight({ platform: 'twitch', username: 'loyaltyfan', badges: [] }, vipOnRegOff).active,
    false
  );
  assert.strictEqual(
    resolveMessageHighlight({ platform: 'twitch', username: 'somevip', badges: ['vip'] }, vipOnRegOff).kind,
    'vip'
  );

  const ttsCfg = mergeSettings({
    tts: { enabled: true, commandEnabled: true, commandRoles: { regular: true, everyone: false } }
  }).tts;
  const ttsRes = evaluateTtsMessage(
    { platform: 'twitch', username: 'loyaltyfan', displayName: 'LoyaltyFan', badges: ['regular'], message: '!tts hello' },
    ttsCfg,
    { lastGlobalAt: 0, byUser: new Map() },
    5000
  );
  assert.strictEqual(ttsRes.speak, true);
});

test('extractLiveVideoFromWatchHtml ignores comments sort menu and watch header stub, picking liveChatRenderer continuation', () => {
  const watchInitialData = {
    contents: {
      twoColumnWatchNextResults: {
        results: {
          results: {
            contents: [{
              itemSectionRenderer: {
                header: [{
                  commentsHeaderRenderer: {
                    sortMenu: {
                      sortFilterSubMenuRenderer: {
                        subMenuItems: [
                          { title: 'Top comments', selected: true, continuation: { reloadContinuationData: { continuation: 'COMMENTS_TOP_TOKEN' } } },
                          { title: 'Newest first', selected: false, continuation: { reloadContinuationData: { continuation: 'COMMENTS_NEWEST_TOKEN' } } }
                        ]
                      }
                    }
                  }
                }]
              }
            }]
          }
        },
        conversationBar: {
          liveChatRenderer: {
            continuations: [{ reloadContinuationData: { continuation: 'REAL_INITIAL_CHAT_TOKEN' } }],
            header: {
              liveChatHeaderRenderer: {
                viewSelector: {
                  sortFilterSubMenuRenderer: {
                    subMenuItems: [
                      { title: 'Top chat', selected: true, continuation: { reloadContinuationData: { continuation: 'WATCH_STUB_TOP' } } },
                      { title: 'Live chat', selected: false, continuation: { reloadContinuationData: { continuation: 'WATCH_STUB_LIVE' } } }
                    ]
                  }
                }
              }
            }
          }
        }
      }
    }
  };

  assert.strictEqual(extractLiveChatContinuation(watchInitialData.contents.twoColumnWatchNextResults.results), null);

  const html = `<html><head><title>Sample Live Stream - YouTube</title></head><script>"INNERTUBE_API_KEY":"TEST_KEY","INNERTUBE_CLIENT_VERSION":"2.2026","videoId":"ABCD1234567"; var ytInitialData = ${JSON.stringify(watchInitialData)};</script></html>`;
  const info = extractLiveVideoFromWatchHtml(html);
  assert.ok(info);
  assert.strictEqual(info.continuation, 'REAL_INITIAL_CHAT_TOKEN');
  assert.strictEqual(info.switchedToLiveChat, false);
});

test('extractChangelogSection parses exact version, handles v-prefix and CRLF, and falls back cleanly', () => {
  const sample = [
    '# Changelog',
    '',
    '## [0.2.0] - 2026-12-11',
    '### Added',
    '- Newer feature',
    '',
    '## [0.1.11] - 2026-12-10',
    '### Fixed',
    '- Bug fix A',
    '- Bug fix B',
    '',
    '## [0.1.10] - 2026-12-10',
    '### Fixed',
    '- Older fix'
  ].join('\r\n');

  const exact = extractChangelogSection(sample, '0.1.11');
  assert.strictEqual(exact, '### Fixed\n- Bug fix A\n- Bug fix B');

  const prefixed = extractChangelogSection(sample, 'v0.1.10');
  assert.strictEqual(prefixed, '### Fixed\n- Older fix');

  const fallback = extractChangelogSection(sample, '9.9.9');
  assert.strictEqual(fallback, '### Added\n- Newer feature');

  const emptyFallback = extractChangelogSection('', '1.2.3');
  assert.strictEqual(emptyFallback, 'Release v1.2.3.');

  const realChangelog = fs.readFileSync(path.join(__dirname, '..', 'CHANGELOG.md'), 'utf8');
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  const realNotes = extractChangelogSection(realChangelog, pkg.version);
  assert.ok(realNotes.length > 0 && realNotes.includes('### Added'));
});

test('parsePlatformUsernames handles legacy string, comma-separated lists, arrays, and deduplication', () => {
  assert.deepStrictEqual(parsePlatformUsernames({ username: 'Alice' }), ['Alice']);
  assert.deepStrictEqual(parsePlatformUsernames({ username: 'Alice, bob, ALICE,  carol ' }), ['Alice', 'bob', 'carol']);
  assert.deepStrictEqual(parsePlatformUsernames({ usernames: ['Alpha', 'alpha', 'Beta'], username: 'ignored' }), ['Alpha', 'Beta']);
  assert.deepStrictEqual(parsePlatformUsernames({ username: '', usernames: [] }), []);
});

test('ConnectorManager aggregates multi-channel status and sums viewer counts per platform', () => {
  const mgr = new ConnectorManager();
  mgr.platformPools.twitch.set('chan1', {});
  mgr.platformPools.twitch.set('chan2', {});
  mgr.channelStatuses.twitch.set('chan1', { platform: 'twitch', state: 'connected', message: 'Connected to #chan1' });
  mgr.channelStatuses.twitch.set('chan2', { platform: 'twitch', state: 'connecting', message: 'Connecting...' });
  mgr._recomputePlatformStatus('twitch');
  assert.strictEqual(mgr.statuses.twitch.state, 'connected');
  assert.strictEqual(mgr.statuses.twitch.message, '1/2 connected');

  mgr.channelStatuses.twitch.set('chan2', { platform: 'twitch', state: 'connected', message: 'Connected to #chan2' });
  mgr._recomputePlatformStatus('twitch');
  assert.strictEqual(mgr.statuses.twitch.message, 'Connected (2/2)');

  mgr.channelViewers.twitch.set('chan1', { viewers: 120, live: true });
  mgr.channelViewers.twitch.set('chan2', { viewers: 80, live: true });
  mgr._recomputePlatformViewers('twitch');
  assert.deepStrictEqual(mgr.viewers.twitch, { viewers: 200, live: true });
  assert.strictEqual(mgr.getViewers().total, 200);
});

test('Emote messageParts parsers handle Twitch, Kick, YouTube, and TikTok emotes and emojis', () => {
  const twParts = parseTwitchMessageParts('🔥 Kappa hi', '25:2-6');
  assert.deepStrictEqual(twParts, [
    { type: 'text', text: '🔥 ' },
    { type: 'emote', name: 'Kappa', url: 'https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0' },
    { type: 'text', text: ' hi' }
  ]);

  const kickParts = parseKickMessageParts('Hello [emote:12345:KEKW]!');
  assert.deepStrictEqual(kickParts, [
    { type: 'text', text: 'Hello ' },
    { type: 'emote', name: ':KEKW:', url: 'https://files.kick.com/emotes/12345/fullsize' },
    { type: 'text', text: '!' }
  ]);

  const ytParts = runsToParts({
    runs: [
      { text: 'GG ' },
      {
        emoji: {
          shortcuts: [':gg:'],
          image: { thumbnails: [{ url: 'https://yt3.ggpht.com/small' }, { url: 'https://yt3.ggpht.com/large' }] }
        }
      },
      { emoji: { emojiId: '🎉' } }
    ]
  });
  assert.deepStrictEqual(ytParts, [
    { type: 'text', text: 'GG ' },
    { type: 'emote', name: ':gg:', url: 'https://yt3.ggpht.com/large' },
    { type: 'text', text: '🎉' }
  ]);

  const ttParts = parseTikTokMessageParts('Nice!', [
    { emote: { emoteId: 'tt_smile', image: { imageUrl: 'https://p16-webcast.tiktokcdn.com/smile.png' } } }
  ]);
  assert.deepStrictEqual(ttParts, [
    { type: 'text', text: 'Nice!' },
    { type: 'text', text: ' ' },
    { type: 'emote', name: 'tt_smile', url: 'https://p16-webcast.tiktokcdn.com/smile.png' }
  ]);
});

console.log(`\nAll ${passed} tests passed.`);
