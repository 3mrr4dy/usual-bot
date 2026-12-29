"""A push about a Session opens that Session, only where the page said it can and opened it before."""

import base64
import importlib.util
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent


def _load_plugin():
    # As a package, as Hermes loads it: the plugin's modules import one another relatively.
    spec = importlib.util.spec_from_file_location(
        "usual_bot_session_push", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)]
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


plugin = _load_plugin()
store, push, relay, webpush = plugin.store, plugin.push, plugin.relay, plugin.webpush
APPLE = {"relay": "https://push.example.com", "send_key": "k", "seal_key": base64.b64encode(bytes(32)).decode()}
PAGE = {
    "platform": "web",
    "always": True,
    "subscription": {"endpoint": "https://push.example.com/send/abc", "keys": {"p256dh": "p", "auth": "a"}},
}


class SessionPushTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.got: dict[str, dict] = {}
        self.tags: dict[str, str] = {}

        def relay_send(pushes, route="send"):
            for _, entry in pushes:
                self.got[entry["device"]] = entry
            return {entry["device"]: "sent" for _, entry in pushes}

        def web_send(items, chat):
            for device_id, _, fields in items:
                self.got[device_id], self.tags[device_id] = fields, chat
            return {device_id: "sent" for device_id, _, _ in items}

        def now(action, *args):
            action(*args)

        class Thread:
            def __init__(self, target, args=(), daemon=None):
                self.start = lambda: now(target, *args)

        for patcher in (
            mock.patch.object(store, "_root", return_value=Path(folder.name)),
            mock.patch.object(relay, "seal", lambda key, payload: json.dumps(payload)),
            mock.patch.object(relay, "send", relay_send),
            mock.patch.object(webpush, "send", web_send),
            mock.patch.object(push.time, "sleep", lambda seconds: None),
            mock.patch.object(push.threading, "Thread", Thread),
            mock.patch.object(push, "_home", return_value=Path(folder.name)),
            mock.patch.object(push, "_is_hidden", return_value=False),
            mock.patch.object(push, "_profile", side_effect=lambda: self.profile),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.profile = "default"
        store.put_device("page", PAGE | {"sessions": True})

    def reply(self, session_id="s1"):
        push.on_reply(assistant_response="Done", platform="tui", conversation_history=[], session_id=session_id)

    def test_a_session_the_page_opened_opens_from_its_push(self):
        store.note_session("s1")
        self.reply()
        self.assertEqual(self.got["page"]["chat"], "session:s1")
        self.assertEqual(self.tags["page"], "session:s1")
        self.assertTrue(self.got["page"]["title"].endswith(" · Session"))

    def test_another_bots_session_is_named_as_the_page_names_it(self):
        self.profile = "forge"
        store.note_session("s1")
        self.reply()
        self.assertEqual(self.got["page"]["chat"], "session:@forge:s1")

    def test_an_older_page_and_an_iphone_still_get_the_bots_chat(self):
        store.put_device("old", PAGE)
        store.put_device("phone", APPLE)
        store.note_session("s1")
        self.reply()
        self.assertEqual(self.got["old"]["chat"], "default")
        self.assertNotIn("session:", json.dumps(self.got["phone"]))

    def test_a_bot_chat_or_an_unknown_session_stays_the_bots_chat(self):
        store.note_chat("bot-chat")
        store.note_session("bot-chat")
        for session_id in ("bot-chat", "never-opened", ""):
            self.got.clear()
            self.reply(session_id)
            self.assertEqual(self.got["page"]["chat"], "default", session_id)

    def test_reading_the_session_holds_it_and_reading_the_bots_chat_doesnt(self):
        store.note_session("s1")
        store.set_open("page", "session:s1", active=True)
        self.reply()
        self.assertEqual(self.got, {})
        store.set_open("page", "default", active=True)
        self.reply()
        self.assertIn("page", self.got)

    def test_the_bots_mute_and_hidden_previews_still_hold(self):
        store.note_session("s1")
        store.put_device("page", {"previews": False})
        self.reply()
        self.assertNotIn("Done", json.dumps(self.got["page"]))
        self.got.clear()
        store.put_alerts("default", {"level": "none", "muted": False})
        self.reply()
        self.assertEqual(self.got, {})


if __name__ == "__main__":
    unittest.main()
