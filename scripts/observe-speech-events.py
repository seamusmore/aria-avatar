"""Read-only observer for the hermes-speech events service (18794).

Establishes the application-level SUBSCRIBE handshake the service requires,
strictly validates the first snapshot, then records events for a bounded window.

Usage:
  <python-with-aiohttp> observe-speech-events.py <output.jsonl> [seconds] [url]

Defaults: seconds=5, url=ws://127.0.0.1:18794/events

Protocol (hermes_speech_plugin/events_server.py Broker.handle):
  client -> {"type":"subscribe","protocol":"speech-events","version":1}
  server -> {"type":"snapshot","activity":"idle|listening|thinking","playback":null|{...},
             "protocol":"speech-events","version":1,"streamId":"<hex>","seq":0}
A subscriber that sends any further TEXT frame is closed with 1008.

Exit codes:
  0  handshake accepted, valid first snapshot received, window completed
  2  usage error
  3  could not connect
  4  handshake/snapshot missing, invalid, or connection closed before readiness
  5  connection closed unexpectedly after readiness
"""
import asyncio
import json
import math
import sys
import time

import aiohttp

DEFAULT_URL = "ws://127.0.0.1:18794/events"
PROTOCOL = "speech-events"
ACTIVITIES = {"idle", "listening", "thinking"}
PLAYBACK_STATUSES = {"playing", "paused", "ended", "cancelled"}


def line(fh, payload):
    fh.write(json.dumps(payload, ensure_ascii=False) + "\n")
    fh.flush()


def _now():
    return time.strftime("%Y-%m-%dT%H:%M:%S")


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def validate_playback(playback):
    """Validate the playback object as defined by events_server.Broker.validate."""
    if not isinstance(playback, dict):
        return False, f"playback is not an object ({type(playback).__name__})"
    missing = [key for key in ("id", "status", "positionMs", "rms") if key not in playback]
    if missing:
        return False, f"playback missing {missing}"
    if not isinstance(playback["id"], str) or not 0 < len(playback["id"]) <= 256:
        return False, f"playback.id={playback['id']!r}"
    if not isinstance(playback["status"], str) or playback["status"] not in PLAYBACK_STATUSES:
        return False, f"playback.status={playback['status']!r}"
    if not _is_number(playback["positionMs"]) or playback["positionMs"] < 0:
        return False, f"playback.positionMs={playback['positionMs']!r}"
    if not _is_number(playback["rms"]) or not 0 <= playback["rms"] <= 1:
        return False, f"playback.rms={playback['rms']!r}"
    if playback["status"] != "playing" and playback["rms"] != 0:
        return False, "playback.rms must be 0 when status is not playing"
    return True, "ok"


def validate_snapshot(obj):
    """Strictly validate the first frame: every documented field, type and range."""
    if not isinstance(obj, dict):
        return False, f"not an object ({type(obj).__name__})"
    required = ("type", "protocol", "version", "streamId", "seq", "activity", "playback")
    missing = [key for key in required if key not in obj]
    if missing:
        return False, f"missing {missing}"
    if obj["type"] != "snapshot":
        return False, f"type={obj['type']!r}"
    if obj["protocol"] != PROTOCOL:
        return False, f"protocol={obj['protocol']!r}"
    if not _is_int(obj["version"]) or obj["version"] != 1:
        return False, f"version={obj['version']!r}"
    if not isinstance(obj["streamId"], str) or not 0 < len(obj["streamId"]) <= 256:
        return False, f"streamId={obj['streamId']!r}"
    if not _is_int(obj["seq"]) or obj["seq"] != 0:
        return False, f"seq={obj['seq']!r} (first snapshot must be seq 0)"
    if not isinstance(obj["activity"], str) or obj["activity"] not in ACTIVITIES:
        return False, f"activity={obj['activity']!r}"
    if obj["playback"] is not None:
        ok, why = validate_playback(obj["playback"])
        if not ok:
            return False, why
    return True, "ok"


def close_details(msg):
    return {"code": getattr(msg, "data", None), "reason": getattr(msg, "extra", None)}


