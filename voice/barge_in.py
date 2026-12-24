"""Interrupt Bakshi by speaking over it ("barge-in").

The hard part is that the microphone also hears Bakshi's own voice coming out
of the speaker, and there is no echo canceller in this pipeline. Instead of
trying to subtract the echo, the detector learns how loud the echo is relative
to what is being played (the echo gain) and reacts at once to microphone energy
that is clearly louder than that for long enough to be a person talking.

That alone misses a normal voice, so the detector also learns how late the echo
arrives and follows its loudness from moment to moment. Sound that does not fit
may be the user: Bakshi turns its own voice down and listens. Its echo fades
with it, a person does not. A canceller would not do here: the owner's speaker
is on Bluetooth, which adds delay and changes the sound.

Design rules:

* Fail safe. If the echo is as loud as the user (speaker next to the mic, high
  volume), barge-in simply does not trigger; the Stop button and hotkey still
  work. It must never cut a reply off because of Bakshi's own voice.
* Self-healing. A trigger that is not followed by real user speech counts as a
  false trigger: the margin is raised, and after two in a row the feature
  switches itself off for the session (``auto`` mode).
* Private. Audio is held in memory only for the pre-roll and the hand-off to
  the normal capture path; nothing is written to disk here.
"""

from __future__ import annotations

import bisect
import math
import queue
import re
import threading
import time
from collections import deque
from dataclasses import dataclass, field
from typing import Callable, Protocol


SAMPLE_RATE = 16_000
BLOCK_SIZE = 512

# Stop requests in English, Bengali and Hindi (script and romanised), so a
# Bengali or Hindi "stop" after a barge-in silences Bakshi like "stop" does.
_STOP_WORDS = (
    r"stop|stop it|stop talking|stop speaking|wait|hold on|pause|cancel|quiet|be quiet|silence|"
    r"listen|listen to me|don't speak|don't talk|one second|one sec|one minute|hang on|let me finish|"
    r"enough|that's enough|that is enough|shut up|never mind|nevermind|okay stop|ok stop|"
    # Bengali: thamo / thamun / theme jao / chup / chup koro / ar na / darao / ek minute
    r"থামো|থামুন|থাম|থেমে যাও|থামো তো|চুপ|চুপ করো|চুপ কর|চুপ করুন|আর না|দাঁড়াও|এক মিনিট|"
    # Hindi: ruko / rukiye / ruk jao / bas / bas karo / chup / chup ho jao / thehro / ek minute / rehne do
    r"रुको|रुकिए|रुक जाओ|बस|बस करो|बस कीजिए|चुप|चुप हो जाओ|चुप रहो|ठहरो|एक मिनट|रहने दो|"
    r"ruko|ruk jao|bas|bas karo|chup|chup karo|chup koro|thamo|thamun|rehne do"
)
_STOP_PHRASE = re.compile(
    r"^(?:(?:hey|ok|okay|please|just|bro|no|bakshi|বকশী|বকশি|बख्शी|ভাই|भाई)[\s,.!]+)*"
    rf"(?:{_STOP_WORDS})"
    # Any run of stop words: "wait, stop", "stop stop", "bas, ruk jao" (reliability sprint P1-4).
    rf"(?:[\s,.!?।]+(?:{_STOP_WORDS}|please|bakshi|bro|now|এবার|এখন|প্লিজ|অব|अब|प्लीज़|प्लीज|ভাই|भाई))*[.!?।]*$",
    re.IGNORECASE,
)


def is_stop_phrase(text: str) -> bool:
    """True when the whole utterance only asks Bakshi to stop talking."""

    return bool(_STOP_PHRASE.match(text.strip()))


# Letters, digits and apostrophes in any script, plus the Devanagari and Bengali
# blocks whole (their vowel signs are combining marks that \w does not cover),
# minus the danda marks । ॥ that end sentences.
_WORD = re.compile(r"(?:[^\W_]|[ऀ-ॣ०-৿'])+")


def _words(text: str) -> list[str]:
    return _WORD.findall(text.casefold())


