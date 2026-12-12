'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  ScreenRecorder,
  buildFilename,
  normalizePrefix,
  chooseMimeType,
  MIME_CANDIDATES,
  AUDIO_MIME_CANDIDATES,
} = require('../public/js/recorder');

const date = new Date('2026-10-28T10:15:30.000Z');

test('recording filenames use a sanitized per-room prefix', () => {
  assert.equal(
    buildFilename('CloudWords Ruang A/part 2', 'video/webm;codecs=vp9', date),
    'cloudwords-ruang-a-part-2-2026-10-28_10-15-30.webm'
  );
});

test('recording filenames fall back to the default prefix', () => {
  assert.equal(buildFilename('', 'video/webm', date), 'wordcloud-recording-2026-10-28_10-15-30.webm');
  assert.equal(buildFilename(null, 'video/webm', date), 'wordcloud-recording-2026-10-28_10-15-30.webm');
});

test('recording filenames use mp4 when the mime type is mp4', () => {
  assert.equal(
    buildFilename('room-a', 'video/mp4;codecs=h264', date),
    'room-a-2026-10-28_10-15-30.mp4'
  );
});

test('normalizePrefix strips unsafe characters and trims separators', () => {
  assert.equal(normalizePrefix('  --A B!!  '), 'a-b');
  assert.equal(normalizePrefix('../../etc/passwd'), 'etc-passwd');
  assert.equal(normalizePrefix('x'.repeat(120)).length, 80);
});

test('MIME candidates prefer MP4 before WebM', () => {
  const firstMp4 = MIME_CANDIDATES.findIndex((type) => type.startsWith('video/mp4'));
  const firstWebm = MIME_CANDIDATES.findIndex((type) => type.startsWith('video/webm'));
  assert.ok(firstMp4 >= 0);
  assert.ok(firstWebm > firstMp4);
});

test('chooseMimeType picks MP4 when the browser supports it', () => {
  const chosen = chooseMimeType((type) => type.startsWith('video/mp4'));
  assert.match(chosen, /^video\/mp4/);
});

test('chooseMimeType falls back to WebM when MP4 is unavailable', () => {
  const chosen = chooseMimeType((type) => type.startsWith('video/webm'));
  assert.match(chosen, /^video\/webm/);
});

test('chooseMimeType returns an empty string when nothing is supported', () => {
  assert.equal(chooseMimeType(() => false), '');
  assert.equal(chooseMimeType(null), '');
});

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
  const videoOnly = 'video/mp4;codecs=avc1.42E01E';
  const withAudio = 'video/mp4;codecs=avc1.42E01E,mp4a.40.2';
  const chosen = chooseMimeType((type) => type === videoOnly || type === withAudio, true);
  assert.equal(chosen, withAudio);
});

test('chooseMimeType still prefers video-only MP4 when audio is disabled', () => {
  const chosen = chooseMimeType((type) => type.startsWith('video/mp4'), false);
  assert.match(chosen, /^video\/mp4/);
  assert.ok(!chosen.includes('mp4a'));
});

test('audio MIME candidates fall back to WebM+Opus instead of audio-less MP4', () => {
  const chosen = chooseMimeType(
    (type) => type === 'video/mp4' || type === 'video/webm;codecs=vp9,opus',
    true
  );
  assert.equal(chosen, 'video/webm;codecs=vp9,opus');
});

test('stopTracks stops only the screen tracks the recorder owns', () => {
  const recorder = new ScreenRecorder();
  const video = {
    kind: 'video',
    stopped: 0,
    addEventListener() {},
    removeEventListener() {},
    stop() {
      this.stopped += 1;
    },
  };
  const audio = {
    kind: 'audio',
    stopped: 0,
    stop() {
      this.stopped += 1;
    },
  };
  recorder.stream = {
    getTracks: () => [video],
    getVideoTracks: () => [video],
  };
  recorder.recordStream = {
    getTracks: () => [video, audio],
    getAudioTracks: () => [audio],
  };

  recorder.stopTracks();

  assert.equal(video.stopped, 1);
  assert.equal(audio.stopped, 0, 'background audio owns its own track');
  assert.equal(recorder.stream, null);
  assert.equal(recorder.recordStream, null);
});
