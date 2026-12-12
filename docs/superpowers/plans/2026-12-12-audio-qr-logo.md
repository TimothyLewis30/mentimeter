# Audio Opsional, QR Aman, dan Logo Baru Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tambahkan musik latar opsional ke rekaman video, cegah QR menutupi pertanyaan, dan ganti logo gereja.

**Architecture:** `BackgroundAudio` memutar file MP3 dan mengekspos audio track lewat `MediaStreamDestination`. `ScreenRecorder` menggabungkan track audio itu dengan track video layar sebelum `MediaRecorder.start()`. Operator mengontrol audio lewat tombol di panel, dan memilih MIME audio+video saat audio aktif.

**Tech Stack:** Vanilla JS, Web Audio API, MediaRecorder, Canvas, Node `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-12-audio-qr-logo-design.md`

## Global Constraints

- Rekaman tetap diunduh ke perangkat operator; tidak ada upload ke server.
- Prioritaskan `.mp4`; fallback `.webm` hanya bila browser tidak mendukung.
- Jangan mengubah path logo `/branding/LOGO GKY ALSUT.png`.
- Audio hanya direkam jika operator mengaktifkan tombol audio sebelum mulai.
- QR dan link peserta harus tetap terlihat pada layar pendek.
- Input audio sumber: `C:\Timothy\DOC\Project\mentimeter_git\mentimeter\audio_mentimeter.mpeg`.

## Review Focus

- Browser tanpa `AudioContext`/`MediaStreamDestination`: rekaman video tetap jalan; tombol audio dinonaktifkan dengan pesan jelas.
- Browser tanpa codec MP4 + AAC: fallback WebM tetap merekam audio dan memberi peringatan.
- Operator membatalkan share screen setelah audio mulai: musik berhenti, room tetap `waiting`, tidak ada audio yatim.
- Sesi lebih dari 8:55: lagu fade-out lalu ulang tanpa dua pemutaran tumpang tindih.
- Viewport tinggi <600px: QR tetap terlihat, kartu pertanyaan tidak tertutup, link peserta tidak terpotong.

---

### Task 1: Aset audio dan logo

**Files:**
- Create: `public/audio/audio_mentimeter.mp3`
- Modify: `public/branding/LOGO GKY ALSUT.png`

**Interfaces:**
- Produces: `/audio/audio_mentimeter.mp3` dan path logo lama dengan isi baru.

- [ ] **Step 1: Salin file audio**

```powershell
New-Item -ItemType Directory -Force -Path public/audio | Out-Null
Copy-Item -Force 'C:\Timothy\DOC\Project\mentimeter_git\mentimeter\audio_mentimeter.mpeg' 'public/audio/audio_mentimeter.mp3'
```

- [ ] **Step 2: Ganti logo**

```powershell
Copy-Item -Force 'C:\Timothy\DOC\Youth Fest\Logo_GKY_no_bg.png' 'public/branding/LOGO GKY ALSUT.png'
```

- [ ] **Step 3: Verifikasi file**

Run:

```powershell
Get-Item public/audio/audio_mentimeter.mp3, 'public/branding/LOGO GKY ALSUT.png' | Select-Object Name,Length
```

Expected: dua file ada; audio sekitar 4,2 MB; logo sekitar 309 KB.

- [ ] **Step 4: Commit**

```bash
git add public/audio/audio_mentimeter.mp3 "public/branding/LOGO GKY ALSUT.png"
git commit -m "chore: add background music and new church logo"
```

---

### Task 2: Recorder mendukung audio opsional

**Files:**
- Modify: `public/js/recorder.js`
- Test: `test/recorder.test.js`

**Interfaces:**
- Produces:
  - `MIME_CANDIDATES` (video-only, urutan lama)
  - `AUDIO_MIME_CANDIDATES` (MP4 audio+video lebih dulu)
  - `chooseMimeType(isSupported: (type: string) => boolean, hasAudio?: boolean): string`
  - `ScreenRecorder.start(options?: { getAudioStream?: () => Promise<MediaStream|null> }): Promise<boolean>`
  - `ScreenRecorder.hasAudio: boolean`

- [ ] **Step 1: Tulis test yang gagal**

Tambahkan ke `test/recorder.test.js`:

```js
const { AUDIO_MIME_CANDIDATES } = require('../public/js/recorder');

test('audio MIME candidates put MP4 audio+video before video-only MP4', () => {
  const firstAudioMp4 = AUDIO_MIME_CANDIDATES.findIndex(
    (type) => type.startsWith('video/mp4') && type.includes('mp4a')
  );
  const firstVideoMp4 = AUDIO_MIME_CANDIDATES.findIndex(
    (type) => type === 'video/mp4'
  );
  assert.ok(firstAudioMp4 >= 0);
  assert.ok(firstVideoMp4 === -1 || firstAudioMp4 < firstVideoMp4);
});

test('chooseMimeType prefers MP4 with audio when audio is enabled', () => {
  const chosen = chooseMimeType(
    (type) => type === 'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    true
  );
  assert.equal(chosen, 'video/mp4;codecs=avc1.42E01E,mp4a.40.2');
});

test('chooseMimeType still prefers video-only MP4 when audio is disabled', () => {
  const chosen = chooseMimeType((type) => type.startsWith('video/mp4'), false);
  assert.match(chosen, /^video\/mp4/);
  assert.ok(!chosen.includes('mp4a'));
});
```