#: One-word replies to a question ("Say yes.", "Hindi or Bengali?").
_ANSWER_WORDS = frozenset({
    "yes", "yeah", "yep", "no", "nope", "ok", "okay", "sure", "haan", "ha", "na", "nahi", "hmm",
    "হ্যাঁ", "হ্যা", "না", "ঠিক", "हाँ", "हां", "नहीं", "ना", "ठीक",
})


def looks_like_echo(transcript: str, spoken_reply: str, *, allow_short_answers: bool = False) -> bool:
    """True when a "user" transcript is really Bakshi's own reply heard back.

    After playback is cut, the speaker still emits a short tail. If that tail
    is transcribed, its words appear in order inside the reply being spoken.
    Acting on it would make Bakshi answer itself, so it is discarded.

    ``allow_short_answers`` (after playback, nothing awaiting a voice approval):
    one word that answers the reply's question, or is a yes/no word, is the
    user's answer, not echo (reliability sprint P1-6).
    """

    heard = _words(transcript)
    reply = _words(spoken_reply)
    if not heard or not reply:
        return False
    if is_stop_phrase(transcript):
        return False  # A stop request is honored even if the reply contained the word.
    if len(heard) == 1:
        if allow_short_answers and ("?" in spoken_reply or heard[0] in _ANSWER_WORDS):
            return False
        return heard[0] in reply
    reply_pairs = set(zip(reply, reply[1:]))
    heard_pairs = list(zip(heard, heard[1:]))
    matched = sum(1 for pair in heard_pairs if pair in reply_pairs)
    return matched / len(heard_pairs) >= 0.6


class EchoModel:
    """What Bakshi's own voice should sound like at the microphone right now.

    Learns the delay (sound buffer, Bluetooth, room) and the gain by comparing
    the loudness contour played with the one heard. Loudness only: it survives
    the speaker's own processing, which a waveform canceller does not.
    """

    MAX_LAG = 0.7
    STEP = 0.032
    #: Neighbouring moments that also count, for a delay that is a little off.
    SPREAD = (-0.064, -0.032, 0.0, 0.032)

    def __init__(self, minimum_level: float) -> None:
        self.minimum_level = minimum_level
        self.lag: float | None = None
        self.gain = 0.0
        self.reset()

    def reset(self) -> None:
        """A new reply. The delay and gain are kept: the speaker is the same."""

        self._starts: list[float] = []
        self._levels: list[tuple[float, bool]] = []
        self._ends_at = 0.0
        self._heard: deque[tuple[float, float]] = deque(maxlen=round(4.0 / self.STEP))
        self._tail = 0.0
        self._fit_at = 0.0

    def note(self, level: float, now: float, scale: float, seconds: float) -> None:
        # The speaker buffer takes several blocks at once; each plays when the one before it ends.
        start = max(now, self._ends_at)
        self._ends_at = start + seconds
        self._starts.append(start)
        self._levels.append((level * scale, scale < 1.0))
        if len(self._starts) > 400:
            del self._starts[:200], self._levels[:200]

    def _played(self, at: float) -> tuple[float, bool]:
        index = bisect.bisect_right(self._starts, at) - 1
        if index < 0 or (index == len(self._starts) - 1 and at >= self._ends_at):
            return 0.0, False
        return self._levels[index]

    def expected(self, now: float) -> tuple[float, bool]:
        """The echo's level now, and whether it is already the turned-down voice."""

        assert self.lag is not None
        near = [self._played(now - self.lag + offset) for offset in self.SPREAD]
        self._tail = max(self._tail * 0.7, max(level for level, _ in near))  # the room rings on
        return self.gain * self._tail, near[0][1]

    def hear(self, rms: float, now: float) -> None:
        self._heard.append((now, rms))
        if now < self._fit_at or len(self._heard) < 40:
            return
        self._fit_at = now + 0.5
        best = 0.0
        found: tuple[float, list[float]] | None = None
        heard = [level for _, level in self._heard]
        for step in range(round(self.MAX_LAG / self.STEP) + 1):
            lag = step * self.STEP
            played = [self._played(at - lag)[0] for at, _ in self._heard]
            match = _correlation(played, heard)
            if match > best:
                best, found = match, (lag, played)
        if found is None or best < 0.6:
            return  # someone else is talking, or too little was played
        lag, played = found
        ratios = sorted(level / reference for level, reference in zip(heard, played) if reference >= self.minimum_level)
        if len(ratios) < 20:
            return
        gain = ratios[int(len(ratios) * 0.75)]
        # Rises slowly: the user's own voice in the mix must not be learned as echo.
        self.gain = gain if self.lag is None else min(0.6 * self.gain + 0.4 * gain, 1.05 * self.gain)
        self.lag = lag


