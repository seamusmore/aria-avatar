"""Offline regression tests for observe-speech-events.py.

Run: F:\\hermes\\hermes-agent\\venv\\Scripts\\python.exe -m unittest discover -s scripts -p "test_observe_speech_events.py"
No network, no service access: validation is tested directly and the session
state machine runs against a fake websocket.
"""
import asyncio
import importlib.util
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import aiohttp

OBSERVER = Path(__file__).with_name("observe-speech-events.py")
_spec = importlib.util.spec_from_file_location("observe_speech_events", OBSERVER)
obs = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(obs)


def snapshot(**overrides):
    base = {
        "type": "snapshot",
        "protocol": "speech-events",
        "version": 1,
        "streamId": "d3cdfaa26aee4cd5bba4958a385f661d",
        "seq": 0,
        "activity": "idle",
        "playback": None,
    }
    base.update(overrides)
    return base


class FakeMessage:
    def __init__(self, type_, data=None, extra=None):
        self.type = type_
        self.data = data
        self.extra = extra


class FakeWS:
    def __init__(self, frames):
        self.sent = []
        self._queue = asyncio.Queue()
        for frame in frames:
            self._queue.put_nowait(frame)

    async def send_json(self, payload):
        self.sent.append(payload)

    async def receive(self):
        return await self._queue.get()


def text(obj):
    return FakeMessage(aiohttp.WSMsgType.TEXT, json.dumps(obj))


class ValidateSnapshotTests(unittest.TestCase):
    def test_valid_idle_snapshot(self):
        self.assertEqual(obs.validate_snapshot(snapshot()), (True, "ok"))

    def test_valid_playing_playback(self):
        ok, why = obs.validate_snapshot(snapshot(activity="listening", playback={
            "id": "p1", "status": "playing", "positionMs": 120, "rms": 0.3}))
        self.assertEqual((ok, why), (True, "ok"))

    def test_valid_ended_playback_with_zero_rms(self):
        ok, why = obs.validate_snapshot(snapshot(playback={
            "id": "p1", "status": "ended", "positionMs": 900, "rms": 0}))
        self.assertEqual((ok, why), (True, "ok"))

    def test_missing_stream_id(self):
        obj = snapshot()
        del obj["streamId"]
        self.assertFalse(obs.validate_snapshot(obj)[0])

    def test_missing_seq(self):
        obj = snapshot()
        del obj["seq"]
        self.assertFalse(obs.validate_snapshot(obj)[0])

    def test_missing_playback(self):
        obj = snapshot()
        del obj["playback"]
        self.assertFalse(obs.validate_snapshot(obj)[0])

    def test_playback_only_id(self):
        self.assertFalse(obs.validate_snapshot(snapshot(playback={"id": "p"}))[0])

    def test_bool_version(self):
        self.assertFalse(obs.validate_snapshot(snapshot(version=True))[0])

    def test_wrong_version(self):
        self.assertFalse(obs.validate_snapshot(snapshot(version=2))[0])

    def test_bool_seq(self):
        self.assertFalse(obs.validate_snapshot(snapshot(seq=True))[0])

    def test_nonzero_first_seq(self):
        self.assertFalse(obs.validate_snapshot(snapshot(seq=1))[0])

    def test_empty_stream_id(self):
        self.assertFalse(obs.validate_snapshot(snapshot(streamId=""))[0])

    def test_bad_protocol(self):
        self.assertFalse(obs.validate_snapshot(snapshot(protocol="other"))[0])

    def test_bad_activity(self):
        self.assertFalse(obs.validate_snapshot(snapshot(activity="speaking"))[0])

    def test_bad_type(self):
        self.assertFalse(obs.validate_snapshot(snapshot(type="activity"))[0])

    def test_bool_activity(self):
        self.assertFalse(obs.validate_snapshot(snapshot(activity=[]))[0])
        self.assertFalse(obs.validate_snapshot(snapshot(activity={}))[0])

    def test_playback_status_non_string(self):
        self.assertFalse(obs.validate_snapshot(snapshot(playback={
            "id": "p1", "status": [], "positionMs": 1, "rms": 0.1}))[0])
        self.assertFalse(obs.validate_snapshot(snapshot(playback={
            "id": "p1", "status": {}, "positionMs": 1, "rms": 0.1}))[0])

    def test_playback_bad_status(self):
        self.assertFalse(obs.validate_snapshot(snapshot(playback={
            "id": "p1", "status": "stopped", "positionMs": 1, "rms": 0.1}))[0])

    def test_playback_negative_position(self):
        self.assertFalse(obs.validate_snapshot(snapshot(playback={
            "id": "p1", "status": "playing", "positionMs": -1, "rms": 0.1}))[0])

    def test_playback_rms_out_of_range(self):
        self.assertFalse(obs.validate_snapshot(snapshot(playback={
            "id": "p1", "status": "playing", "positionMs": 1, "rms": 1.5}))[0])

    def test_playback_rms_nonzero_when_ended(self):
        self.assertFalse(obs.validate_snapshot(snapshot(playback={
            "id": "p1", "status": "ended", "positionMs": 1, "rms": 0.2}))[0])

    def test_playback_empty_id(self):
        self.assertFalse(obs.validate_snapshot(snapshot(playback={
            "id": "", "status": "playing", "positionMs": 1, "rms": 0.1}))[0])

    def test_non_object_json(self):
        for value in ([], "snapshot", 42, None, True):
            self.assertFalse(obs.validate_snapshot(value)[0])


