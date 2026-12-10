'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { DEFAULT_ICONS, DEFAULT_SETTINGS, mergeSettings } = require('../src/shared/defaults');
const { extractChangelogSection } = require('../scripts/extract-release-notes');
const { evaluateTtsMessage } = require('../src/shared/ttsEvaluator');
const { isRegularUser, resolveMessageHighlight } = require('../src/shared/regularsHelper');
const { DonatorTracker } = require('../src/core/donatorTracker');
const { parseIrcLine, handleIrcMessage, parseTwitchGqlViewers } = require('../src/connectors/twitch');
const { parseKickPusherFrame, parseKickChannelViewers } = require('../src/connectors/kick');
const {
  YouTubeConnector,
  parseYouTubeActions,
  extractLiveStreamsFromHtml,
  extractLiveVideoFromWatchHtml,
  extractLiveChatContinuation,
  parseViewerCountString,
  parseYouTubeViewersFromMetadata,
  isPortraitTitle
} = require('../src/connectors/youtube');
const { parseTikTokRoomViewers } = require('../src/connectors/tiktok');
const { SilenceAwareChime } = require('../src/renderer/shared/soundEngine');

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  APP_ID,
  GITHUB_REPO,
  EXECUTABLE_NAME,
  verifyEd25519Bytes,
  computeBufferSha256,
  compareSemVer,
  isNewerVersion,
  validateReleaseManifest,
  selectLatestVerifiedRelease,
  detectPortableContext,
  syncLauncherInstalledRecord
} = require('../src/main/jadeUpdater');

let passed = 0;
const asyncTests = [];
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}
function testAsync(name, fn) {
  asyncTests.push({ name, fn });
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

test('jadeUpdater verifyEd25519Bytes verifies valid signatures and rejects tampered data, wrong keys, and bad base64', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' });
  const rawPubBase64 = spkiDer.subarray(spkiDer.length - 32).toString('base64');

  const payload = Buffer.from(JSON.stringify({ appId: APP_ID, version: '0.1.11' }), 'utf8');
  const sigBase64 = crypto.sign(null, payload, privateKey).toString('base64');

  assert.strictEqual(verifyEd25519Bytes(payload, sigBase64, rawPubBase64), true);

  const tampered = Buffer.from(JSON.stringify({ appId: APP_ID, version: '0.1.12' }), 'utf8');
  assert.strictEqual(verifyEd25519Bytes(tampered, sigBase64, rawPubBase64), false);

  const { publicKey: otherPub } = crypto.generateKeyPairSync('ed25519');
  const otherDer = otherPub.export({ format: 'der', type: 'spki' });
  const otherPubBase64 = otherDer.subarray(otherDer.length - 32).toString('base64');
  assert.strictEqual(verifyEd25519Bytes(payload, sigBase64, otherPubBase64), false);

  assert.strictEqual(verifyEd25519Bytes(payload, 'not-valid-base64!!!', rawPubBase64), false);
  assert.strictEqual(verifyEd25519Bytes(payload, sigBase64, 'short'), false);
});

test('jadeUpdater SemVer comparison handles v-prefix, prereleases, and anti-downgrade ordering', () => {
  assert.strictEqual(compareSemVer('v0.1.11', '0.1.10'), 1);
  assert.strictEqual(compareSemVer('0.1.10', 'v0.1.10'), 0);
  assert.strictEqual(compareSemVer('0.1.9', '0.1.10'), -1);
  assert.strictEqual(compareSemVer('0.2.0', '0.2.0-beta.1'), 1);
  assert.strictEqual(compareSemVer('0.2.0-beta.2', '0.2.0-beta.1'), 1);
  assert.strictEqual(compareSemVer('0.2.0-alpha', '0.2.0-1'), 1);
  assert.strictEqual(isNewerVersion('0.1.11', '0.1.10'), true);
  assert.strictEqual(isNewerVersion('0.1.10', '0.1.10'), false);
  assert.strictEqual(isNewerVersion('0.1.9', '0.1.10'), false);
});

