import test from 'node:test';
import assert from 'node:assert/strict';
import { countdownCue, createVoice } from '../src/countdown.js';

const session = (phase = 'PREP', rep = 0, remainingMs = 10000) => ({ phase, rep, remainingMs, table: [{ bh: 10, rb: 10 }, { bh: 10, rb: 10 }] });

test('countdown emits 10 then 5 through 1 once per second before a hold', () => {
    let marker;
    const cues = [];
    for (let remainingMs = 12000; remainingMs > 0; remainingMs -= 250) {
        const result = countdownCue(marker, session('PREP', 0, remainingMs));
        marker = result.marker;
        if (result.cue !== null) cues.push(result.cue);
    }
    assert.deepEqual(cues, [10, 5, 4, 3, 2, 1]);
    assert.equal(countdownCue(marker, session('RB', 0, 10000)).cue, 10);
});

test('holds, free recovery and final recovery never announce a countdown', () => {
    for (const phase of ['BH', 'RB']) assert.equal(countdownCue(null, session(phase, 1)).cue, null);
    const free = session('RB');
    free.table[0].rb = null;
    assert.equal(countdownCue(null, free).cue, null);
    assert.equal(countdownCue(null, session('PREP', 0, 7000)).cue, null);
});

test('voice uses English local voice, cancels stale speech and reports completion/errors', () => {
    const calls = [], statuses = [];
    const local = { lang: 'en-GB', localService: true };
    const synth = { getVoices: () => [local], cancel: () => calls.push('cancel'), speak: (u) => calls.push(u) };
    const voice = createVoice(synth, class { constructor(text) { this.text = text; } }, (s) => statuses.push(s));
    assert.equal(voice.speak(10), true);
    assert.equal(calls[0].text, 'Ten seconds left');
    assert.equal(calls[0].voice, local);
    voice.speak(5);
    assert.equal(calls[1], 'cancel');
    assert.equal(calls[2].text, '5');
    calls[2].onend();
    assert.equal(statuses.at(-1), 'ready');
    voice.speak(0);
    assert.equal(calls.at(-1).text, '0');
    calls.at(-1).onerror({ error: 'synthesis-unavailable' });
    assert.equal(statuses.at(-1), 'unavailable');
    assert.equal(createVoice(null, null, (s) => statuses.push(s)).speak(10), false);
});
