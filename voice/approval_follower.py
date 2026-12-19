"""Speak the answer of a voice request that was approved in the Windows dialog.

A voice request that needs a trusted approval ("what's on my screen?", "click
Run") ends with "Check it on screen, then click Yes in the Windows dialog."
The HUD continues the request after the owner's Yes and the answer lands in
the local conversation, but nothing spoke it. This follower watches the local
conversation (loopback only, numbers and that one answer's text) until the
approval is resolved, then speaks the first new assistant message once,
through the same between-turns path as reminders. A disappeared approval
with no answer can announce cancellation; a new voice turn stops following.
"""

from __future__ import annotations

import json
import threading
import time
import urllib.request
from datetime import datetime
from typing import Callable, Protocol

from .local_endpoint import local_base_url

MAX_SNAPSHOT_BYTES = 512 * 1024


class ConversationClient(Protocol):
    def snapshot(self) -> dict: ...


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise RuntimeError("Conversation bridge redirects are not allowed")


def _epoch_ms(value: object) -> int | None:
    if not isinstance(value, str):
        return None
    try:
        return int(datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return None


def parse_conversation_snapshot(body: object) -> dict:
    """Keep only what the follower needs: pending challenge id, busy flag, messages."""
    if not isinstance(body, dict) or not isinstance(body.get("messages"), list):
        raise ValueError("Invalid conversation snapshot")
    pending = body.get("pending")
    pending_id = pending.get("id") if isinstance(pending, dict) and isinstance(pending.get("id"), str) else None
    messages = []
    for item in body["messages"]:
        if not isinstance(item, dict):
            continue
        at = _epoch_ms(item.get("timestamp"))
        if (isinstance(item.get("id"), str) and item.get("role") in {"user", "assistant"}
                and isinstance(item.get("text"), str) and at is not None):
            entry = {"id": item["id"], "role": item["role"], "text": item["text"], "at": at}
            if isinstance(item.get("confirmationId"), str):
                entry["confirmation_id"] = item["confirmationId"]
            messages.append(entry)
    return {"pending_id": pending_id, "busy": body.get("busy") is True, "messages": messages}


class LocalConversationClient:
    """Read-only loopback client for `GET /api/conversation?sessionId=local`."""

    def __init__(self, token: str | None = None) -> None:
        self.token = token
        self.endpoint = local_base_url() + "/api/conversation?sessionId=local"
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirect())

    def snapshot(self) -> dict:
        headers = {"Accept": "application/json"}
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        request = urllib.request.Request(self.endpoint, headers=headers, method="GET")
        with self.opener.open(request, timeout=2.0) as response:
            raw = response.read(MAX_SNAPSHOT_BYTES + 1)
        if len(raw) > MAX_SNAPSHOT_BYTES:
            raise ValueError("Oversized conversation snapshot")
        return parse_conversation_snapshot(json.loads(raw))


class ApprovalFollower:
    def __init__(
        self,
        client: ConversationClient,
        speak: Callable[[str], bool],
        *,
        poll_seconds: float = 1.0,
        max_wait_seconds: float = 300.0,
        settle_seconds: float = 10.0,
        retry_seconds: float = 0.5,
        speak_window_seconds: float = 30.0,
        announce_cancel: bool = True,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.client = client
        self.speak = speak
        self.poll_seconds = poll_seconds
        self.max_wait_seconds = max_wait_seconds
        self.settle_seconds = settle_seconds
        #: `speak` returns False while a voice turn holds the speaker; try again.
        self.retry_seconds = retry_seconds
        self.speak_window_seconds = speak_window_seconds
        self.announce_cancel = announce_cancel
        self.clock = clock
        self._lock = threading.Lock()
        self._stop: threading.Event | None = None
        self._thread: threading.Thread | None = None

    def follow(self, challenge_id: str, *, since_ms: int) -> None:
        """Start following one approval; replaces any earlier one."""
        self.cancel()
        stop = threading.Event()
        thread = threading.Thread(
            target=self._run, args=(challenge_id, since_ms, stop), name="BakshiApprovalFollower", daemon=True,
        )
        with self._lock:
            self._stop, self._thread = stop, thread
        thread.start()

    def cancel(self) -> None:
        with self._lock:
            if self._stop is not None:
                self._stop.set()

    def join(self, timeout: float | None = None) -> None:
        thread = self._thread
        if thread is not None:
            thread.join(timeout)

    def _speak_when_free(self, text: str, stop: threading.Event) -> None:
        """Speak once; while the voice is busy (another turn), retry for a while."""
        deadline = self.clock() + self.speak_window_seconds
        while not stop.is_set():
            try:
                if self.speak(text):
                    return
            except Exception:
                return  # voice off / Quiet / lock: the HUD still shows the answer
            if self.clock() >= deadline:
                return
            stop.wait(self.retry_seconds)

    def _run(self, challenge_id: str, since_ms: int, stop: threading.Event) -> None:
        deadline = self.clock() + self.max_wait_seconds
        resolved_at: float | None = None
        while not stop.is_set() and self.clock() < deadline:
            try:
                snap = self.client.snapshot()
            except Exception:
                snap = None  # server restarting or busy: try again
            if stop.is_set():
                return
            if snap is None or snap.get("busy") or snap.get("pending_id") == challenge_id:
                resolved_at = None
            elif snap.get("pending_id") is not None:
                return  # another approval superseded this one
            else:
                # Only the answer to this approval: a newer reply to another request is never spoken here.
                answers = [
                    message for message in snap.get("messages", [])
                    if message.get("role") == "assistant" and message.get("confirmation_id") == challenge_id
                    and message.get("at", 0) >= since_ms
                ]
                if answers:
                    text = str(answers[-1].get("text", "")).strip()
                    if text:
                        self._speak_when_free(text, stop)
                    return
                if resolved_at is None:
                    resolved_at = self.clock()
                elif self.clock() - resolved_at >= self.settle_seconds:
                    if self.announce_cancel:
                        self._speak_when_free("Okay, cancelled.", stop)
                    return
            stop.wait(self.poll_seconds)