test('jadeUpdater validateReleaseManifest enforces app, repo, exe, hash, and channel binding', () => {
  const validSha = 'a'.repeat(64);
  const base = {
    schemaVersion: 1,
    appId: APP_ID,
    repo: GITHUB_REPO,
    version: '0.1.11',
    channel: 'stable',
    executableName: EXECUTABLE_NAME,
    assetName: EXECUTABLE_NAME,
    sha256: validSha
  };
  assert.strictEqual(validateReleaseManifest(base), true);
  assert.strictEqual(validateReleaseManifest({ ...base, appId: 'other-app' }), false);
  assert.strictEqual(validateReleaseManifest({ ...base, repo: 'someone/else' }), false);
  assert.strictEqual(validateReleaseManifest({ ...base, executableName: '../evil.exe' }), false);
  assert.strictEqual(validateReleaseManifest({ ...base, sha256: 'bad' }), false);
  assert.strictEqual(validateReleaseManifest({ ...base, channel: 'preRelease' }, { channel: 'stable' }), false);
});

testAsync('jadeUpdater selectLatestVerifiedRelease filters invalid releases and picks highest verified SemVer', async () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' });
  const pubBase64 = spkiDer.subarray(spkiDer.length - 32).toString('base64');

  const signManifest = (obj) => {
    const raw = Buffer.from(JSON.stringify(obj), 'utf8');
    const sig = crypto.sign(null, raw, privateKey).toString('base64');
    return { raw, sig };
  };

  const rel1 = signManifest({
    schemaVersion: 1,
    appId: APP_ID,
    repo: GITHUB_REPO,
    version: '0.1.11',
    channel: 'stable',
    executableName: EXECUTABLE_NAME,
    assetName: EXECUTABLE_NAME,
    sha256: computeBufferSha256(Buffer.from('exe-11'))
  });
  const rel2 = signManifest({
    schemaVersion: 1,
    appId: APP_ID,
    repo: GITHUB_REPO,
    version: '0.1.12',
    channel: 'stable',
    executableName: EXECUTABLE_NAME,
    assetName: EXECUTABLE_NAME,
    sha256: computeBufferSha256(Buffer.from('exe-12'))
  });
  const relBadApp = signManifest({
    schemaVersion: 1,
    appId: 'wrong-app',
    repo: GITHUB_REPO,
    version: '9.9.9',
    channel: 'stable',
    executableName: EXECUTABLE_NAME,
    assetName: EXECUTABLE_NAME,
    sha256: computeBufferSha256(Buffer.from('exe-999'))
  });

  const bytesMap = new Map([
    ['https://example.com/r1/jade-release.json', rel1.raw],
    ['https://example.com/r2/jade-release.json', rel2.raw],
    ['https://example.com/rbad/jade-release.json', relBadApp.raw]
  ]);
  const textMap = new Map([
    ['https://example.com/r1/jade-release.json.sig', rel1.sig],
    ['https://example.com/r2/jade-release.json.sig', 'tampered-sig'],
    ['https://example.com/rbad/jade-release.json.sig', relBadApp.sig]
  ]);

  const rawReleases = [
    {
      tag_name: 'v0.1.12',
      prerelease: false,
      draft: false,
      assets: [
        { name: 'jade-release.json', browser_download_url: 'https://example.com/r2/jade-release.json' },
        { name: 'jade-release.json.sig', browser_download_url: 'https://example.com/r2/jade-release.json.sig' },
        { name: EXECUTABLE_NAME, browser_download_url: 'https://example.com/r2/StreamChatOverlay.exe' }
      ]
    },
    {
      tag_name: 'v9.9.9',
      prerelease: false,
      draft: false,
      assets: [
        { name: 'jade-release.json', browser_download_url: 'https://example.com/rbad/jade-release.json' },
        { name: 'jade-release.json.sig', browser_download_url: 'https://example.com/rbad/jade-release.json.sig' },
        { name: EXECUTABLE_NAME, browser_download_url: 'https://example.com/rbad/StreamChatOverlay.exe' }
      ]
    },
    {
      tag_name: 'v0.1.11',
      prerelease: false,
      draft: false,
      assets: [
        { name: 'jade-release.json', browser_download_url: 'https://example.com/r1/jade-release.json' },
        { name: 'jade-release.json.sig', browser_download_url: 'https://example.com/r1/jade-release.json.sig' },
        { name: EXECUTABLE_NAME, browser_download_url: 'https://example.com/r1/StreamChatOverlay.exe' }
      ]
    }
  ];

  const picked = await selectLatestVerifiedRelease(rawReleases, {
    fetchBytes: async (u) => bytesMap.get(u),
    fetchText: async (u) => textMap.get(u),
    publicKeyBase64: pubBase64
  });

  assert.ok(picked);
  assert.strictEqual(picked.manifest.version, '0.1.11');
  assert.strictEqual(picked.exeDownloadUrl, 'https://example.com/r1/StreamChatOverlay.exe');
});

