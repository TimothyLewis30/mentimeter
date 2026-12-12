# Audio opsional, QR tidak menutupi pertanyaan, dan logo baru

Tanggal: 2026-12-12
Status: menunggu persetujuan

## Tujuan

1. QR besar di Display tidak lagi menutupi kartu pertanyaan pada layar pendek.
2. Operator bisa memilih memakai musik latar atau tidak. Jika aktif, lagu
   diputar sambil merekam dan ikut masuk ke file rekaman.
3. Logo gereja diganti dengan `Logo_GKY_no_bg.png` pada path yang sudah ada.

## Yang dipilih

### Audio

- **Opsi 1**: rekaman tetap berupa video layar. Audio bersifat opsional.
- Operator mendapat tombol **Tambah audio** di panel operator. Saat aktif,
  tombol berubah menjadi status audio aktif dan bisa dimatikan lagi.
- Saat **Mulai & rekam** ditekan dan audio aktif:
  - lagu mulai diputar;
  - track audio dicampur ke stream video layar;
  - MediaRecorder menyimpan video + audio dalam satu file.
- Saat **Akhiri sesi**, recorder berhenti, lagu di-fade-out, lalu dihentikan.
- Jika rekaman terputus dan operator melanjutkan segmen, lagu dimulai lagi
  untuk segmen baru.
- Lagu berdurasi 8:55. Saat mendekati akhir, volume di-fade-out, lalu lagu
  diulang dari awal dengan fade-in.
- Pilihan audio disimpan di `localStorage` seperti pilihan chime.

### QR

- QR besar tetap di tengah area canvas, tetapi ukurannya dibatasi oleh tinggi
  viewport, bukan hanya lebar.
- Panel QR memakai `max-height: 100%` dan `overflow: hidden` agar tidak bisa
  meluap ke kartu pertanyaan.
- Pada layar pendek, teks penjelas sekunder diringkas/disembunyikan lebih dulu;
  QR dan link peserta tetap terlihat.

### Logo

- File `C:\Timothy\DOC\Youth Fest\Logo_GKY_no_bg.png` menimpa
  `public/branding/LOGO GKY ALSUT.png`.
- Path logo tidak berubah, jadi Display dan Display Video langsung memakai logo
  baru.

## Pendekatan yang dipertimbangkan

| Pendekatan | Trade-off |
| --- | --- |
| **Web Audio + MediaStreamDestination (dipilih)** | Satu file video+audio, tanpa ffmpeg, tanpa upload. Sedikit tambahan CPU untuk decode/encode audio. |
| Audio sebagai rekaman terpisah | Dua file, operator harus menggabungkan sendiri. Tidak sesuai permintaan “sekalian recording”. |
| Gabung audio setelah rekaman dengan ffmpeg | Butuh ffmpeg/server, lebih berat, dan file harus diunggah/diproses. Ditolak. |

## Catatan teknis

- Browser yang dipakai mendukung `video/mp4;codecs=avc1.42E01E,mp4a.40.2`.
  Recorder akan memilih MIME audio+video saat audio aktif; jika tidak didukung,
  fallback ke WebM dengan peringatan seperti sekarang.
- File audio sumber adalah MP3 (header `ID3`), akan disalin menjadi
  `public/audio/audio_mentimeter.mp3` agar MIME yang disajikan benar.
- Estimasi berat: audio 64 kbps menambah sekitar 0,5 MB per menit
  (sekitar 4,3 MB untuk lagu 8:55). Perekaman tetap lokal di perangkat operator,
  tidak membebani server.

## File yang akan disentuh

- `public/operator.html` — tombol/status audio.
- `public/js/operator.js` — kontrol audio, mulai/stop, persistensi.
- `public/js/recorder.js` — dukungan track audio + pemilihan MIME.
- `public/js/background-audio.js` — modul putar/loop/fade audio (baru).
- `public/css/style.css` — layout QR aman + gaya tombol audio.
- `public/audio/audio_mentimeter.mp3` — file audio.
- `public/branding/LOGO GKY ALSUT.png` — logo baru.
- `test/recorder.test.js` — test pemilihan MIME audio.

## Verifikasi

- Display pada viewport 1366×768 dan 1920×1080: QR tidak menutupi pertanyaan.
- Mulai dengan audio aktif: lagu terdengar, file rekaman berisi audio.
- Mulai dengan audio nonaktif: file rekaman tetap tanpa audio.
- Akhiri sesi: lagu berhenti dan file terunduh.
- Sesi lebih dari 8:55: lagu fade-out lalu ulang.
- `npm test` lulus.
