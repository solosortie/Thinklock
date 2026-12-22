import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import thinklock


class TestThinkLockServer(unittest.TestCase):
    def test_detect_host_capabilities_shape(self):
        caps = thinklock.detect_host_capabilities()
        self.assertTrue(caps["serverManaged"])
        self.assertIn(caps["platform"], ("linux", "windows", "darwin"))
        for key in (
            "osLabel",
            "installCmd",
            "statusCmd",
            "dataDir",
            "scheduleFile",
            "installScript",
            "scriptExists",
            "audioTool",
            "rtcPath",
            "canOneClick",
            "shellAvailable",
            "shellInstallCmd",
            "isKde",
            "launcherCmd",
        ):
            self.assertIn(key, caps)
        self.assertTrue(caps["scheduleFile"].endswith("schedule.json"))

    def test_session_token_generated(self):
        self.assertIsInstance(thinklock.SESSION_TOKEN, str)
        self.assertGreaterEqual(len(thinklock.SESSION_TOKEN), 24)

    def test_write_system_clipboard_callable(self):
        ok, msg = thinklock.write_system_clipboard("thinklock-test")
        self.assertIsInstance(ok, bool)
        self.assertIsInstance(msg, str)

    def test_detect_os_label_nonempty(self):
        label = thinklock.detect_os_label(has_systemd=True)
        self.assertIsInstance(label, str)
        self.assertGreater(len(label), 2)

    def test_read_wake_status_defaults_inactive(self):
        status = thinklock.read_wake_status()
        self.assertIn("active", status)
        self.assertIn("sleepCapable", status)
        self.assertEqual(status["platform"], thinklock.detect_host_capabilities()["platform"])

    def test_atomic_write_json_roundtrip(self):
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp) / "nested" / "schedule.json"
            payload = {"alarms": [{"id": 1, "time": "07:00", "snooze": 10}], "syncedAt": 123}
            thinklock.atomic_write_json(target, payload)
            self.assertEqual(json.loads(target.read_text(encoding="utf-8")), payload)


if __name__ == "__main__":
    unittest.main()
