(function (root) {
  'use strict';

  /**
   * Sequential FIFO Web Speech API queue for TTS playback.
   */
  class TtsQueue {
    constructor() {
      this.queue = [];
      this.speaking = false;
      this.currentUtterance = null;
    }

    _getSynth() {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
      return window.speechSynthesis;
    }

    _resolveVoice(voiceName) {
      const synth = this._getSynth();
      if (!synth || !voiceName) return null;
      const voices = synth.getVoices() || [];
      return voices.find((v) => v.name === voiceName) || null;
    }

    enqueue(text, ttsSettings) {
      const clean = String(text || '').trim();
      if (!clean) return;
      const maxQ = Math.max(1, Number(ttsSettings?.maxQueueSize) || 10);
      if (this.queue.length >= maxQ) {
        this.queue.shift();
      }
      this.queue.push({ text: clean, ttsSettings });
      this._pump();
    }

    _pump() {
      if (this.speaking || this.queue.length === 0) return;
      const synth = this._getSynth();
      if (!synth) {
        this.queue.length = 0;
        return;
      }

      const next = this.queue.shift();
      const s = next.ttsSettings || {};
      const utter = new SpeechSynthesisUtterance(next.text);
      const voice = this._resolveVoice(s.voiceName);
      if (voice) utter.voice = voice;

      utter.rate = Math.min(2.5, Math.max(0.5, Number(s.rate) || 1.0));
      utter.pitch = Math.min(2.0, Math.max(0.5, Number(s.pitch) || 1.0));
      utter.volume = Math.min(1.0, Math.max(0, Number(s.volume) ?? 0.85));

      this.speaking = true;
      this.currentUtterance = utter;

      const finish = () => {
        if (this.currentUtterance !== utter) return;
        this.speaking = false;
        this.currentUtterance = null;
        this._pump();
      };

      utter.onend = finish;
      utter.onerror = finish;

      try {
        synth.speak(utter);
      } catch (_) {
        finish();
      }
    }

    skip() {
      const synth = this._getSynth();
      this.speaking = false;
      this.currentUtterance = null;
      if (synth) {
        try {
          synth.cancel();
        } catch (_) {}
      }
      this._pump();
    }

    clear() {
      this.queue.length = 0;
      this.speaking = false;
      this.currentUtterance = null;
      const synth = this._getSynth();
      if (synth) {
        try {
          synth.cancel();
        } catch (_) {}
      }
    }

    speakTest(ttsSettings) {
      this.clear();
      const synth = this._getSynth();
      if (!synth) return;
      const utter = new SpeechSynthesisUtterance('Text to speech test message.');
      const voice = this._resolveVoice(ttsSettings?.voiceName);
      if (voice) utter.voice = voice;
      utter.rate = Math.min(2.5, Math.max(0.5, Number(ttsSettings?.rate) || 1.0));
      utter.pitch = Math.min(2.0, Math.max(0.5, Number(ttsSettings?.pitch) || 1.0));
      utter.volume = Math.min(1.0, Math.max(0, Number(ttsSettings?.volume) ?? 0.85));
      try {
        synth.speak(utter);
      } catch (_) {}
    }
  }

  root.TtsEngine = { TtsQueue };
})(typeof globalThis !== 'undefined' ? globalThis : window);
