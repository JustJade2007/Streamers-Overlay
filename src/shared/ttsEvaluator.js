(function (root) {
  'use strict';

  function parseCsvList(csv) {
    return String(csv || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  }

  function userMatchesRoles(msg, rolesCfg) {
    if (!rolesCfg || typeof rolesCfg !== 'object') return false;
    if (rolesCfg.everyone) return true;
    if (rolesCfg.follower && msg?.isFollower) return true;
    const badges = Array.isArray(msg?.badges) ? msg.badges : [];
    for (const badge of badges) {
      if (rolesCfg[badge] === true) return true;
    }
    return false;
  }

  function stripEmotesAndEmojis(text) {
    return String(text || '')
      .replace(/\[emote:\d+:[^\]]+\]/gi, ' ')
      .replace(/(?:^|\s):[a-zA-Z0-9_+-]{2,}:(?=\s|$)/g, ' ')
      .replace(/\p{Extended_Pictographic}(?:\uFE0F|\uFE0E|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*/gu, ' ')
      .replace(/[\u{1F1E6}-\u{1F1FF}]{2}/gu, ' ')
      .replace(/[0-9#*]\uFE0F?\u20E3/gu, ' ')
      .replace(/[\uFE0F\u200D]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function extractSpokenBaseText(msg) {
    if (Array.isArray(msg?.messageParts) && msg.messageParts.length > 0) {
      return msg.messageParts
        .filter((p) => p && p.type !== 'emote' && typeof p.text === 'string')
        .map((p) => p.text)
        .join('');
    }
    return String(msg?.message || '');
  }

  function formatSpokenText(msg, cleanText, ttsSettings) {
    if (!ttsSettings.readUsername) return cleanText;
    const template = String(ttsSettings.usernameTemplate || '{user} says {message}');
    let userLabel = String(msg?.displayName || msg?.username || 'Someone');
    if (ttsSettings.stripUsernameNumbers) {
      userLabel = userLabel.replace(/\d+/g, '').replace(/\s+/g, ' ').trim() || 'Someone';
    }
    const platformLabel = String(msg?.platform || '').trim();
    return template
      .replace(/\{user\}/gi, userLabel)
      .replace(/\{platform\}/gi, platformLabel)
      .replace(/\{message\}/gi, cleanText)
      .trim();
  }

  function evaluateTtsMessage(msg, ttsSettings, cooldownState, now = Date.now()) {
    if (!ttsSettings?.enabled) return { speak: false, reason: 'disabled' };
    if (!msg || !msg.platform) return { speak: false, reason: 'invalid' };
    if (!ttsSettings.platforms?.[msg.platform]) return { speak: false, reason: 'platform' };

    const ignored = parseCsvList(ttsSettings.ignoredUsers);
    const uname = String(msg.username || '').trim().toLowerCase();
    const dname = String(msg.displayName || '').trim().toLowerCase();
    if (ignored.includes(uname) || ignored.includes(dname)) {
      return { speak: false, reason: 'ignored-user' };
    }

    let rawText = extractSpokenBaseText(msg).trim();
    if (!rawText) return { speak: false, reason: 'empty' };

    let mode = null;
    const prefix = String(ttsSettings.commandPrefix || '!tts').trim();

    if (ttsSettings.commandEnabled && prefix) {
      const lowerRaw = rawText.toLowerCase();
      const lowerPrefix = prefix.toLowerCase();
      if (lowerRaw.startsWith(lowerPrefix)) {
        const afterPrefix = rawText.slice(prefix.length);
        if (afterPrefix.length === 0 || /^\s/.test(afterPrefix)) {
          if (!userMatchesRoles(msg, ttsSettings.commandRoles)) {
            return { speak: false, reason: 'command-role' };
          }
          rawText = afterPrefix.trim();
          mode = 'command';
        }
      }
    }

    if (!mode && ttsSettings.autoEnabled) {
      if (ttsSettings.ignoreOtherCommands && rawText.startsWith('!')) {
        return { speak: false, reason: 'other-command' };
      }
      if (!userMatchesRoles(msg, ttsSettings.autoRoles)) {
        return { speak: false, reason: 'auto-role' };
      }
      mode = 'auto';
    }

    if (!mode) {
      return { speak: false, reason: 'no-match' };
    }

    if (ttsSettings.ignoreLinks) {
      rawText = rawText
        .replace(/https?:\/\/\S+/gi, '')
        .replace(/\bwww\.\S+/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
    }

    rawText = stripEmotesAndEmojis(rawText);
    if (!rawText) return { speak: false, reason: 'empty-after-strip' };

    const blocked = parseCsvList(ttsSettings.blockedWords);
    const lowerClean = rawText.toLowerCase();
    for (const word of blocked) {
      if (lowerClean.includes(word)) {
        return { speak: false, reason: 'blocked-word' };
      }
    }

    if (cooldownState) {
      const globalCdMs = Math.max(0, Number(ttsSettings.globalCooldownSeconds) || 0) * 1000;
      if (globalCdMs > 0 && cooldownState.lastGlobalAt && now - cooldownState.lastGlobalAt < globalCdMs) {
        return { speak: false, reason: 'global-cooldown' };
      }

      const userCdMs = Math.max(0, Number(ttsSettings.userCooldownSeconds) || 0) * 1000;
      const userKey = `${msg.platform}:${uname || dname}`;
      const lastUserAt = cooldownState.byUser?.get(userKey) || 0;
      if (userCdMs > 0 && lastUserAt && now - lastUserAt < userCdMs) {
        return { speak: false, reason: 'user-cooldown' };
      }

      cooldownState.lastGlobalAt = now;
      if (cooldownState.byUser) {
        cooldownState.byUser.set(userKey, now);
      }
    }

    const maxChars = Math.max(20, Number(ttsSettings.maxChars) || 240);
    if (rawText.length > maxChars) {
      rawText = rawText.slice(0, maxChars).trim();
    }

    return {
      speak: true,
      mode,
      text: formatSpokenText(msg, rawText, ttsSettings)
    };
  }

  const exported = {
    userMatchesRoles,
    evaluateTtsMessage,
    formatSpokenText,
    stripEmotesAndEmojis,
    parseCsvList
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    root.TtsEvaluator = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
