'use strict';

/**
 * StartCue
 * --------
 * Chime singkat saat sesi dimulai, dibuat dengan Web Audio API.
 * Tidak ada file audio yang diunduh dan tidak menambah beban rekaman.
 *
 * Browser hanya mengizinkan audio setelah interaksi user. Panggil `unlock()`
 * langsung di dalam handler klik Start, lalu `play()` setelah server
 * mengonfirmasi bahwa room benar-benar live.
 */
(function (root) {
  let context = null;
  let lastPlayedAt = 0;

  function AudioContextClass() {
    return root.AudioContext || root.webkitAudioContext || null;
  }

  function ensureContext() {
    const Ctor = AudioContextClass();
    if (!Ctor) return null;
    if (!context) {
      try {
        context = new Ctor();
      } catch (err) {
        return null;
      }
    }
    return context;
  }

  function unlock() {
    const ctx = ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
    return true;
  }

  function play() {
    const ctx = ensureContext();
    if (!ctx) return false;

    const now = ctx.currentTime;
    if (now - lastPlayedAt < 0.4) return false;
    lastPlayedAt = now;

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }

    try {
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.exponentialRampToValueAtTime(0.16, now + 0.05);
      master.gain.exponentialRampToValueAtTime(0.0001, now + 1.45);
      master.connect(ctx.destination);

      // Nada C5 - E5 - G5, lalu C6 sebagai penutup yang lembut.
      const notes = [
        { frequency: 523.25, offset: 0, length: 1.05, gain: 0.45 },
        { frequency: 659.25, offset: 0.1, length: 1.0, gain: 0.38 },
        { frequency: 783.99, offset: 0.2, length: 0.95, gain: 0.32 },
        { frequency: 1046.5, offset: 0.42, length: 0.8, gain: 0.22 },
      ];

      for (const note of notes) {
        const start = now + note.offset;
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(note.frequency, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(note.gain, start + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + note.length);
        oscillator.connect(gain);
        gain.connect(master);
        oscillator.start(start);
        oscillator.stop(start + note.length + 0.05);
      }

      return true;
    } catch (err) {
      return false;
    }
  }

  root.StartCue = { unlock, play, isSupported: Boolean(AudioContextClass()) };
})(typeof window !== 'undefined' ? window : globalThis);
