'use strict';

/**
 * BackgroundAudio tidak bisa diuji dengan Web Audio asli di Node.
 * Test ini memakai tiruan kecil untuk AudioContext, <audio>, dan MediaStream
 * supaya race start/stop serta konteks yang suspended bisa direproduksi.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const { BackgroundAudio } = require('../public/js/background-audio');

let currentAudio = null;
let currentContext = null;

class FakeTrack {
  constructor(kind) {
    this.kind = kind;
    this.readyState = 'live';
  }

  stop() {
    this.readyState = 'ended';
  }
}

class FakeStream {
  constructor(tracks) {
    this.tracks = tracks;
  }

  getTracks() {
    return this.tracks.slice();
  }

  getAudioTracks() {
    return this.tracks.filter((track) => track.kind === 'audio');
  }

  getVideoTracks() {
    return this.tracks.filter((track) => track.kind === 'video');
  }
}

class FakeAudio {
  constructor() {
    this.readyState = 4;
    this.duration = 120;
    this.currentTime = 0;
    this.paused = true;
    this.listeners = {};
    currentAudio = this;
  }

  addEventListener(type, handler) {
    (this.listeners[type] = this.listeners[type] || []).push(handler);
  }

  removeEventListener(type, handler) {
    const list = this.listeners[type];
    if (!list) return;
    const index = list.indexOf(handler);
    if (index >= 0) list.splice(index, 1);
  }

  dispatch(type) {
    for (const handler of [...(this.listeners[type] || [])]) handler({ type });
  }

  play() {
    this.paused = false;
    return Promise.resolve();
  }

  pause() {
    this.paused = true;
  }

  removeAttribute() {}

  load() {}
}

function makeContext(state = 'running') {
  const audioTrack = new FakeTrack('audio');
  const stream = new FakeStream([audioTrack]);
  return {
    state,
    currentTime: 0,
    destination: {},
    async resume() {},
    async close() {},
    createMediaElementSource() {
      return { connect() {}, disconnect() {} };
    },
    createGain() {
      return {
        gain: {
          value: 1,
          cancelScheduledValues() {},
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          cancelAndHoldAtTime() {},
        },
        connect() {},
        disconnect() {},
      };
    },
    createMediaStreamDestination() {
      return { stream };
    },
    __stream: stream,
  };
}

function install(state = 'running') {
  currentAudio = null;
  currentContext = makeContext(state);
  const createdContext = currentContext;
  globalThis.AudioContext = class {
    constructor() {
      return createdContext;
    }
  };
  globalThis.MediaStream = FakeStream;
  globalThis.document = { createElement: () => new FakeAudio() };
  return currentContext;
}

function cleanup() {
  delete globalThis.AudioContext;
  delete globalThis.MediaStream;
  delete globalThis.document;
  currentAudio = null;
  currentContext = null;
}

test('start rejects when the AudioContext stays suspended', async () => {
  install('suspended');
  try {
    const audio = new BackgroundAudio({ src: '/audio/test.mp3', fadeMs: 0 });
    await assert.rejects(() => audio.start(), /AudioContext/);
    assert.equal(audio.playing, false);
    assert.equal(audio.stream, null);
  } finally {
    cleanup();
  }
});

test('stopping while audio loads does not permanently disable start', async () => {
  install('running');
  try {
    const audio = new BackgroundAudio({ src: '/audio/test.mp3', fadeMs: 0 });
    const createElement = globalThis.document.createElement;
    globalThis.document.createElement = () => {
      const element = new FakeAudio();
      element.readyState = 0;
      return element;
    };

    const startPromise = audio.start();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const element = currentAudio;
    assert.ok(element, 'start created an audio element');

    const stopPromise = audio.stop();
    element.dispatch('canplay');

    assert.equal(await startPromise, false, 'start aborts when stop wins');
    await stopPromise;

    globalThis.document.createElement = createElement;
    const restarted = await audio.start();
    assert.equal(restarted, true, 'a later start must not be blocked forever');
    assert.ok(audio.stream ? true : false);
    await audio.stop();
  } finally {
    cleanup();
  }
});

test('start waits for an in-progress stop instead of reusing a dead stream', async () => {
  install('running');
  try {
    const audio = new BackgroundAudio({ src: '/audio/test.mp3', fadeMs: 0 });
    await audio.start();
    const firstElement = currentAudio;

    const stopPromise = audio.stop();
    const startPromise = audio.start();
    await Promise.all([stopPromise, startPromise]);

    assert.equal(audio.playing, true);
    assert.ok(audio.stream, 'restarted audio exposes a live stream');
    assert.notEqual(currentAudio, firstElement, 'a fresh element is used');
    await audio.stop();
  } finally {
    cleanup();
  }
});
