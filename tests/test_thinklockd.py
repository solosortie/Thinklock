import json
import os
import sys
import tempfile
import unittest
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "system"))
import thinklockd


class TestThinkLockDaemon(unittest.TestCase):
    def test_extract_events_sorts_and_filters(self):
        now = 1_700_000_000_000
        schedule = {
            "settings": {"tone": "chime"},
            "alarms": [
                {"id": 1, "enabled": True, "nextAt": now + 60_000, "label": "Wake", "tone": ""},
                {"id": 2, "enabled": False, "nextAt": now + 10_000, "label": "Off", "tone": "pulse"},
                {"id": 3, "enabled": True, "nextAt": now - 20 * 60_000, "label": "Stale", "tone": "sunrise"},
            ],
            "snoozes": [
                {"id": 9, "at": now + 30_000, "label": "Snooze", "tone": "twinbell"},
            ],
            "timer": {"status": "running", "endAt": now + 90_000},
        }
        events = thinklockd.extract_events(schedule, now_ms=now)
        self.assertEqual([e["label"] for e in events], ["Snooze", "Wake", "Timer finished"])
        self.assertEqual(events[0]["tone"], "twinbell")
        self.assertEqual(events[1]["tone"], "chime")

    def test_write_wav_creates_valid_pcm(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "test.wav"
            thinklockd.write_wav(out, "sunrise", 75)
            self.assertTrue(out.is_file())
            with wave.open(str(out), "rb") as wf:
                self.assertEqual(wf.getnchannels(), 1)
                self.assertEqual(wf.getframerate(), 44100)
                self.assertGreater(wf.getnframes(), 44100)

    def test_read_untrusted_json_rejects_symlinks(self):
        with tempfile.TemporaryDirectory() as tmp:
            real = Path(tmp) / "real.json"
            real.write_text(json.dumps({"ok": True}), encoding="utf-8")
            link = Path(tmp) / "link.json"
            link.symlink_to(real)
            uid = os.getuid()
            self.assertEqual(thinklockd.read_untrusted_json(real, uid), {"ok": True})
            self.assertIsNone(thinklockd.read_untrusted_json(link, uid))


if __name__ == "__main__":
    unittest.main()
