"""Read-only observer for the hermes-speech events service (18794).

Establishes the application-level SUBSCRIBE handshake the service requires,
validates the first snapshot, then records events for a bounded window.

Usage:
  <python-with-aiohttp> observe-speech-events.py <output.jsonl> [seconds] [url]

Defaults: seconds=5, url=ws://127.0.0.1:18794/events

Protocol (hermes_speech_plugin/events_server.py Broker.handle):
  client -> {"type":"subscribe","protocol":"speech-events","version":1}
  server -> {"type":"snapshot","activity":"idle|listening|thinking","playback":null|{...},...}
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
import sys
import time

import aiohttp

DEFAULT_URL = "ws://127.0.0.1:18794/events"
PROTOCOL = "speech-events"


def line(fh, payload):
    fh.write(json.dumps(payload, ensure_ascii=False) + "\n")
    fh.flush()


def valid_snapshot(obj):
    if not isinstance(obj, dict):
        return False, "not an object"
    if obj.get("type") != "snapshot":
        return False, f"type={obj.get('type')!r}"
    if obj.get("protocol") != PROTOCOL or obj.get("version") != 1:
        return False, f"protocol/version={obj.get('protocol')!r}/{obj.get('version')!r}"
    if obj.get("activity") not in {"idle", "listening", "thinking"}:
        return False, f"activity={obj.get('activity')!r}"
    playback = obj.get("playback")
    if playback is not None:
        if not isinstance(playback, dict) or not isinstance(playback.get("id"), str):
            return False, "playback shape"
    return True, "ok"


async def main() -> int:
    if len(sys.argv) < 2:
        print("usage: observe-speech-events.py <output.jsonl> [seconds] [url]")
        return 2
    out_path = sys.argv[1]
    duration = float(sys.argv[2]) if len(sys.argv) > 2 else 5.0
    url = sys.argv[3] if len(sys.argv) > 3 else DEFAULT_URL
    started_at = time.strftime("%Y-%m-%dT%H:%M:%S")
    hello = {"type": "subscribe", "protocol": PROTOCOL, "version": 1}
    events = 0
    exit_code = 0
    reason = "window_complete"
    snapshot_seen = False

    with open(out_path, "a", encoding="utf-8") as fh:
        line(fh, {"kind": "run", "url": url, "started_at": started_at,
                  "requested_seconds": duration, "hello": hello})
        try:
            async with aiohttp.ClientSession() as session:
                async with session.ws_connect(url, timeout=aiohttp.ClientWSTimeout(ws_close=2)) as ws:
                    line(fh, {"kind": "connected", "at": time.strftime("%Y-%m-%dT%H:%M:%S"),
                              "monotonic_ms": round(time.monotonic() * 1000)})
                    hello_at = time.monotonic()
                    await ws.send_json(hello)
                    line(fh, {"kind": "hello_sent", "at": time.strftime("%Y-%m-%dT%H:%M:%S"),
                              "monotonic_ms": round(hello_at * 1000)})

                    try:
                        first = await asyncio.wait_for(ws.receive(), timeout=5.0)
                    except asyncio.TimeoutError:
                        exit_code, reason = 4, "no_message_after_hello_5s"
                        line(fh, {"kind": "error", "error": reason,
                                  "at": time.strftime("%Y-%m-%dT%H:%M:%S")})
                        print("FAIL:", reason, flush=True)
                        return exit_code

                    if first.type is not aiohttp.WSMsgType.TEXT:
                        reason = f"first_frame={first.type!r} data={first.data!r}"
                        exit_code = 4
                        line(fh, {"kind": "error", "error": reason,
                                  "at": time.strftime("%Y-%m-%dT%H:%M:%S")})
                        print("FAIL:", reason, flush=True)
                        return exit_code

                    try:
                        snap = json.loads(first.data)
                    except json.JSONDecodeError as exc:
                        exit_code, reason = 4, f"snapshot_not_json: {exc}"
                        line(fh, {"kind": "error", "error": reason, "raw": first.data[:500]})
                        print("FAIL:", reason, flush=True)
                        return exit_code

                    ok, why = valid_snapshot(snap)
                    latency_ms = round((time.monotonic() - hello_at) * 1000)
                    line(fh, {"kind": "snapshot", "valid": ok, "validation": why,
                              "latency_ms": latency_ms, "raw": snap,
                              "received_at": time.strftime("%Y-%m-%dT%H:%M:%S")})
                    print(f"snapshot valid={ok} ({why}) latency={latency_ms}ms "
                          f"activity={snap.get('activity')} playback={snap.get('playback')}", flush=True)
                    if not ok:
                        exit_code, reason = 4, f"invalid_snapshot: {why}"
                        line(fh, {"kind": "summary", "exit_code": exit_code, "reason": reason,
                                  "events": events, "snapshot_seen": False,
                                  "ended_at": time.strftime("%Y-%m-%dT%H:%M:%S")})
                        return exit_code

                    snapshot_seen = True
                    end = asyncio.get_event_loop().time() + duration
                    while asyncio.get_event_loop().time() < end:
                        remaining = max(0.1, end - asyncio.get_event_loop().time())
                        try:
                            msg = await asyncio.wait_for(ws.receive(), timeout=remaining)
                        except asyncio.TimeoutError:
                            break
                        if msg.type is aiohttp.WSMsgType.TEXT:
                            events += 1
                            line(fh, {"kind": "event",
                                      "received_at": time.strftime("%Y-%m-%dT%H:%M:%S"),
                                      "monotonic_ms": round(time.monotonic() * 1000),
                                      "raw": msg.data})
                            print(msg.data, flush=True)
                        elif msg.type is aiohttp.WSMsgType.CLOSE:
                            code = getattr(msg, "data", None)
                            extra = getattr(msg, "extra", None)
                            exit_code, reason = 5, f"closed_after_ready code={code} reason={extra}"
                            line(fh, {"kind": "close", "code": code, "reason": extra,
                                      "at": time.strftime("%Y-%m-%dT%H:%M:%S")})
                            print("CLOSED:", code, extra, flush=True)
                            break
                        elif msg.type in (aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
                            exit_code, reason = 5, f"stream_{msg.type!r}"
                            line(fh, {"kind": "close", "type": str(msg.type), "data": str(msg.data),
                                      "at": time.strftime("%Y-%m-%dT%H:%M:%S")})
                            print("STREAM END:", msg.type, msg.data, flush=True)
                            break
        except Exception as exc:
            exit_code, reason = 3, f"connect_failed: {type(exc).__name__}: {exc}"
            line(fh, {"kind": "error", "error": reason,
                      "at": time.strftime("%Y-%m-%dT%H:%M:%S")})
            print("FAIL:", reason, flush=True)
            return exit_code
        line(fh, {"kind": "summary", "exit_code": exit_code, "reason": reason,
                  "events_after_snapshot": events, "snapshot_seen": snapshot_seen,
                  "ended_at": time.strftime("%Y-%m-%dT%H:%M:%S")})
    print(f"exit={exit_code} reason={reason} events_after_snapshot={events}", flush=True)
    return exit_code


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
