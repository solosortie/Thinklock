import sys
import tempfile
import unittest
import wave
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "system"))
import macos_wake
import windows_wake


class TestCrossPlatformWake(unittest.TestCase):
    def _sample_schedule(self, now):
        return {
            "settings": {"tone": "chime"},
            "alarms": [
                {"id": 1, "enabled": True, "nextAt": now + 60_000, "label": "Wake", "tone": ""},
                {"id": 2, "enabled": False, "nextAt": now + 5_000, "label": "Off", "tone": "pulse"},
            ],
            "snoozes": [{"id": 9, "at": now + 20_000, "label": "Snooze", "tone": "twinbell"}],
            "timer": {"status": "running", "endAt": now + 120_000},
        }

    def test_windows_extract_and_wav(self):
        now = 1_700_000_000_000
        evs = windows_wake.extract_events(self._sample_schedule(now), now_ms=now)
        self.assertEqual([e[2] for e in evs], ["Snooze", "Wake", "Timer finished"])
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "win.wav"
            windows_wake.write_wav(out, "pulse", 80)
            with wave.open(str(out), "rb") as wf:
                self.assertEqual(wf.getnchannels(), 1)
                self.assertEqual(wf.getframerate(), 44100)

    def test_macos_extract_and_wav(self):
        now = 1_700_000_000_000
        evs = macos_wake.extract_events(self._sample_schedule(now), now_ms=now)
        self.assertEqual([e[2] for e in evs], ["Snooze", "Wake", "Timer finished"])
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "mac.wav"
            macos_wake.write_wav(out, "twinbell", 70)
            with wave.open(str(out), "rb") as wf:
                self.assertEqual(wf.getnchannels(), 1)
                self.assertEqual(wf.getframerate(), 44100)


if __name__ == "__main__":
    unittest.main()