test('jadeUpdater detectPortableContext and syncLauncherInstalledRecord work in isolated directories', () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'jade-updater-test-'));
  try {
    const appDir = path.join(tmpRoot, 'Apps', APP_ID);
    fs.mkdirSync(appDir, { recursive: true });
    const exePath = path.join(appDir, EXECUTABLE_NAME);
    fs.writeFileSync(exePath, 'dummy');

    const ctxNoWrap = detectPortableContext({
      PORTABLE_EXECUTABLE_FILE: exePath,
      PORTABLE_EXECUTABLE_DIR: appDir
    });
    assert.strictEqual(ctxNoWrap.isPortable, true);
    assert.strictEqual(ctxNoWrap.hasJadeUpdater, false);
    assert.strictEqual(ctxNoWrap.hasWrappedManifest, false);

    fs.writeFileSync(path.join(appDir, 'JadeUpdater.exe'), 'dummy');
    fs.writeFileSync(path.join(appDir, 'app.jade.json'), '{}');
    fs.writeFileSync(path.join(appDir, 'app.jade.json.sig'), 'sig');
    const ctxWrapped = detectPortableContext({
      PORTABLE_EXECUTABLE_FILE: exePath,
      PORTABLE_EXECUTABLE_DIR: appDir
    });
    assert.strictEqual(ctxWrapped.hasJadeUpdater, true);
    assert.strictEqual(ctxWrapped.hasWrappedManifest, true);

    const localAppData = path.join(tmpRoot, 'LocalAppData');
    const jadeDir = path.join(localAppData, 'JustJade');
    fs.mkdirSync(jadeDir, { recursive: true });
    const installedJson = path.join(jadeDir, 'installed.json');
    fs.writeFileSync(installedJson, JSON.stringify([
      {
        appId: APP_ID,
        name: 'Stream Chat Overlay',
        installDirectory: appDir,
        installedVersion: '0.1.10',
        sha256: '0'.repeat(64)
      }
    ], null, 2));

    const newSha = 'b'.repeat(64);
    const updated = syncLauncherInstalledRecord({
      appId: APP_ID,
      appDir,
      version: '0.1.11',
      sha256: newSha,
      localAppData
    });
    assert.strictEqual(updated, true);

    const after = JSON.parse(fs.readFileSync(installedJson, 'utf8'));
    assert.strictEqual(after[0].installedVersion, '0.1.11');
    assert.strictEqual(after[0].sha256, newSha);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

(async () => {
  for (const item of asyncTests) {
    await item.fn();
    passed += 1;
    console.log(`PASS: ${item.name}`);
  }
  console.log(`\nAll ${passed} tests passed.`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