- [ ] **Step 2: Jalankan test, pastikan gagal**

Run:

```powershell
node --test test/recorder.test.js
```

Expected: FAIL karena `AUDIO_MIME_CANDIDATES` belum ada / signature belum mendukung audio.

- [ ] **Step 3: Implementasi di `public/js/recorder.js`**

- Tambahkan `AUDIO_MIME_CANDIDATES` dengan urutan:

```js
const AUDIO_MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4;codecs=avc1.42001f,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];
```

- Ubah `chooseMimeType(isSupported, hasAudio = false)` agar memakai `AUDIO_MIME_CANDIDATES` saat `hasAudio` true.
- Ubah `pickMimeType(hasAudio)` dan panggil dengan `this.hasAudio`.
- Ubah `start(options = {})`:
  - setelah `getDisplayMedia` sukses, panggil `options.getAudioStream` bila ada;
  - buat `this.recordStream = new MediaStream([...videoTracks, ...audioTracks])`;
  - set `this.hasAudio = audioTracks.length > 0`;
  - `MediaRecorder` memakai `this.recordStream`, dan `audioBitsPerSecond: 128000` bila ada audio;
  - `stopTracks()` juga menghentikan track di `recordStream`.
- Ekspor `AUDIO_MIME_CANDIDATES` di `module.exports`.

- [ ] **Step 4: Jalankan test**

Run:

```powershell
node --test test/recorder.test.js
```

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add public/js/recorder.js test/recorder.test.js
git commit -m "feat: record optional audio track with screen video"
```

---

### Task 3: Modul BackgroundAudio

**Files:**
- Create: `public/js/background-audio.js`
- Test: manual browser (Web Audio tidak tersedia di Node)

**Interfaces:**
- Produces `window.BackgroundAudio` class:
  - `constructor({ src: string, fadeMs?: number, gapMs?: number, onStateChange?: Function, onError?: Function })`
  - `get stream(): MediaStream | null`
  - `get playing(): boolean`
  - `start(): Promise<boolean>`
  - `setMuted(muted: boolean): void`
  - `stop(): Promise<void>`
  - `dispose(): void`

- [ ] **Step 1: Implementasi modul**

Perilaku wajib:

- `start()` membuat `<audio>` baru, `preload="auto"`, `src` dari opsi, lalu menunggu `canplay`.
- Buat `AudioContext`, `MediaElementSource`, `GainNode`, dan `MediaStreamDestination`.
- Hubungkan `source -> gain -> ctx.destination` (speaker) dan `gain -> destination.stream` (rekaman).
- Fade-in dari 0 ke 1 selama `fadeMs`.
- Saat `timeupdate` dan sisa durasi <= `fadeMs`, fade-out.
- Saat `ended`, tunggu `gapMs`, reset `currentTime = 0`, fade-in, lalu `play()` lagi.
- `setMuted(true)` fade-out dan pertahankan track; `setMuted(false)` fade-in.
- `stop()` fade-out, pause, putuskan node, hentikan track, set `stream = null`.
- Tangkap error `play()` dan teruskan lewat `onError`.

- [ ] **Step 2: Daftarkan script di operator**

Di `public/operator.html`, tambahkan sebelum `operator.js`:

```html
<script src="/js/background-audio.js" defer></script>
```

- [ ] **Step 3: Verifikasi manual di browser**

Buka halaman operator, di console jalankan:

```js
const a = new BackgroundAudio({ src: '/audio/audio_mentimeter.mp3', fadeMs: 1000, gapMs: 500 });
await a.start();
```

Expected: lagu terdengar, `a.stream.getAudioTracks().length === 1`, `a.playing === true`.

- [ ] **Step 4: Commit**

```bash
git add public/js/background-audio.js public/operator.html
git commit -m "feat: add background audio mixer"
```

---

### Task 4: Tombol audio di panel operator

**Files:**
- Modify: `public/operator.html`
- Modify: `public/js/operator.js`
- Modify: `public/css/style.css`

**Interfaces:**
- Consumes: `BackgroundAudio`, `ScreenRecorder.start({ getAudioStream })`.
- Produces: tombol `#addAudioButton`, catatan `#audioNote`.

- [ ] **Step 1: Tambahkan markup tombol**

Di `.panel-actions` setelah label chime:

```html
<button class="btn btn-ghost audio-toggle" id="addAudioButton" type="button" aria-pressed="false">
  ♪ Tambah audio
</button>
<span class="audio-note" id="audioNote">Rekaman tanpa musik.</span>
```

- [ ] **Step 2: Tambahkan gaya**

Di `public/css/style.css` dekat `.cue-toggle`:

```css
.audio-toggle[data-state="on"] {
  border-color: rgba(94, 234, 212, 0.45);
  background: rgba(94, 234, 212, 0.12);
  color: #9df5d2;
}

.audio-note {
  color: var(--muted-soft);
  font-size: 0.72rem;
}
```