class SessionTests(unittest.IsolatedAsyncioTestCase):
    async def run_session(self, frames, duration=0.02, first_timeout=0.05):
        fh = io.StringIO()
        ws = FakeWS(frames)
        code, reason, events, seen, close = await obs.observe_session(
            ws, fh, duration, first_timeout=first_timeout)
        obs.write_summary(fh, code, reason, events, seen, close)
        records = [json.loads(x) for x in fh.getvalue().splitlines() if x.strip()]
        return code, reason, records, ws

    async def test_hello_is_sent_once(self):
        code, _, records, ws = await self.run_session([text(snapshot())])
        self.assertEqual(code, 0)
        self.assertEqual(ws.sent, [{"type": "subscribe", "protocol": "speech-events", "version": 1}])
        self.assertEqual([r["kind"] for r in records],
                         ["connected", "hello_sent", "snapshot", "summary"])

    async def test_valid_snapshot_then_window_completes(self):
        code, reason, records, _ = await self.run_session([text(snapshot())], duration=0.05)
        self.assertEqual((code, reason), (0, "window_complete"))
        summary = records[-1]
        self.assertEqual(summary["kind"], "summary")
        self.assertEqual(summary["exit_code"], 0)
        self.assertTrue(summary["snapshot_seen"])

    async def test_invalid_snapshot_exits_4_with_summary(self):
        bad = snapshot()
        del bad["playback"]
        code, reason, records, _ = await self.run_session([text(bad)])
        self.assertEqual(code, 4)
        self.assertIn("invalid_snapshot", reason)
        self.assertEqual(records[-1]["kind"], "summary")
        self.assertEqual(records[-1]["exit_code"], 4)
        self.assertFalse(records[-1]["snapshot_seen"])

    async def test_non_object_json_exits_4_not_3(self):
        code, reason, records, _ = await self.run_session([text([1, 2, 3])])
        self.assertEqual(code, 4)
        self.assertIn("snapshot_not_object", reason)
        self.assertEqual(records[-1]["exit_code"], 4)
        self.assertNotEqual(code, 3)

    async def test_close_before_snapshot_records_reason_and_exits_4(self):
        close = FakeMessage(aiohttp.WSMsgType.CLOSE, data=1008, extra="Handshake required")
        code, reason, records, _ = await self.run_session([close])
        self.assertEqual((code, reason), (4, "closed_before_ready"))
        close_record = [r for r in records if r["kind"] == "close"][0]
        self.assertEqual(close_record["stage"], "before_snapshot")
        self.assertEqual(close_record["code"], 1008)
        self.assertEqual(close_record["reason"], "Handshake required")
        self.assertEqual(records[-1]["exit_code"], 4)
        self.assertEqual(records[-1]["close"]["reason"], "Handshake required")

    async def test_close_after_snapshot_exits_5(self):
        close = FakeMessage(aiohttp.WSMsgType.CLOSE, data=1013, extra="Subscriber unavailable")
        code, reason, records, _ = await self.run_session([text(snapshot()), close], duration=0.2)
        self.assertEqual((code, reason), (5, "closed_after_ready"))
        self.assertEqual(records[-1]["exit_code"], 5)
        self.assertEqual(records[-1]["close"]["code"], 1013)

    async def test_no_message_after_hello_exits_4(self):
        code, reason, records, _ = await self.run_session([], first_timeout=0.05)
        self.assertEqual((code, reason), (4, "no_message_after_hello"))
        self.assertEqual(records[-1]["kind"], "summary")
        self.assertEqual(records[-1]["exit_code"], 4)

    async def test_every_path_has_exactly_one_summary(self):
        cases = [
            [text(snapshot())],
            [text({"type": "snapshot"})],
            [text("not-an-object")],
            [FakeMessage(aiohttp.WSMsgType.CLOSE, data=1008, extra="Handshake required")],
        ]
        for frames in cases:
            _, _, records, _ = await self.run_session(frames)
            self.assertEqual(sum(1 for r in records if r["kind"] == "summary"), 1)


