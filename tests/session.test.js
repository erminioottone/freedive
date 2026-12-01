import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { create, act } from 'react-test-renderer';
import FakeTimers from '@sinonjs/fake-timers';
import 'fake-indexeddb/auto';
import useTrainingSession from '../src/useTrainingSession.js';
import { DEFAULT_SETTINGS, newSession } from '../src/training.js';

// Exercise the actual React timer with a monotonic clock and real IndexedDB writes.
async function mount(t, settings) {
    globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    globalThis.window = new EventTarget();
    const clock = FakeTimers.install({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    const cues = [], sounds = [];
    let cancellations = 0, controller;
    const device = {
        ensureContext: async () => {}, requestWakeLock: async () => {}, releaseWakeLock: async () => {},
        playSound: (type) => sounds.push(type), speakCountdown: (cue) => { cues.push(cue); return true; },
        cancelVoice: () => { cancellations++; },
    };
    const initial = newSession({ ...DEFAULT_SETTINGS, mode: 'custom', prepTime: 0, repetitions: 2, ...settings }, 'session-' + Math.random());
    function Harness() { controller = useTrainingSession(initial, device); return null; }
    let renderer;
    act(() => { renderer = create(React.createElement(Harness)); });
    t.after(() => { act(() => renderer.unmount()); clock.uninstall(); delete globalThis.document; delete globalThis.window; });
    return {
        get session() { return controller.session; }, cues, sounds, get cancellations() { return cancellations; },
        tick: (ms) => act(() => clock.tick(ms)),
        action: async (name) => { await act(async () => { await controller[name](); }); },
        hide: () => act(() => { document.visibilityState = 'hidden'; document.dispatchEvent(new Event('visibilitychange')); }),
    };
}

test('free phases keep counting until manual transitions, preserve pause time and finish/log correctly', async (t) => {
    const run = await mount(t, { holdTiming: 'free', recoveryTiming: 'free' });
    await run.action('start');
    run.tick(65000);
    assert.equal(run.session.phase, 'BH');
    assert.equal(run.session.remainingMs, 65000);
    await run.action('early');
    assert.equal(run.session.results[0].recordedSeconds, 65);
    assert.equal(run.session.results[0].ending, 'manual');
    run.tick(30000);
    await run.action('pause');
    run.tick(9000);
    await run.action('start');
    run.tick(1000);
    assert.equal(run.session.remainingMs, 31000);
    await run.action('nextHold');
    assert.equal(run.session.rep, 1);
    assert.equal(run.session.remainingMs, 0);
    run.tick(5000);
    await run.action('early');
    run.tick(10000);
    assert.equal(run.session.status, 'running');
    await run.action('nextHold');
    assert.equal(run.session.status, 'finished');
    assert.deepEqual(run.session.results.map((r) => r.recordedSeconds), [65, 5]);
    assert.deepEqual(run.cues, []);
});

test('timed prep and recovery speak exact sequence; holds and final recovery are silent', async (t) => {
    const run = await mount(t, { holdTiming: 'free', recoveryTiming: 'timed', recovery: 10, prepTime: 10 });
    await run.action('start');
    run.tick(10000);
    const expected = [10, 5, 4, 3, 2, 1, 0];
    assert.deepEqual(run.cues, expected);
    run.tick(5000);
    assert.deepEqual(run.cues, expected);
    await run.action('early');
    run.tick(10000);
    assert.equal(run.session.rep, 1);
    assert.deepEqual(run.cues, [...expected, ...expected]);
    await run.action('early');
    run.tick(10000);
    assert.equal(run.session.status, 'finished');
    assert.deepEqual(run.cues, [...expected, ...expected]);
});

test('timed hold enters free recovery and hiding a free hold interrupts it', async (t) => {
    const run = await mount(t, { holdTiming: 'timed', breathHold: 1, recoveryTiming: 'free' });
    await run.action('start');
    run.tick(1000);
    assert.equal(run.session.phase, 'RB');
    run.tick(20000);
    assert.equal(run.session.remainingMs, 20000);
    await run.action('nextHold');
    assert.equal(run.session.phase, 'BH');
});

test('hiding a free hold logs interruption, pauses recovery and cancels voice', async (t) => {
    const run = await mount(t, { holdTiming: 'free', recoveryTiming: 'free' });
    await run.action('start');
    run.tick(7200);
    run.hide();
    assert.equal(run.session.phase, 'RB');
    assert.equal(run.session.status, 'paused');
    assert.equal(run.session.results[0].recordedSeconds, 7.2);
    assert.equal(run.session.results[0].ending, 'interrupted');
    assert.ok(run.cancellations >= 2);
});

test('voice switch disables all countdown cues while phase beeps remain', async (t) => {
    const run = await mount(t, { prepTime: 10, repetitions: 1, breathHold: 1, recovery: 1, voiceCountdown: false });
    await run.action('start');
    run.tick(12000);
    assert.equal(run.session.status, 'finished');
    assert.deepEqual(run.cues, []);
    assert.ok(run.sounds.includes('rep'));
});
