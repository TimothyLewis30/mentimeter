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
      this._startPromise = null;
      this._stopPromise = null;
      this._startSeq = 0;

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

    _waitForCanPlay(audio, signal) {
      if (audio.readyState >= 3) return Promise.resolve();
      return new Promise((resolve, reject) => {
        let settled = false;
        const cleanup = () => {
          audio.removeEventListener('canplay', onReady);
          audio.removeEventListener('error', onError);
          if (signal) signal.removeEventListener('abort', onCancel);
        };
        const finish = (callback, value) => {
          if (settled) return;
          settled = true;
          cleanup();
          callback(value);
        };
        const onReady = () => finish(resolve);
        const onError = () => finish(reject, new Error('File audio tidak bisa dimuat.'));
        // Stop/dispose membatalkan start yang sedang menunggu metadata; start
        // lalu memeriksa _cancelled() dan keluar tanpa memasang graph audio.
        const onCancel = () => finish(resolve);
        audio.addEventListener('canplay', onReady);
        audio.addEventListener('error', onError);
        if (signal) signal.addEventListener('abort', onCancel, { once: true });
      });
    }

    start() {
      if (this._playing) return Promise.resolve(true);
      if (this._startPromise) return this._startPromise;
      if (!this.src) return Promise.reject(new Error('Sumber audio belum diatur.'));

      const startId = ++this._startSeq;
      this._startAbort = typeof AbortController === 'function' ? new AbortController() : null;
      this._startPromise = (async () => {
        if (this._stopPromise) {
          try {
            await this._stopPromise;
          } catch (err) {
            /* stop lama gagal; tetap coba mulai */
          }
        }
        return this._doStart(startId);
      })().finally(() => {
        this._startPromise = null;
      });
      return this._startPromise;
    }

    _cancelled(startId) {
      return startId !== this._startSeq || this._stopping;
    }

    _abortStart() {
      const controller = this._startAbort;
      this._startAbort = null;
      if (!controller) return;
      try {
        controller.abort();
      } catch (err) {
        /* ignore */
      }
    }

    async _doStart(startId) {
      this._starting = true;
      this._stopping = false;
      try {
        const context = await this._ensureContext();
        if (this._cancelled(startId)) {
          this._starting = false;
          return false;
        }

        const element = this._createElement();
        this.audio = element;
        await this._waitForCanPlay(element, this._startAbort ? this._startAbort.signal : null);
        if (this._cancelled(startId)) {
          this._starting = false;
          this._teardownGraph();
          return false;
        }

        this.sourceNode = context.createMediaElementSource(element);
        this.gainNode = context.createGain();
        this.gainNode.gain.value = 0;
        this.destination = context.createMediaStreamDestination();

        this.sourceNode.connect(this.gainNode);
        this.gainNode.connect(context.destination);
        this.gainNode.connect(this.destination);

        this._stream = this.destination.stream;
        this._endingFade = false;

        element.currentTime = 0;
        await element.play();

        // Konteks yang tetap suspended menghasilkan track "live" tapi bisu,
        // jadi perlakukan sebagai kegagalan agar rekaman jatuh ke video-only.
        if (!this.context || this.context.state !== 'running') {
          throw new Error('AudioContext tidak aktif; musik tidak dapat direkam.');
        }
        if (this._cancelled(startId)) {
          try {
            element.pause();
          } catch (err) {
            /* ignore */
          }
          this._starting = false;
          this._teardownGraph();
          return false;
        }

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

    stop() {
      if (this._stopPromise) return this._stopPromise;
      this._stopPromise = this._doStop().finally(() => {
        this._stopPromise = null;
      });
      return this._stopPromise;
    }

    async _doStop() {
      // Naikkan sequence lebih dulu: start yang sedang berjalan tidak boleh
      // menyelesaikan graph setelah stop dimulai.
      this._startSeq += 1;
      this._stopping = true;
      this._playing = false;
      this._abortStart();

      if (this._restartTimer) {
        clearTimeout(this._restartTimer);
        this._restartTimer = null;
      }

      if (!this.audio) {
        this._teardownGraph();
        this._stopping = false;
        this._emit();
        return;
      }

      const fadeMs = Math.min(Math.max(160, this.fadeMs), 500);
      this._fadeTo(0, fadeMs);
      await new Promise((resolve) => setTimeout(resolve, fadeMs));

      this._teardownGraph();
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
      this._startSeq += 1;
      this._stopping = true;
      this._playing = false;
      this._abortStart();
      if (this._restartTimer) {
        clearTimeout(this._restartTimer);
        this._restartTimer = null;
      }
      this._teardownGraph();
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