class ConnectFailureTests(unittest.TestCase):
    def test_closed_port_writes_summary_and_exits_3(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "connect-fail.jsonl"
            proc = subprocess.run(
                [sys.executable, str(OBSERVER), str(out), "1", "ws://127.0.0.1:18999/events"],
                capture_output=True, text=True, timeout=20)
            self.assertEqual(proc.returncode, 3, proc.stdout + proc.stderr)
            records = [json.loads(x) for x in out.read_text(encoding="utf-8").splitlines() if x.strip()]
            kinds = [r["kind"] for r in records]
            self.assertEqual(kinds[0], "run")
            self.assertIn("error", kinds)
            self.assertEqual(kinds[-1], "summary")
            self.assertEqual(records[-1]["exit_code"], 3)
            self.assertFalse(records[-1]["snapshot_seen"])


class PhaseWS:
    def __init__(self, frames, send_exc=None, receive_exc=None):
        self.frames = list(frames)
        self.sent = []
        self.send_exc = send_exc
        self.receive_exc = receive_exc

    async def send_json(self, payload):
        if self.send_exc is not None:
            raise self.send_exc
        self.sent.append(payload)

    async def receive(self):
        if self.frames:
            return self.frames.pop(0)
        if self.receive_exc is not None:
            raise self.receive_exc
        await asyncio.Event().wait()


class FakeConnectCM:
    def __init__(self, ws):
        self.ws = ws

    async def __aenter__(self):
        return self.ws

    async def __aexit__(self, *exc):
        return False


class FakeSession:
    def __init__(self, ws=None, connect_exc=None):
        self.ws = ws
        self.connect_exc = connect_exc

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    def ws_connect(self, url, timeout=None):
        if self.connect_exc is not None:
            raise self.connect_exc
        return FakeConnectCM(self.ws)


class MainLevelTests(unittest.TestCase):
    """Exercise main() end-to-end with an in-memory session (no network, no service)."""

    def run_main(self, ws=None, connect_exc=None):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "main.jsonl"
            session = FakeSession(ws, connect_exc)
            with mock.patch.object(obs.aiohttp, "ClientSession", lambda *a, **k: session):
                with mock.patch.object(sys, "argv",
                                       ["observe-speech-events.py", str(out), "0.02"]):
                    code = asyncio.run(obs.main())
            records = [json.loads(x) for x in out.read_text(encoding="utf-8").splitlines()
                       if x.strip()]
        return code, records

    def assert_single_summary(self, records, exit_code, snapshot_seen=None,
                              events_after_snapshot=None):
        summaries = [r for r in records if r["kind"] == "summary"]
        self.assertEqual(len(summaries), 1, f"summaries={summaries}")
        summary = summaries[0]
        self.assertEqual(summary["exit_code"], exit_code)
        if snapshot_seen is not None:
            self.assertEqual(summary["snapshot_seen"], snapshot_seen)
        if events_after_snapshot is not None:
            self.assertEqual(summary["events_after_snapshot"], events_after_snapshot)
        return summary

    def test_activity_list_is_invalid_snapshot_exit4(self):
        code, records = self.run_main(PhaseWS([text(snapshot(activity=[]))]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_version_bool_is_invalid_snapshot_exit4(self):
        code, records = self.run_main(PhaseWS([text(snapshot(version=True))]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_version_float_is_invalid_snapshot_exit4(self):
        code, records = self.run_main(PhaseWS([text(snapshot(version=1.0))]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_version_string_is_invalid_snapshot_exit4(self):
        code, records = self.run_main(PhaseWS([text(snapshot(version="1"))]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_seq_bool_is_invalid_snapshot_exit4(self):
        code, records = self.run_main(PhaseWS([text(snapshot(seq=True))]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_seq_nonzero_is_invalid_snapshot_exit4(self):
        code, records = self.run_main(PhaseWS([text(snapshot(seq=1))]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_missing_fields_are_invalid_snapshot_exit4(self):
        for field in ("streamId", "seq", "playback"):
            obj = snapshot()
            del obj[field]
            code, records = self.run_main(PhaseWS([text(obj)]))
            self.assertEqual(code, 4, field)
            self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_wrong_type_is_invalid_snapshot_exit4(self):
        code, records = self.run_main(PhaseWS([text(snapshot(type="activity"))]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_playback_out_of_range_is_invalid_snapshot_exit4(self):
        cases = [
            {"id": "p1", "status": "playing", "positionMs": -1, "rms": 0.1},
            {"id": "p1", "status": "playing", "positionMs": 1, "rms": 1.5},
            {"id": "p1", "status": "playing", "positionMs": 1, "rms": True},
            {"id": "p1", "status": "ended", "positionMs": 1, "rms": 0.2},
        ]
        for playback in cases:
            code, records = self.run_main(PhaseWS([text(snapshot(playback=playback))]))
            self.assertEqual(code, 4, playback)
            self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_playback_id_only_is_invalid_snapshot_exit4(self):
        code, records = self.run_main(PhaseWS([text(snapshot(playback={"id": "p"}))]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_non_object_json_exit4(self):
        code, records = self.run_main(PhaseWS([text([1, 2, 3])]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_non_json_text_exit4(self):
        frame = FakeMessage(aiohttp.WSMsgType.TEXT, "not-json")
        code, records = self.run_main(PhaseWS([frame]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_activity_object_is_invalid_snapshot_exit4(self):
        code, records = self.run_main(PhaseWS([text(snapshot(activity={}))]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_playback_status_list_is_invalid_snapshot_exit4(self):
        bad = snapshot(playback={"id": "p1", "status": [], "positionMs": 1, "rms": 0.1})
        code, records = self.run_main(PhaseWS([text(bad)]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_playback_status_object_is_invalid_snapshot_exit4(self):
        bad = snapshot(playback={"id": "p1", "status": {}, "positionMs": 1, "rms": 0.1})
        code, records = self.run_main(PhaseWS([text(bad)]))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_hello_send_failure_exit4(self):
        code, records = self.run_main(PhaseWS([], send_exc=ConnectionResetError("send")))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_first_receive_failure_exit4(self):
        code, records = self.run_main(PhaseWS([], receive_exc=ConnectionResetError("reset")))
        self.assertEqual(code, 4)
        self.assert_single_summary(records, 4, snapshot_seen=False)

    def test_after_ready_receive_failure_exit5(self):
        code, records = self.run_main(
            PhaseWS([text(snapshot())], receive_exc=ConnectionResetError("reset")))
        self.assertEqual(code, 5)
        self.assert_single_summary(records, 5, snapshot_seen=True, events_after_snapshot=0)

    def test_after_ready_with_event_keeps_count(self):
        frames = [text(snapshot()), text({"type": "activity", "activity": "idle"})]
        code, records = self.run_main(PhaseWS(frames, receive_exc=ConnectionResetError("reset")))
        self.assertEqual(code, 5)
        self.assert_single_summary(records, 5, snapshot_seen=True, events_after_snapshot=1)

    def test_connect_failure_exit3(self):
        code, records = self.run_main(connect_exc=ConnectionResetError("refused"))
        self.assertEqual(code, 3)
        self.assert_single_summary(records, 3, snapshot_seen=False)
        self.assertEqual([r["kind"] for r in records], ["run", "error", "summary"])


if __name__ == "__main__":
    unittest.main()
