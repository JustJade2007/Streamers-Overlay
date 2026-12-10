(function (root) {
  'use strict';

  /**
   * Tracks silence duration between incoming messages so a subtle chime
   * only plays after silenceSeconds+ of inactivity.
   */
  class SilenceAwareChime {
    constructor(silenceSeconds = 20) {
      this.silenceSeconds = Math.max(0, Number(silenceSeconds) || 0);
      this.lastMessageAt = 0;
    }

    setSilenceSeconds(seconds) {
      this.silenceSeconds = Math.max(0, Number(seconds) || 0);
    }

    shouldPlay(now = Date.now()) {
      const thresholdMs = this.silenceSeconds * 1000;
      const elapsed = this.lastMessageAt === 0 ? Infinity : now - this.lastMessageAt;
      this.lastMessageAt = now;
      return elapsed >= thresholdMs;
    }

    reset() {
      this.lastMessageAt = 0;
    }
  }

  const CHAT_PRESETS = [
    { id: 'soft-chime', label: 'Soft Chime' },
    { id: 'gentle-bell', label: 'Gentle Bell' },
    { id: 'warm-pluck', label: 'Warm Pluck' },
    { id: 'subtle-pop', label: 'Subtle Pop' },
    { id: 'crystal-drop', label: 'Crystal Drop' }
  ];

  const ALERT_PRESETS = [
    { id: 'sparkle', label: 'Sparkle' },
    { id: 'chime-up', label: 'Chime Up' },
    { id: 'level-up', label: 'Level Up' },
    { id: 'fanfare-soft', label: 'Soft Fanfare' },
    { id: 'soft-bell', label: 'Soft Bell' }
  ];

  let audioCtx = null;

  function getAudioContext() {
    if (typeof window === 'undefined') return null;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) {
      audioCtx = new Ctx();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(ctx, freq, startOffset, duration, type, peakGain) {
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, peakGain), now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function playPreset(preset, volume = 0.35) {
    const ctx = getAudioContext();
    if (!ctx) return;
    const v = Math.min(1, Math.max(0, Number(volume) || 0.35)) * 0.35;

    switch (preset) {
      case 'gentle-bell':
        playTone(ctx, 784, 0, 0.36, 'sine', v);
        playTone(ctx, 1175, 0.02, 0.28, 'sine', v * 0.45);
        break;
      case 'warm-pluck':
        playTone(ctx, 523.25, 0, 0.16, 'triangle', v * 0.9);
        playTone(ctx, 659.25, 0.07, 0.2, 'triangle', v * 0.75);
        break;
      case 'subtle-pop':
        playTone(ctx, 440, 0, 0.09, 'sine', v * 0.85);
        playTone(ctx, 660, 0.04, 0.1, 'sine', v * 0.65);
        break;
      case 'crystal-drop':
        playTone(ctx, 1046.5, 0, 0.18, 'sine', v * 0.65);
        playTone(ctx, 1318.5, 0.06, 0.24, 'sine', v * 0.55);
        break;
      case 'sparkle':
        playTone(ctx, 659.25, 0, 0.16, 'sine', v * 0.8);
        playTone(ctx, 880, 0.07, 0.18, 'sine', v * 0.8);
        playTone(ctx, 1318.5, 0.14, 0.28, 'sine', v * 0.85);
        break;
      case 'chime-up':
        playTone(ctx, 523.25, 0, 0.14, 'triangle', v * 0.85);
        playTone(ctx, 659.25, 0.08, 0.14, 'triangle', v * 0.85);
        playTone(ctx, 783.99, 0.16, 0.22, 'triangle', v * 0.9);
        break;
      case 'level-up':
        playTone(ctx, 587.33, 0, 0.12, 'sine', v * 0.85);
        playTone(ctx, 739.99, 0.08, 0.12, 'sine', v * 0.85);
        playTone(ctx, 880, 0.16, 0.14, 'sine', v * 0.9);
        playTone(ctx, 1174.66, 0.24, 0.3, 'sine', v);
        break;
      case 'fanfare-soft':
        playTone(ctx, 523.25, 0, 0.18, 'triangle', v * 0.8);
        playTone(ctx, 783.99, 0.11, 0.28, 'triangle', v * 0.9);
        playTone(ctx, 1046.5, 0.22, 0.36, 'sine', v * 0.95);
        break;
      case 'soft-bell':
        playTone(ctx, 880, 0, 0.38, 'sine', v * 0.9);
        break;
      case 'soft-chime':
      default:
        playTone(ctx, 659.25, 0, 0.22, 'sine', v * 0.85);
        playTone(ctx, 880, 0.08, 0.26, 'sine', v * 0.7);
        break;
    }
  }

  function playSound({ preset, customDataUrl, volume }) {
    const vol = Math.min(1, Math.max(0, Number(volume) ?? 0.35));
    if (vol <= 0) return;

    if (customDataUrl && typeof Audio !== 'undefined' && customDataUrl.startsWith('data:audio/')) {
      try {
        const audio = new Audio(customDataUrl);
        audio.volume = vol;
        audio.play().catch(() => playPreset(preset, vol));
        return;
      } catch (_) {}
    }

    playPreset(preset, vol);
  }

  const exported = {
    SilenceAwareChime,
    CHAT_PRESETS,
    ALERT_PRESETS,
    playSound
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  } else {
    root.SoundEngine = exported;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