def _correlation(first: list[float], second: list[float]) -> float:
    count = len(first)
    mean_first, mean_second = sum(first) / count, sum(second) / count
    spread_first = sum((value - mean_first) ** 2 for value in first)
    spread_second = sum((value - mean_second) ** 2 for value in second)
    if spread_first <= 0 or spread_second <= 0:
        return 0.0
    both = sum((a - mean_first) * (c - mean_second) for a, c in zip(first, second))
    return both / math.sqrt(spread_first * spread_second)


class BargeInDetector:
    """Decide, block by block, whether the user is talking over the playback.

    ``note_playback`` is fed the level of each block written to the speaker;
    ``observe`` is fed the level of each microphone block and returns ``True``
    once sustained speech well above the expected echo has been heard.
    """

    def __init__(
        self,
        *,
        margin: float = 2.2,
        hold_ms: int = 260,
        window_ms: int = 450,
        calibration_ms: int = 1000,
        reference_window_ms: int = 1200,
        minimum_floor: float = 0.006,
        ambient_multiplier: float = 4.0,
        minimum_reference: float = 0.004,
        duck_level: float = 0.25,
        duck_margin: float = 1.25,
        sure_margin: float = 2.3,
        duck_hold_ms: int = 100,
        duck_verify_ms: int = 900,
        duck_confirm_ms: int = 160,
    ) -> None:
        if margin < 1.0:
            raise ValueError("margin must be at least 1.0")
        if hold_ms <= 0 or window_ms < hold_ms:
            raise ValueError("window_ms must be at least hold_ms, and both positive")
        self.margin = margin
        self.hold_seconds = hold_ms / 1000
        self.window_seconds = window_ms / 1000
        self.calibration_seconds = calibration_ms / 1000
        self.reference_window_seconds = reference_window_ms / 1000
        self.minimum_floor = minimum_floor
        self.ambient_multiplier = ambient_multiplier
        self.minimum_reference = minimum_reference
        self.duck_level = duck_level
        #: Raised after every false alarm, so a speaker that keeps fooling it is ducked less.
        self.duck_margin = duck_margin
        self._first_margin = margin
        self.sure_margin = sure_margin
        self.duck_hold_seconds = duck_hold_ms / 1000
        self.duck_verify_seconds = duck_verify_ms / 1000
        self.duck_confirm_seconds = duck_confirm_ms / 1000
        self.echo = EchoModel(minimum_reference)
        self._lock = threading.Lock()
        #: Echo gain remembered across replies so later replies are interruptible from the start.
        self.learned_gain: float | None = None
        self._reset_locked()

    def _reset_locked(self) -> None:
        self._playback: deque[tuple[float, float]] = deque()
        self._hot: deque[tuple[float, float, bool]] = deque()
        self._ambient: deque[float] = deque(maxlen=60)
        self._playback_started_at: float | None = None
        self._calibration_peak = 0.0
        self._calibrated = False
        self._gain: float | None = self.learned_gain
        self._absorb_limit = 0.0
        self._maybe: deque[tuple[float, float]] = deque()
        self._sure: deque[tuple[float, float]] = deque()
        self._runs: dict[str, int] = {}
        self.echo.reset()
        self._ducked_at: float | None = None
        self._quiet_since: float | None = None
        self._duck_heard = 0.0
        self._duck_again_at = 0.0

    def reset(self) -> None:
        """Start a new playback. The learned echo gain is kept."""

        with self._lock:
            self._reset_locked()

    @property
    def echo_gain(self) -> float | None:
        with self._lock:
            return self._gain

    @property
    def playback_scale(self) -> float:
        """How loud Bakshi should speak right now: 1.0, or lower while it checks for the user."""

        with self._lock:
            return 1.0 if self._ducked_at is None else self.duck_level

    @property
    def ducked_at(self) -> float | None:
        with self._lock:
            return self._ducked_at

    def _sustained(self, name: str, loud: bool, block_seconds: float) -> float:
        """Seconds to count for this block: a syllable lasts three blocks (0.1 s), a key click does not."""

        run = self._runs[name] = self._runs.get(name, 0) + 1 if loud else 0
        return 0.0 if run < 3 else 3 * block_seconds if run == 3 else block_seconds

    def _check_quietly(self, mic_rms: float, now: float, block_seconds: float) -> bool:
        """Turn the voice down on a possible interruption; True when a person is still heard then."""

        if self.echo.lag is None:
            return False
        echo, turned_down = self.echo.expected(now)
        # The policy raises ``margin`` after a false stop; these two follow it.
        strict = max(1.0, self.margin / self._first_margin)
        odd = mic_rms > max(self._floor(), strict * self.duck_margin * echo)
        odd_seconds = self._sustained("odd", odd, block_seconds)
        # Far above the echo there is nothing to check.
        sure_seconds = self._sustained("sure", mic_rms > max(1.5 * self._floor(), strict * self.sure_margin * echo), block_seconds)
        if sure_seconds:
            self._sure.append((now, sure_seconds))
        while self._sure and self._sure[0][0] < now - self.window_seconds:
            self._sure.popleft()
        if sum(duration for _, duration in self._sure) >= self.hold_seconds:
            return True
        if self._ducked_at is None:
            if odd_seconds and now >= self._duck_again_at:
                self._maybe.append((now, odd_seconds))
            while self._maybe and self._maybe[0][0] < now - self.window_seconds:
                self._maybe.popleft()
            if sum(duration for _, duration in self._maybe) >= self.duck_hold_seconds:
                self._maybe.clear()
                self._ducked_at, self._quiet_since, self._duck_heard = now, None, 0.0
            return False
        if self._quiet_since is None and turned_down:
            self._quiet_since = now
        if self._quiet_since is not None and odd_seconds:
            self._duck_heard += odd_seconds
            if self._duck_heard >= self.duck_confirm_seconds:
                return True
        waited = now - (self._quiet_since if self._quiet_since is not None else self._ducked_at + self.echo.MAX_LAG)
        if waited >= self.duck_verify_seconds:
            self._ducked_at = None
            self._duck_again_at = now + 1.5
            self.duck_margin = min(3.0, self.duck_margin * 1.15)
        return False

    def note_playback(self, rms: float, now: float, seconds: float = 0.05) -> None:
        """``rms`` is the level before any ducking."""

        with self._lock:
            self._playback.append((now, max(0.0, rms)))
            self.echo.note(max(0.0, rms), now, 1.0 if self._ducked_at is None else self.duck_level, seconds)
            if self._playback_started_at is None and rms >= self.minimum_reference:
                self._playback_started_at = now

    def _reference(self, now: float) -> float:
        cutoff = now - self.reference_window_seconds
        while self._playback and self._playback[0][0] < cutoff:
            self._playback.popleft()
        return max((level for _, level in self._playback), default=0.0)

    def _floor(self) -> float:
        if not self._ambient:
            return self.minimum_floor
        ordered = sorted(self._ambient)
        ambient = ordered[len(ordered) // 2]
        return max(self.minimum_floor, ambient * self.ambient_multiplier)

    def observe(self, mic_rms: float, now: float, block_seconds: float) -> bool:
        with self._lock:
            if self._playback_started_at is None:
                # Nothing has reached the speaker yet: this is the room's own noise level.
                self._ambient.append(mic_rms)
                return False

            if self._ducked_at is None:
                self.echo.hear(mic_rms, now)
            reference = self._reference(now)
            ratio = mic_rms / reference if reference >= self.minimum_reference else None
            calibrating = now - self._playback_started_at < self.calibration_seconds
            if calibrating:
                if ratio is not None:
                    self._calibration_peak = max(self._calibration_peak, ratio)
                if self.learned_gain is None:
                    return False  # First reply: nothing to compare against yet.
            elif not self._calibrated:
                self._calibrated = True
                peak = self._calibration_peak
                self.learned_gain = peak if self.learned_gain is None else 0.5 * self.learned_gain + 0.5 * peak
                self._gain = max(self.learned_gain, peak)
                self._absorb_limit = self._gain * 1.25

            gain = self._gain if self._gain is not None else 0.0
            # Until this reply's own calibration finishes, be more conservative.
            margin = self.margin * (1.5 if calibrating else 1.0)
            threshold = max(self._floor(), margin * gain * reference)
            hot = mic_rms > threshold
            if not hot and not calibrating and ratio is not None and ratio > gain:
                # Echo slightly louder than calibrated (volume change, room): absorb it slowly,
                # but only a little, so a user who starts softly is not learned as echo (2026-12-19).
                self._gain = min(max(gain, self._absorb_limit), gain + 0.1 * (ratio - gain))

            self._hot.append((now, block_seconds, hot))
            cutoff = now - self.window_seconds
            while self._hot and self._hot[0][0] < cutoff:
                self._hot.popleft()
            hot_seconds = sum(duration for _, duration, is_hot in self._hot if is_hot)
            if hot and hot_seconds >= self.hold_seconds:
                return True
            return self._check_quietly(mic_rms, now, block_seconds)


@dataclass(slots=True)
class BargeInPolicy:
    """Whether barge-in may run, and what happens after false triggers."""

    mode: str = "auto"
    margin: float = 2.2
    max_margin: float = 6.0
    disable_after: int = 2
    consecutive_false: int = field(default=0, init=False)
    total_triggers: int = field(default=0, init=False)
    total_false: int = field(default=0, init=False)
    disabled_reason: str | None = field(default=None, init=False)
    #: A noisy moment must not cost the user the whole session.
    pause_seconds: float = 300.0
    clock: Callable[[], float] = time.monotonic
    _paused_until: float = field(default=0.0, init=False)

    def __post_init__(self) -> None:
        if self.mode not in {"auto", "on", "off"}:
            raise ValueError("barge-in mode must be auto, on, or off")
        if self.mode == "off":
            self.disabled_reason = "configured_off"

    @property
    def enabled(self) -> bool:
        if self.disabled_reason == "repeated_false_triggers" and self.clock() >= self._paused_until:
            self.disabled_reason = None
            self.consecutive_false = 0
        return self.disabled_reason is None

    def record(self, *, genuine: bool) -> None:
        self.total_triggers += 1
        if genuine:
            self.consecutive_false = 0
            return
        self.total_false += 1
        self.consecutive_false += 1
        self.margin = min(self.max_margin, self.margin * 1.3)
        if self.mode == "auto" and self.consecutive_false >= self.disable_after:
            self.disabled_reason = "repeated_false_triggers"
            self._paused_until = self.clock() + self.pause_seconds

    def describe(self) -> dict[str, object]:
        return {
            "mode": self.mode,
            "enabled": self.enabled,
            "disabledReason": self.disabled_reason,
            "margin": round(self.margin, 2),
            "triggers": self.total_triggers,
            "falseTriggers": self.total_false,
        }


class AudioBlockSource(Protocol):
    """Blocks of 16 kHz mono float32 samples; ``None`` means the source ended."""

    def read(self) -> object | None: ...

    def close(self) -> None: ...


def _open_input_stream(device: int | None) -> object:
    import sounddevice as sd

    from .audio_devices import preferred_input_device

    stream = sd.InputStream(
        samplerate=SAMPLE_RATE,
        blocksize=BLOCK_SIZE,
        channels=1,
        dtype="float32",
        device=device if device is not None else preferred_input_device(sd),
    )
    stream.start()
    return stream


class BargeInMonitor:
    """Listen on the microphone during playback; after a trigger, keep the audio flowing.

    Once triggered the monitor stays open and queues microphone blocks,
    starting with a short pre-roll, so the capture step can continue from the
    same stream without losing the first words of the interruption.
    """

    def __init__(
        self,
        detector: BargeInDetector,
        *,
        on_barge_in: Callable[[], None],
        device: int | None = None,
        capture_allowed: Callable[[], bool] | None = None,
        preroll_seconds: float = 0.45,
        max_handoff_seconds: float = 30.0,
        open_stream: Callable[[int | None], object] = _open_input_stream,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.detector = detector
        self.on_barge_in = on_barge_in
        self.device = device
        self.capture_allowed = capture_allowed
        self.open_stream = open_stream
        self.clock = clock
        block_seconds = BLOCK_SIZE / SAMPLE_RATE
        self.preroll_seconds = preroll_seconds
        quiet_check = EchoModel.MAX_LAG + detector.duck_verify_seconds
        self._preroll: deque[tuple[float, object]] = deque(maxlen=max(1, round((preroll_seconds + quiet_check) / block_seconds)))
        self._queue: queue.Queue[object | None] = queue.Queue(maxsize=max(8, round(max_handoff_seconds / block_seconds)))
        self._stop = threading.Event()
        self._triggered = threading.Event()
        self._thread: threading.Thread | None = None
        self.failure: str | None = None

    @property
    def triggered(self) -> bool:
        return self._triggered.is_set()

    def start(self) -> None:
        self.detector.reset()
        self._thread = threading.Thread(target=self._run, name="BakshiBargeIn", daemon=True)
        self._thread.start()

    def note_playback(self, rms: float) -> None:
        """Called by the TTS adapter for every block it writes to the speaker."""

        self.detector.note_playback(rms, self.clock())

    def playback_scale(self) -> float:
        """Asked by the TTS adapter before every block it writes."""

        return self.detector.playback_scale

    def _allowed(self) -> bool:
        if self.capture_allowed is None:
            return True
        try:
            return bool(self.capture_allowed())
        except Exception:
            return False

    def _run(self) -> None:
        import numpy as np

        stream: object | None = None
        try:
            stream = self.open_stream(self.device)
            block_seconds = BLOCK_SIZE / SAMPLE_RATE
            while not self._stop.is_set():
                block, _overflowed = stream.read(BLOCK_SIZE)  # type: ignore[attr-defined]
                samples = np.asarray(block, dtype=np.float32).reshape(-1)
                if self._triggered.is_set():
                    # After a trigger the session lock still applies to what is recorded.
                    if not self._allowed():
                        break
                    try:
                        self._queue.put_nowait(samples)
                    except queue.Full:
                        break
                    continue
                now = self.clock()
                self._preroll.append((now, samples))
                rms = float(np.sqrt(np.mean(samples * samples))) if len(samples) else 0.0
                if self.detector.observe(rms, now, block_seconds):
                    # The user's first words came before the quiet check, not after it.
                    since = (self.detector.ducked_at or now) - self.preroll_seconds
                    for at, earlier in self._preroll:
                        if at < since:
                            continue
                        self._queue.put_nowait(earlier)
                    self._preroll.clear()
                    self._triggered.set()
                    try:
                        self.on_barge_in()
                    except Exception:
                        pass
        except Exception as error:
            # A busy or missing microphone must not affect the reply being spoken.
            self.failure = type(error).__name__
        finally:
            if stream is not None:
                for method in ("stop", "close"):
                    try:
                        getattr(stream, method)()
                    except Exception:
                        pass
            try:
                self._queue.put_nowait(None)
            except queue.Full:
                pass

    def read(self) -> object | None:
        """Next microphone block after a trigger, or ``None`` when the source has ended."""

        while True:
            try:
                return self._queue.get(timeout=0.5)
            except queue.Empty:
                thread = self._thread
                if thread is None or not thread.is_alive():
                    return None

    def close(self) -> None:
        self._stop.set()
        thread = self._thread
        if thread is not None and thread is not threading.current_thread():
            thread.join(timeout=2.0)
        # Drop any audio that was never consumed.
        while True:
            try:
                self._queue.get_nowait()
            except queue.Empty:
                break
