'use strict';

/** Display satu room: waiting, live, ended. Read-only. */
(function () {
  const UI = window.UI;
  const roomId = UI.roomIdFromPath();
  const canvas = document.getElementById('wordCloudCanvas');
  const waitingQrPanel = document.getElementById('waitingQrPanel');
  const waitingQr = document.getElementById('waitingQr');
  const liveEmptyState = document.getElementById('liveEmptyState');
  const liveEmptyTitle = document.getElementById('liveEmptyTitle');
  const liveEmptyText = document.getElementById('liveEmptyText');
  const closedBanner = document.getElementById('closedBanner');
  const overlayTitle = document.getElementById('overlayTitle');
  const overlayText = document.getElementById('overlayText');
  const questionEl = document.getElementById('questionText');
  const livePill = document.getElementById('livePill');
  const liveLabel = document.getElementById('liveLabel');
  const displayRoomName = document.getElementById('displayRoomName');
  const statParticipants = document.getElementById('statParticipants');
  const statAnswers = document.getElementById('statAnswers');
  const liveQrPanel = document.getElementById('liveQrPanel');
  const liveQr = document.getElementById('liveQr');
  const displayLogo = document.getElementById('displayLogo');
  const displayChurchName = document.getElementById('displayChurchName');
  const waitingLink = document.getElementById('waitingLink');
  const liveLink = document.getElementById('liveLink');

  if (!roomId) {
    window.location.replace('/');
    return;
  }

  const prefersReducedMotion =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const qrSrc = `/api/rooms/${encodeURIComponent(roomId)}/qr.svg`;
  if (waitingQr) waitingQr.src = qrSrc;
  if (liveQr) liveQr.src = qrSrc;

  function setJoinUrl(url) {
    if (!url) return;
    if (waitingLink) {
      waitingLink.href = url;
      waitingLink.textContent = url;
    }
    if (liveLink) {
      liveLink.href = url;
      liveLink.textContent = url.replace(/^https?:\/\//, '');
    }
  }

  function applyBranding(branding) {
    if (!branding) return;
    if (branding.churchName && displayChurchName) {
      displayChurchName.textContent = branding.churchName;
    }
    if (branding.logoUrl && displayLogo) {
      displayLogo.src = branding.logoUrl;
      displayLogo.alt = `Logo ${branding.churchName || 'gereja'}`;
    }
  }

  if (displayLogo) {
    displayLogo.addEventListener('error', () => {
      displayLogo.hidden = true;
    });
  }

  setJoinUrl(UI.roomLinks({ id: roomId }).participant);

  fetch('/api/branding', { headers: { Accept: 'application/json' } })
    .then((response) => (response.ok ? response.json() : null))
    .then(applyBranding)
    .catch(() => {});

  let renderer = null;
  let status = 'waiting';
  let hasWords = false;

  try {
    renderer = new window.WordCloudRenderer(canvas, {
      maxWords: 150,
      maxFontCap: 200,
      padding: 12,
      // Tanpa animasi posisi: kata tidak pernah melintas di atas kata lain.
      duration: 0,
    });
  } catch (err) {
    console.error('[display] Gagal membuat word cloud:', err);
  }

  const socket = io('/room', { auth: { roomId, role: 'display' } });

  let questionTimer = null;
  const countFrames = new WeakMap();

  function setQuestion(text) {
    if (!text || questionEl.textContent === text) return;
    clearTimeout(questionTimer);
    questionEl.classList.add('is-updating');
    questionTimer = setTimeout(() => {
      questionEl.textContent = text;
      questionEl.classList.remove('is-updating');
    }, 160);
  }

  function setLivePill(state, label) {
    if (livePill) livePill.dataset.state = state;
    if (liveLabel) liveLabel.textContent = label;
  }

  function setCounter(element, value) {
    if (!element) return;
    const target = Math.max(0, Number(value) || 0);
    const from = Number(element.dataset.value || 0);
    element.dataset.value = String(target);
    if (from === target || prefersReducedMotion) {
      element.textContent = UI.formatNumber(target);
      return;
    }

    const previousFrame = countFrames.get(element);
    if (previousFrame) cancelAnimationFrame(previousFrame);

    const startedAt = performance.now();
    const duration = 520;
    const tick = (now) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      element.textContent = UI.formatNumber(Math.round(from + (target - from) * eased));
      if (progress < 1) countFrames.set(element, requestAnimationFrame(tick));
    };
    countFrames.set(element, requestAnimationFrame(tick));
  }

  function updateStats(stats) {
    if (!stats) return;
    setCounter(statParticipants, stats.participants);
    setCounter(statAnswers, stats.totalAnswers);
  }

  function setWaitingPanel(visible) {
    if (waitingQrPanel) waitingQrPanel.hidden = !visible;
  }

  function setLiveEmpty(visible, title, text) {
    if (!liveEmptyState) return;
    liveEmptyState.hidden = !visible;
    if (visible) {
      if (liveEmptyTitle && title) liveEmptyTitle.textContent = title;
      if (liveEmptyText && text) liveEmptyText.textContent = text;
    }
  }

  function applyStatus(nextStatus) {
    status = nextStatus || 'waiting';
    closedBanner.hidden = status !== 'ended';

    if (status === 'waiting') {
      setLivePill('online', 'Menunggu');
      setWaitingPanel(true);
      setLiveEmpty(false);
      if (liveQrPanel) liveQrPanel.hidden = true;
      if (overlayTitle) overlayTitle.textContent = 'Menunggu operator memulai';
      if (overlayText) {
        overlayText.textContent =
          'Scan QR di atas atau buka link peserta untuk masuk ke waiting room.';
      }
    } else if (status === 'live') {
      setLivePill('online', 'Live');
      setWaitingPanel(false);
      if (liveQrPanel) liveQrPanel.hidden = false;
      setLiveEmpty(
        !hasWords,
        'Menunggu jawaban pertama',
        'Scan QR di kanan bawah atau buka link peserta untuk bergabung dan mengirim jawaban.'
      );
    } else {
      setLivePill('offline', 'Selesai');
      setWaitingPanel(false);
      if (liveQrPanel) liveQrPanel.hidden = true;
      setLiveEmpty(
        !hasWords,
        'Sesi berakhir',
        'Terima kasih kepada semua peserta.'
      );
    }
  }

  function applyWords(words) {
    const list = Array.isArray(words) ? words : [];
    hasWords = list.length > 0;
    if (renderer) renderer.setData(list);

    if (status === 'live') {
      setLiveEmpty(
        !hasWords,
        'Menunggu jawaban pertama',
        'Scan QR di kanan bawah atau buka link peserta untuk bergabung dan mengirim jawaban.'
      );
    } else if (status === 'ended') {
      setLiveEmpty(!hasWords, 'Sesi berakhir', 'Terima kasih kepada semua peserta.');
    }
  }

  socket.on('connect', () => setLivePill('online', status === 'live' ? 'Live' : 'Terhubung'));
  socket.on('disconnect', () => setLivePill('offline', 'Menyambung ulang…'));
  socket.on('connect_error', (error) => {
    const code = error && error.data && error.data.code;
    setLivePill('offline', code === 'ROOM_NOT_FOUND' ? 'Room tidak ditemukan' : 'Offline');
  });

  socket.on('room:init', (payload) => {
    if (!payload || !payload.room) return;
    setQuestion(payload.room.question);
    setJoinUrl(payload.joinUrl);
    displayRoomName.textContent = payload.room.name || 'Room';
    document.title = `${payload.room.name || 'Room'} — Live Word Cloud`;
    applyStatus(payload.room.status);
    applyWords(payload.words);
    updateStats(payload.stats);
  });

  socket.on('room:status', (payload) => {
    if (!payload) return;
    applyStatus(payload.status);
  });

  socket.on('room:meta', (payload) => {
    if (!payload) return;
    if (payload.name) {
      displayRoomName.textContent = payload.name;
      document.title = `${payload.name} — Live Word Cloud`;
    }
    if (payload.question) setQuestion(payload.question);
  });

  socket.on('update-wordcloud', applyWords);
  socket.on('stats:update', updateStats);
  socket.on('room:deleted', () => {
    setLivePill('offline', 'Room dihapus');
    setWaitingPanel(false);
    if (liveQrPanel) liveQrPanel.hidden = true;
    setLiveEmpty(true, 'Room telah dihapus', 'Admin menutup room ini.');
    socket.disconnect();
  });

  applyStatus('waiting');
})();