async def observe_session(ws, fh, duration, hello=None, first_timeout=5.0):
    """Run handshake + bounded observation on an open websocket.

    Returns (exit_code, reason, events_after_snapshot, snapshot_seen, close_info).
    Writes the protocol frames to fh; the caller writes the single summary line.
    """
    hello = hello or {"type": "subscribe", "protocol": PROTOCOL, "version": 1}
    events = 0
    snapshot_seen = False
    close_info = None

    line(fh, {"kind": "connected", "at": _now(), "monotonic_ms": round(time.monotonic() * 1000)})
    hello_at = time.monotonic()
    try:
        await ws.send_json(hello)
    except Exception as exc:
        line(fh, {"kind": "error", "error": f"hello_send_failed: {type(exc).__name__}: {exc}",
                  "at": _now()})
        return 4, f"hello_send_failed: {type(exc).__name__}", events, snapshot_seen, close_info
    line(fh, {"kind": "hello_sent", "at": _now(), "monotonic_ms": round(hello_at * 1000)})

    try:
        first = await asyncio.wait_for(ws.receive(), timeout=first_timeout)
    except asyncio.TimeoutError:
        return 4, "no_message_after_hello", events, snapshot_seen, close_info
    except Exception as exc:
        line(fh, {"kind": "error", "error": f"receive_failed_before_ready: {type(exc).__name__}: {exc}",
                  "at": _now()})
        return 4, f"receive_failed_before_ready: {type(exc).__name__}", events, snapshot_seen, close_info

    if first.type is aiohttp.WSMsgType.CLOSE:
        close_info = close_details(first)
        line(fh, {"kind": "close", "stage": "before_snapshot", **close_info, "at": _now()})
        return 4, "closed_before_ready", events, snapshot_seen, close_info
    if first.type in (aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
        line(fh, {"kind": "close", "stage": "before_snapshot", "type": str(first.type),
                  "data": str(first.data), "at": _now()})
        return 4, f"stream_{first.type}", events, snapshot_seen, close_info
    if first.type is not aiohttp.WSMsgType.TEXT:
        line(fh, {"kind": "error", "error": f"first_frame_type={first.type!r}", "at": _now()})
        return 4, f"first_frame_type={first.type}", events, snapshot_seen, close_info

    try:
        snap = json.loads(first.data)
    except (json.JSONDecodeError, TypeError) as exc:
        line(fh, {"kind": "error", "error": f"snapshot_not_json: {exc}",
                  "raw": str(first.data)[:500], "at": _now()})
        return 4, "snapshot_not_json", events, snapshot_seen, close_info

    if not isinstance(snap, dict):
        line(fh, {"kind": "error", "error": f"snapshot_not_object: {type(snap).__name__}",
                  "raw": str(first.data)[:500], "at": _now()})
        return 4, f"snapshot_not_object: {type(snap).__name__}", events, snapshot_seen, close_info

    ok, why = validate_snapshot(snap)
    latency_ms = round((time.monotonic() - hello_at) * 1000)
    line(fh, {"kind": "snapshot", "valid": ok, "validation": why, "latency_ms": latency_ms,
              "raw": snap, "received_at": _now()})
    if not ok:
        return 4, f"invalid_snapshot: {why}", events, snapshot_seen, close_info

    snapshot_seen = True
    activity = snap.get("activity") if isinstance(snap, dict) else None
    print(f"snapshot valid=True latency={latency_ms}ms activity={activity} "
          f"playback={snap.get('playback')}", flush=True)

    end = asyncio.get_event_loop().time() + duration
    while asyncio.get_event_loop().time() < end:
        remaining = max(0.1, end - asyncio.get_event_loop().time())
        try:
            msg = await asyncio.wait_for(ws.receive(), timeout=remaining)
        except asyncio.TimeoutError:
            break
        except Exception as exc:
            line(fh, {"kind": "error", "error": f"receive_failed_after_ready: {type(exc).__name__}: {exc}",
                      "at": _now()})
            return 5, f"receive_failed_after_ready: {type(exc).__name__}", events, snapshot_seen, close_info
        if msg.type is aiohttp.WSMsgType.TEXT:
            events += 1
            line(fh, {"kind": "event", "received_at": _now(),
                      "monotonic_ms": round(time.monotonic() * 1000), "raw": msg.data})
            print(msg.data, flush=True)
        elif msg.type is aiohttp.WSMsgType.CLOSE:
            close_info = close_details(msg)
            line(fh, {"kind": "close", "stage": "after_snapshot", **close_info, "at": _now()})
            return 5, "closed_after_ready", events, snapshot_seen, close_info
        elif msg.type in (aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
            line(fh, {"kind": "close", "stage": "after_snapshot", "type": str(msg.type),
                      "data": str(msg.data), "at": _now()})
            return 5, f"stream_{msg.type}", events, snapshot_seen, close_info

    return 0, "window_complete", events, snapshot_seen, close_info


def write_summary(fh, exit_code, reason, events, snapshot_seen, close_info):
    payload = {"kind": "summary", "exit_code": exit_code, "reason": reason,
               "events_after_snapshot": events, "snapshot_seen": snapshot_seen,
               "ended_at": _now()}
    if close_info is not None:
        payload["close"] = close_info
    line(fh, payload)


async def main() -> int:
    if len(sys.argv) < 2:
        print("usage: observe-speech-events.py <output.jsonl> [seconds] [url]")
        return 2
    out_path = sys.argv[1]
    duration = float(sys.argv[2]) if len(sys.argv) > 2 else 5.0
    url = sys.argv[3] if len(sys.argv) > 3 else DEFAULT_URL
    hello = {"type": "subscribe", "protocol": PROTOCOL, "version": 1}
    started_at = _now()

    with open(out_path, "a", encoding="utf-8") as fh:
        line(fh, {"kind": "run", "url": url, "started_at": started_at,
                  "requested_seconds": duration, "hello": hello})
        try:
            async with aiohttp.ClientSession() as session:
                async with session.ws_connect(url, timeout=aiohttp.ClientWSTimeout(ws_close=2)) as ws:
                    exit_code, reason, events, snapshot_seen, close_info = await observe_session(
                        ws, fh, duration, hello=hello)
        except Exception as exc:
            exit_code = 3
            reason = f"connect_failed: {type(exc).__name__}: {exc}"
            events, snapshot_seen, close_info = 0, False, None
            line(fh, {"kind": "error", "error": reason, "at": _now()})
        write_summary(fh, exit_code, reason, events, snapshot_seen, close_info)
    print(f"exit={exit_code} reason={reason} events_after_snapshot={events}", flush=True)
    if exit_code != 0:
        print(f"FAIL: {reason}", flush=True)
    return exit_code


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
