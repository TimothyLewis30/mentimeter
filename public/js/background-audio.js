'use strict';

/**
 * BackgroundAudio
 * ---------------
 * Memutar musik latar untuk rekaman operator.
 *
 * - Sumber audio di-loop manual dengan fade-out di akhir lagu, jeda singkat,
 *   lalu fade-in dari awal (bukan `audio.loop`, agar tidak terasa terpotong).
 * - Keluaran diarahkan ke speaker DAN ke MediaStreamDestination supaya track
 *   audio bisa dicampur ke rekaman layar oleh ScreenRecorder.
 * - Semua kontrol volume memakai GainNode, jadi mute/unmute juga ikut terekam.
 */
(function (root) {
  function AudioContextClass() {
    return root.AudioContext || root.webkitAudioContext || null;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  class BackgroundAudio {
    constructor(options = {}) {
      this.src = options.src || '';
      this.fadeMs = Number.isFinite(options.fadeMs) ? Math.max(0, options.fadeMs) : 1200;
      this.gapMs = Number.isFinite(options.gapMs) ? Math.max(0, options.gapMs) : 600;
      this.volume = Number.isFinite(options.volume) ? clamp(options.volume, 0, 1) : 0.6;
      this.onStateChange = options.onStateChange || function () {};
      this.onError = options.onError || function () {};

      this.audio = null;
      this.context = null;
      this.sourceNode = null;
      this.gainNode = null;
      this.destination = null;

      this._stream = null;
      this._playing = false;
      this._muted = false;
      this._starting = false;
      this._endingFade = false;
      this._stopping = false;
      this._restartTimer = null;

      this._handleTimeUpdate = this._handleTimeUpdate.bind(this);
      this._handleEnded = this._handleEnded.bind(this);
      this._handleError = this._handleError.bind(this);
    }

    static isSupported() {
      const Ctor = AudioContextClass();
      if (!Ctor) return false;
      try {
        const probe = new Ctor();
        const supported =
          typeof probe.createMediaStreamDestination === 'function' &&
          typeof probe.createGain === 'function' &&
          typeof root.MediaStream !== 'undefined';
        if (typeof probe.close === 'function') probe.close().catch(() => {});
        return supported;
      } catch (err) {
        return false;
      }
    }

    get stream() {
      return this._stream;
    }

    get playing() {
      return this._playing;
    }

    get muted() {
      return this._muted;
    }

    _emit() {
      this.onStateChange({
        playing: this._playing,
        muted: this._muted,
        hasStream: Boolean(this._stream),
      });
    }

    _report(error) {
      try {
        this.onError(error);
      } catch (err) {
        /* ignore listener failures */
      }
    }

    _now() {
      return this.context ? this.context.currentTime : 0;
    }

    _fadeTo(target, durationMs) {
      if (!this.gainNode || !this.context) return;
      const gain = this.gainNode.gain;
      const now = this._now();
      const value = clamp(target, 0, 1);
      const seconds = Math.max(0, durationMs) / 1000;
      try {
        if (typeof gain.cancelAndHoldAtTime === 'function') {
          gain.cancelAndHoldAtTime(now);
        } else {
          const current = gain.value;
          gain.cancelScheduledValues(now);
          gain.setValueAtTime(current, now);
        }
        if (seconds <= 0) {
          gain.setValueAtTime(value, now);
        } else {
          gain.linearRampToValueAtTime(value, now + seconds);
        }
      } catch (err) {
        try {
          gain.value = value;
        } catch (ignored) {
          /* ignore */
        }
      }
    }

    _targetGain() {
      return this._muted ? 0 : this.volume;
    }

    async _ensureContext() {
      const Ctor = AudioContextClass();
      if (!Ctor) throw new Error('Browser ini tidak mendukung Web Audio API.');
      if (!this.context) {
        this.context = new Ctor();
      }
      if (this.context.state === 'suspended' && typeof this.context.resume === 'function') {
        try {
          await this.context.resume();
        } catch (err) {
          /* tetap lanjut; play() akan melaporkan bila benar-benar gagal */
        }
      }
      return this.context;
    }

    _createElement() {
      const audio = root.document.createElement('audio');
      audio.preload = 'auto';
      audio.loop = false;
      audio.crossOrigin = 'anonymous';
      audio.src = this.src;
      audio.addEventListener('timeupdate', this._handleTimeUpdate);
      audio.addEventListener('ended', this._handleEnded);
      audio.addEventListener('error', this._handleError);
      return audio;
    }

    _waitForCanPlay(audio) {
      if (audio.readyState >= 3) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const cleanup = () => {
          audio.removeEventListener('canplay', onReady);
          audio.removeEventListener('error', onError);
        };
        const onReady = () => {
          cleanup();
          resolve();
        };
        const onError = () => {
          cleanup();
          reject(new Error('File audio tidak bisa dimuat.'));
        };
        audio.addEventListener('canplay', onReady);
        audio.addEventListener('error', onError);
      });
    }

    async start() {
      if (this._playing) return true;
      if (this._starting) return false;
      if (!this.src) throw new Error('Sumber audio belum diatur.');

      this._starting = true;
      this._stopping = false;
      try {
        const context = await this._ensureContext();
        this.audio = this._createElement();

        await this._waitForCanPlay(this.audio);
        if (this._stopping) return false;

        this.sourceNode = context.createMediaElementSource(this.audio);
        this.gainNode = context.createGain();
        this.gainNode.gain.value = 0;
        this.destination = context.createMediaStreamDestination();

        this.sourceNode.connect(this.gainNode);
        this.gainNode.connect(context.destination);
        this.gainNode.connect(this.destination);

        this._stream = this.destination.stream;
        this._endingFade = false;

        this.audio.currentTime = 0;
        await this.audio.play();

        this._playing = true;
        this._starting = false;
        this._fadeTo(this._targetGain(), this.fadeMs);
        this._emit();
        return true;
      } catch (err) {
        this._starting = false;
        this._playing = false;
        this._teardownGraph();
        this._report(err);
        throw err;
      }
    }

    setMuted(muted) {
      const next = Boolean(muted);
      if (next === this._muted) return;
      this._muted = next;
      if (this._playing) this._fadeTo(this._targetGain(), this.fadeMs);
      this._emit();
    }

    _handleTimeUpdate() {
      const audio = this.audio;
      if (!audio || !this._playing || this._stopping) return;
      const duration = audio.duration;
      if (!Number.isFinite(duration) || duration <= 0) return;
      const remainingMs = Math.max(0, duration - audio.currentTime) * 1000;
      const fadeMs = Math.max(120, this.fadeMs);
      if (!this._endingFade && remainingMs <= fadeMs) {
        this._endingFade = true;
        this._fadeTo(0, fadeMs);
      }
    }

    _handleEnded() {
      if (this._stopping) return;
      this._endingFade = false;
      this._scheduleRestart();
    }

    _scheduleRestart() {
      if (this._restartTimer) clearTimeout(this._restartTimer);
      this._restartTimer = setTimeout(async () => {
        this._restartTimer = null;
        if (this._stopping || !this.audio) return;
        try {
          this.audio.currentTime = 0;
          if (this.gainNode) this.gainNode.gain.value = 0;
          await this.audio.play();
          if (this._stopping) {
            this.audio.pause();
            return;
          }
          this._playing = true;
          this._fadeTo(this._targetGain(), this.fadeMs);
          this._emit();
        } catch (err) {
          this._playing = false;
          this._report(err);
          this._emit();
        }
      }, this.gapMs);
    }

    _handleError() {
      const mediaError = this.audio && this.audio.error;
      this._playing = false;
      this._report(
        new Error(mediaError ? `Audio gagal diputar (kode ${mediaError.code}).` : 'Audio gagal diputar.')
      );
      this._emit();
    }

    async stop() {
      this._stopping = true;
      if (this._restartTimer) {
        clearTimeout(this._restartTimer);
        this._restartTimer = null;
      }
      if (!this.audio) {
        this._playing = false;
        this._teardownGraph();
        this._emit();
        return;
      }

      const fadeMs = Math.min(Math.max(160, this.fadeMs), 500);
      this._fadeTo(0, fadeMs);
      await new Promise((resolve) => setTimeout(resolve, fadeMs));

      const audio = this.audio;
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch (err) {
        /* ignore */
      }
      this._teardownGraph();
      this._playing = false;
      this._stopping = false;
      this._emit();
    }

    _teardownGraph() {
      if (this.audio) {
        this.audio.removeEventListener('timeupdate', this._handleTimeUpdate);
        this.audio.removeEventListener('ended', this._handleEnded);
        this.audio.removeEventListener('error', this._handleError);
        try {
          this.audio.pause();
          this.audio.removeAttribute('src');
          this.audio.load();
        } catch (err) {
          /* ignore */
        }
        this.audio = null;
      }

      if (this.sourceNode) {
        try {
          this.sourceNode.disconnect();
        } catch (err) {
          /* ignore */
        }
        this.sourceNode = null;
      }

      if (this.gainNode) {
        try {
          this.gainNode.disconnect();
        } catch (err) {
          /* ignore */
        }
        this.gainNode = null;
      }

      if (this.destination) {
        this.destination.stream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch (err) {
            /* ignore */
          }
        });
        this.destination = null;
      }

      this._stream = null;
    }

    dispose() {
      this._stopping = true;
      if (this._restartTimer) {
        clearTimeout(this._restartTimer);
        this._restartTimer = null;
      }
      this._teardownGraph();
      this._playing = false;
      this._stopping = false;
      if (this.context) {
        const context = this.context;
        this.context = null;
        if (typeof context.close === 'function') context.close().catch(() => {});
      }
    }
  }

  if (typeof root !== 'undefined') root.BackgroundAudio = BackgroundAudio;
  if (typeof module === 'object' && module.exports) module.exports = { BackgroundAudio };
})(typeof window !== 'undefined' ? window : globalThis);
