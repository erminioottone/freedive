// Emit only the current cue, never a backlog after a delayed browser tick.
export function countdownCue(previous, session) {
    const seconds = Math.ceil(session.remainingMs / 1000);
    const key = `${session.rep}:${session.phase}`;
    const beforeHold = session.phase === 'PREP' ||
        (session.phase === 'RB' && session.rep < session.table.length - 1);
    const free = session.phase === 'RB' && session.table[session.rep].rb === null;
    const fresh = previous?.key !== key || previous.seconds !== seconds;
    return {
        marker: { key, seconds },
        cue: beforeHold && !free && fresh && [10, 5, 4, 3, 2, 1].includes(seconds) ? seconds : null,
    };
}

export function createVoice(synthesis, Utterance, onStatus) {
    let active = null;
    const cancel = () => {
        if (active) { synthesis?.cancel(); active = null; }
    };
    const speak = (seconds) => {
        if (!synthesis || !Utterance) { onStatus('unavailable'); return false; }
        cancel();
        const utterance = new Utterance(seconds === 10 ? 'Ten seconds left' : String(seconds));
        utterance.lang = 'en-US';
        // Prefer an on-device voice so it can also work offline.
        const voices = synthesis.getVoices();
        utterance.voice = voices.find((voice) => voice.localService && voice.lang.startsWith('en')) ||
            voices.find((voice) => voice.lang.startsWith('en')) || null;
        utterance.onend = () => { if (active === utterance) { active = null; onStatus('ready'); } };
        utterance.onerror = (event) => {
            if (active === utterance && !['canceled', 'interrupted'].includes(event.error)) {
                active = null; onStatus('unavailable');
            }
        };
        active = utterance;
        try { synthesis.speak(utterance); return true; }
        catch { active = null; onStatus('unavailable'); return false; }
    };
    return { speak, cancel };
}