- [ ] **Step 3: Implementasi kontrol di `operator.js`**

- Ambil elemen `addAudioButton`, `audioNote`.
- Buat `BackgroundAudio` dengan `src: '/audio/audio_mentimeter.mp3'`, `fadeMs: 1200`, `gapMs: 600`.
- Key localStorage: `cloudwords:background-audio`, helper `audioEnabled()` / `setAudioEnabled()`.
- `updateAudioButton()` mengatur teks, `aria-pressed`, dan `data-state`.
- Klik tombol:
  - jika sedang merekam dan `state.audioTrackIncluded`, panggil `backgroundAudio.setMuted(!enabled)`;
  - jika sedang merekam tanpa audio, tampilkan toast bahwa audio harus dipilih sebelum mulai;
  - jika belum merekam, simpan pilihan.
- `startRoom()` dan `resumeRecording()` memanggil:

```js
await recorder.start({
  getAudioStream: audioEnabled() && backgroundAudio
    ? async () => {
        try {
          await backgroundAudio.start();
          return backgroundAudio.stream;
        } catch (err) {
          UI.toast('Audio gagal diputar. Rekaman tetap berjalan tanpa musik.', 'warning', 6000);
          setAudioEnabled(false);
          updateAudioButton();
          return null;
        }
      }
    : null,
});
```

- Set `state.audioTrackIncluded = Boolean(recorder.hasAudio)` setelah start berhasil.
- Saat recorder `stopped`/`idle`, `showSuperseded`, atau End: panggil `backgroundAudio.stop()`.
- Saat `beforeunload`: `backgroundAudio.dispose()`.

- [ ] **Step 4: Verifikasi manual**

- Audio nonaktif → mulai rekam → file tidak punya audio.
- Audio aktif → mulai rekam → lagu terdengar dan file punya audio.
- Saat merekam dengan audio, klik tombol untuk mute/unmute → musik berhenti/lanjut, rekaman tetap jalan.
- End → musik berhenti dan file terunduh.

- [ ] **Step 5: Commit**

```bash
git add public/operator.html public/js/operator.js public/css/style.css
git commit -m "feat: add optional background music control for operators"
```

---

### Task 5: QR tidak menutupi pertanyaan

**Files:**
- Modify: `public/css/style.css`

**Interfaces:**
- Produces: layout QR aman pada viewport pendek.

- [ ] **Step 1: Batasi ukuran QR**

Ubah `.display-qr-panel`:

```css
max-height: 100%;
overflow: hidden;
```

Ubah `.display-qr-panel__frame img`:

```css
width: clamp(170px, min(26vw, 34vh), 330px);
```

- [ ] **Step 2: Aturan layar pendek**

Tambahkan:

```css
@media (max-height: 760px) {
  .display-qr-panel {
    gap: 0.45rem;
    padding: 0.6rem 1rem;
  }

  .display-qr-panel__frame {
    padding: 0.5rem;
  }

  .display-qr-panel__frame img {
    width: clamp(150px, 30vh, 250px);
  }

  .display-qr-panel p {
    display: none;
  }

  .display-qr-panel h2 {
    font-size: clamp(1rem, 1.6vw, 1.3rem);
  }
}

@media (max-height: 600px) {
  .display-qr-panel {
    justify-content: flex-start;
    padding-top: 0.5rem;
  }

  .display-qr-panel__eyebrow,
  .display-qr-panel h2 {
    display: none;
  }

  .display-qr-panel__frame img {
    width: clamp(130px, 28vh, 210px);
  }
}
```

- [ ] **Step 3: Verifikasi browser**

Buka Display room `waiting` pada viewport:

- 1366×768
- 1024×600
- 1920×1080

Expected: QR, link peserta, dan kartu pertanyaan terlihat; tidak ada tumpang tindih; link tidak terpotong.

- [ ] **Step 4: Commit**

```bash
git add public/css/style.css
git commit -m "fix: keep waiting QR clear of the question card"
```

---

### Task 6: Dokumentasi dan verifikasi penuh

**Files:**
- Modify: `README.md`
- Modify: `docs/roles-and-menus.md`
- Modify: `docs/operations.md`
- Modify: `docs/testing.md`

- [ ] **Step 1: Dokumentasikan audio opsional**

Tambahkan ke README bagian recording:

- operator bisa mengaktifkan **Tambah audio** sebelum mulai;
- lagu diputar dan ikut terekam;
- lagu fade-out lalu ulang saat habis;
- rekaman tetap lokal.

- [ ] **Step 2: Dokumentasikan QR dan logo**

- QR waiting dibatasi tinggi viewport agar tidak menutupi pertanyaan.
- Logo default tetap `/branding/LOGO GKY ALSUT.png`; isi file boleh diganti.

- [ ] **Step 3: Jalankan seluruh test**

Run:

```powershell
npm test
```

Expected: semua test lulus.

- [ ] **Step 4: Commit**

```bash
git add README.md docs/roles-and-menus.md docs/operations.md docs/testing.md
git commit -m "docs: describe optional recording audio and QR layout"
```
