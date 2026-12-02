'use strict';

/**
 * DisplayVideo
 * ------------
 * Tampilan bersih untuk direkam operator: logo + nama gereja, pertanyaan,
 * dan word cloud. Tanpa QR, statistik, status rekaman, atau tautan.
 */
(function () {
  const UI = window.UI;
  const roomId = UI.roomIdFromPath();
  const canvas = document.getElementById('wordCloudCanvas');
  const questionEl = document.getElementById('questionText');
  const emptyState = document.getElementById('videoEmptyState');
  const emptyTitle = document.getElementById('videoEmptyTitle');
  const emptyText = document.getElementById('videoEmptyText');
  const churchLogo = document.getElementById('churchLogo');
  const churchName = document.getElementById('churchName');

  if (!roomId) {
    window.location.replace('/');
    return;
  }

  let renderer = null;
  let status = 'waiting';
  let hasWords = false;
  let roomName = 'Room';

  try {
    renderer = new window.WordCloudRenderer(canvas, {
      maxWords: 150,
      maxFontCap: 210,
      padding: 12,
      // Tanpa animasi posisi: kata tidak pernah melintas di atas kata lain.
      duration: 0,
    });
  } catch (err) {
    console.error('[display-video] Gagal membuat word cloud:', err);
  }

  function setEmpty(visible, title, text) {
    if (!emptyState) return;
    emptyState.hidden = !visible;
    if (visible) {
      if (emptyTitle && title) emptyTitle.textContent = title;
      if (emptyText && text) emptyText.textContent = text;
    }
  }

  function setQuestion(text) {
    if (!text || questionEl.textContent === text) return;
    questionEl.textContent = text;
  }

  function applyStatus(nextStatus) {
    status = nextStatus || 'waiting';

    if (status === 'waiting') {
      setEmpty(true, 'Menunggu operator memulai', 'Word cloud akan tampil saat sesi dimulai.');
    } else if (status === 'live') {
      setEmpty(
        !hasWords,
        'Menunggu jawaban pertama',
        'Jawaban peserta akan langsung membentuk word cloud.'
      );
    } else {
      setEmpty(!hasWords, 'Sesi berakhir', 'Terima kasih kepada semua peserta.');
    }
  }

  function applyWords(words) {
    const list = Array.isArray(words) ? words : [];
    hasWords = list.length > 0;
    if (renderer) renderer.setData(list);

    if (status === 'live') {
      setEmpty(
        !hasWords,
        'Menunggu jawaban pertama',
        'Jawaban peserta akan langsung membentuk word cloud.'
      );
    } else if (status === 'ended') {
      setEmpty(!hasWords, 'Sesi berakhir', 'Terima kasih kepada semua peserta.');
    }
  }

  function applyBranding(branding) {
    if (!branding) return;
    if (branding.churchName && churchName) churchName.textContent = branding.churchName;
    if (branding.logoUrl && churchLogo) {
      churchLogo.src = branding.logoUrl;
      churchLogo.alt = `Logo ${branding.churchName || 'gereja'}`;
    }
  }

  if (churchLogo) {
    churchLogo.addEventListener('error', () => {
      churchLogo.hidden = true;
    });
  }

  fetch('/api/branding', { headers: { Accept: 'application/json' } })
    .then((response) => (response.ok ? response.json() : null))
    .then(applyBranding)
    .catch(() => {});

  const socket = io('/room', { auth: { roomId, role: 'display' } });

  socket.on('room:init', (payload) => {
    if (!payload || !payload.room) return;
    roomName = payload.room.name || 'Room';
    setQuestion(payload.room.question);
    document.title = `Display Video — ${roomName}`;
    applyStatus(payload.room.status);
    applyWords(payload.words);
  });

  socket.on('room:status', (payload) => {
    if (!payload) return;
    applyStatus(payload.status);
  });

  socket.on('room:meta', (payload) => {
    if (!payload) return;
    if (payload.name) {
      roomName = payload.name;
      document.title = `Display Video — ${roomName}`;
    }
    if (payload.question) setQuestion(payload.question);
  });

  socket.on('update-wordcloud', applyWords);

  socket.on('connect_error', (error) => {
    const code = error && error.data && error.data.code;
    if (code === 'ROOM_NOT_FOUND') {
      setEmpty(true, 'Room tidak ditemukan', 'Room ini sudah dihapus atau tautannya salah.');
    }
  });

  socket.on('room:deleted', () => {
    setEmpty(true, 'Room telah dihapus', 'Admin menutup room ini.');
    socket.disconnect();
  });

  applyStatus('waiting');
})();
