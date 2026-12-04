"""Deliver local reminders between conversations, never via the cloud brain.

The server is the only schedule writer. A crash after playback but before its
acknowledgement can repeat an alert after lease expiry (at-least-once delivery).
"""
from __future__ import annotations

import json
import time
import urllib.request
from dataclasses import dataclass, field
from typing import Callable, Protocol

from .local_endpoint import local_base_url


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        raise RuntimeError("Reminder bridge redirects are not allowed")


class DeliveryClient(Protocol):
    def claim(self) -> dict | None: ...
    def finish(self, item: dict, spoken: bool) -> None: ...


class LocalReminderClient:
    def __init__(self, token: str):
        if len(token) < 32:
            raise ValueError("Reminder bridge requires launcher authentication")
        self.token = token
        self.endpoint = local_base_url() + "/api/reminders/delivery"
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def _post(self, payload: dict) -> dict | None:
        request = urllib.request.Request(
            self.endpoint, data=json.dumps(payload).encode(), method="POST",
            headers={"Content-Type": "application/json", "Authorization": "Bearer " + self.token},
        )
        with self.opener.open(request, timeout=2.0) as response:
            raw = response.read(8193)
            if len(raw) > 8192:
                raise ValueError("Oversized reminder response")
            body = json.loads(raw)
        if not isinstance(body, dict) or "reminder" not in body:
            raise ValueError("Invalid reminder response")
        item = body["reminder"]
        if item is not None and (not isinstance(item, dict)
            or any(not isinstance(item.get(key), str) for key in ("id", "text"))
            or len(item["text"]) > 240):
            raise ValueError("Invalid reminder response")
        return item

    def claim(self) -> dict | None:
        item = self._post({"action": "claim"})
        if item is not None and not isinstance(item.get("deliveryId"), str):
            raise ValueError("Invalid reminder claim")
        return item

    def finish(self, item: dict, spoken: bool) -> None:
        self._post({"action": "finish", "id": item["id"], "deliveryId": item["deliveryId"], "spoken": spoken})


@dataclass(slots=True)
class ReminderPoller:
    client: DeliveryClient
    speak: Callable[[str], bool]
    enabled: Callable[[], bool] = lambda: True
    clock: Callable[[], float] = time.monotonic
    interval_seconds: float = 2.0
    _next_poll: float = field(default=0.0, init=False)
    _pending_ack: tuple[dict, bool] | None = field(default=None, init=False)

    def tick(self) -> None:
        if self.clock() < self._next_poll:
            return
        self._next_poll = self.clock() + self.interval_seconds
        self.poll_once()

    def poll_once(self) -> None:
        try:
            if self._pending_ack is not None:
                self.client.finish(*self._pending_ack)
                self._pending_ack = None
                return
            if not self.enabled():
                return
            item = self.client.claim()
            if item is None:
                return
            spoken = False
            try:
                if self.enabled():
                    spoken = self.speak("Reminder: " + item["text"]) is True
            except Exception as error:
                print(f"bakshi.voice.reminder speak_failure={type(error).__name__}", flush=True)
            self._pending_ack = (item, spoken)
            self.client.finish(item, spoken)
            self._pending_ack = None
        except Exception as error:
            print(f"bakshi.voice.reminder failure={type(error).__name__}", flush=True)
            self._next_poll = self.clock() + 30.0
