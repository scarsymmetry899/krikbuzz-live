export function speechAvailable() {
  return typeof window !== "undefined" && typeof window.speechSynthesis !== "undefined";
}

export function recognitionAvailable() {
  return typeof window !== "undefined" && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function createSpeaker() {
  let rate = 1;
  let muted = false;
  let paused = false;
  let speaking = false;
  let pending = null;
  let onChange = () => {};

  function notify() {
    onChange({ speaking, paused, muted, rate, available: speechAvailable() });
  }

  function speakNow(text) {
    if (!speechAvailable() || muted || !text) {
      speaking = false;
      notify();
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = rate;
    utter.onend = () => {
      speaking = false;
      const next = pending;
      pending = null;
      if (next && !muted && !paused) speakNow(next);
      else notify();
    };
    utter.onerror = () => {
      speaking = false;
      pending = null;
      notify();
    };
    speaking = true;
    paused = false;
    notify();
    window.speechSynthesis.speak(utter);
  }

  return {
    setListener(fn) {
      onChange = fn || (() => {});
    },
    setRate(value) {
      rate = value;
      notify();
    },
    setMuted(value) {
      muted = Boolean(value);
      if (muted) {
        pending = null;
        if (speechAvailable()) window.speechSynthesis.cancel();
        speaking = false;
        paused = false;
      }
      notify();
    },
    speak(text, { replace = false } = {}) {
      if (!text || muted || !speechAvailable()) return;
      if (speaking && !replace) {
        pending = text;
        return;
      }
      pending = null;
      speakNow(text);
    },
    enqueueLatest(text) {
      if (!text || muted || !speechAvailable()) return;
      if (!speaking) {
        speakNow(text);
        return;
      }
      pending = text;
    },
    pause() {
      if (!speechAvailable()) return;
      if (window.speechSynthesis.speaking) {
        window.speechSynthesis.pause();
        paused = true;
        notify();
      }
    },
    resume() {
      if (!speechAvailable() || muted) return;
      if (paused) {
        window.speechSynthesis.resume();
        paused = false;
        notify();
        return;
      }
      if (pending) {
        const next = pending;
        pending = null;
        speakNow(next);
      }
    },
    stop() {
      pending = null;
      if (speechAvailable()) window.speechSynthesis.cancel();
      speaking = false;
      paused = false;
      notify();
    },
    snapshot() {
      return { speaking, paused, muted, rate, available: speechAvailable() };
    },
  };
}
