import copy
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from jh_collect import CollectionError, HTTPTransport, ReplayTransport, collect, read_json, unpack, safe_error_text, normalize_token, prompt_token, main

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "data/poc/BT26/BT26-card-versions.json"


class FakeResponse(io.BytesIO):
    def __init__(self, status, payload):
        super().__init__(json.dumps(payload).encode())
        self.code = status
        self.headers = {"Content-Type": "application/json"}


class CollectorTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.out = Path(self.temp.name) / "result.json"

    def run_replay(self, change=None):
        transport = ReplayTransport(ARCHIVE)
        if change:
            change(transport.responses)
        return collect(transport, 100027, self.out, "replay", interval=0)

    def assert_failed_partial(self, code, change, pages):
        with self.assertRaises(CollectionError) as ctx:
            self.run_replay(change)
        self.assertEqual(ctx.exception.code, code)
        result = read_json(self.out)
        self.assertFalse(result["complete"])
        self.assertEqual(len(result["pages"]), pages)
        self.assertEqual(result["error"]["code"], code)
        self.assertFalse(self.out.with_name("result.json.lock").exists())

    def test_replay_all_ten_pages_matches_archive(self):
        result = self.run_replay()
        original = read_json(ARCHIVE)
        self.assertTrue(result["complete"])
        self.assertEqual(result["mode"], "replay")
        # The original BT26 fixture predates the nullable image_url field.
        self.assertEqual(result["cards"], [{"image_url": None, **row} for row in original["cards"]])
        self.assertEqual(result["card_ids"], original["card_ids"])
        self.assertEqual(len(result["cards"]), 136)
        self.assertEqual(len(result["card_ids"]), 104)

    def test_real_first_page_envelope(self):
        page, pack = unpack(read_json(ROOT / "data/poc/BT26/evidence-first-page.json"))
        self.assertEqual(pack["id"], 100027)
        self.assertEqual(len(page["data"]), 15)

    def test_repeated_page_stops_before_committing_it(self):
        self.assert_failed_partial("PAGE", lambda r: r[2][0].update(current_page=1), 1)

    def test_wrong_pack_stops(self):
        self.assert_failed_partial("PACK", lambda r: r[2][1].update(pack='{"id":100026}'), 1)

    def test_duplicate_version_stops_but_same_card_id_is_allowed(self):
        def change(r):
            r[2][0]["data"][0] = copy.deepcopy(r[1][0]["data"][0])
        self.assert_failed_partial("DUPLICATE", change, 1)

    def test_total_changed(self):
        self.assert_failed_partial("CHANGED", lambda r: r[2][0].update(total=137), 1)

    def test_missing_id(self):
        self.assert_failed_partial("SCHEMA", lambda r: r[2][0]["data"][0].pop("card_id"), 1)

    def test_empty_middle_page(self):
        self.assert_failed_partial("EMPTY", lambda r: r[2][0].update(data=[]), 1)

    def test_incomplete_count(self):
        self.assert_failed_partial("COUNT", lambda r: r[9][0]["data"].pop(), 10)

    def test_existing_output_is_preserved(self):
        self.out.write_text("previous data")
        with self.assertRaises(CollectionError) as ctx:
            self.run_replay()
        self.assertEqual(ctx.exception.code, "OUTPUT_EXISTS")
        self.assertEqual(self.out.read_text(), "previous data")

    def test_existing_lock_is_preserved(self):
        lock = self.out.with_name("result.json.lock")
        lock.write_text("other run")
        with self.assertRaises(CollectionError) as ctx:
            self.run_replay()
        self.assertEqual(ctx.exception.code, "LOCK")
        self.assertEqual(lock.read_text(), "other run")

    def test_bearer_over_http_is_rejected(self):
        with self.assertRaises(CollectionError):
            HTTPTransport("http://example.com/api", {}, token="secret")

    def test_401_does_not_retry_or_export_token(self):
        t = HTTPTransport("https://example.com/api", {"packId":100027}, token="secret")
        with patch.object(t.opener, "open", return_value=FakeResponse(401, {"msg":"no access"})) as op:
            with self.assertRaises(CollectionError) as ctx:
                t.fetch(1)
        self.assertEqual(ctx.exception.code, "ACCESS")
        self.assertEqual(op.call_count, 1)
        self.assertNotIn("secret", json.dumps(t.diagnostics))

    def test_http_200_permission_error_is_failure(self):
        t = HTTPTransport("https://example.com/api", {})
        with patch.object(t.opener, "open", return_value=FakeResponse(200, {"code":200,"error":"MARKET_PERMISSION_DENY"})):
            with self.assertRaises(CollectionError) as ctx:
                t.fetch(1)
        self.assertEqual(ctx.exception.code, "BUSINESS")
        self.assertEqual(t.diagnostics["business_error"], "MARKET_PERMISSION_DENY")

    def test_native_http_body_can_be_normalized(self):
        t = HTTPTransport("https://example.com/api", {})
        cloud = read_json(ROOT / "data/poc/BT26/evidence-first-page.json")
        response = FakeResponse(200, cloud["result"]["data"])
        response.headers["pack"] = cloud["result"]["headers"]["pack"]
        with patch.object(t.opener, "open", return_value=response):
            payload, headers = t.fetch(1)
        page, pack = unpack(payload, headers)
        self.assertEqual(page["current_page"], 1)
        self.assertEqual(pack["id"],100027)

    def test_plaintext_400_is_captured_and_token_redacted(self):
        token = "abc.def.ghi"
        response = FakeResponse(400, {})
        response.seek(0)
        response.truncate()
        response.write(("Invalid request: " + token).encode())
        response.seek(0)
        response.headers["Content-Type"] = "text/plain; charset=utf-8"
        t = HTTPTransport("https://example.com/api", {}, token=token)
        with patch.object(t.opener, "open", return_value=response):
            with self.assertRaises(CollectionError) as ctx:
                t.fetch(1)
        self.assertEqual(ctx.exception.code, "HTTP")
        self.assertEqual(t.diagnostics["error_text"], "Invalid request: [REDACTED]")
        self.assertTrue(t.diagnostics["authorization_sent"])
        self.assertNotIn(token, json.dumps(t.diagnostics))

    def test_bad_token_is_rejected_before_network(self):
        for token in ('abc def', 'abc\ndef', 'abc\u200bdef', '{"token":"abc"}'):
            with self.subTest(token=repr(token)):
                with self.assertRaises(CollectionError) as ctx:
                    HTTPTransport("https://example.com/api", {}, token=token)
                self.assertEqual(ctx.exception.code, "TOKEN_FORMAT")

    def test_copied_wrappers_are_normalized(self):
        for token in ('Bearer abc.def', '"abc.def"', 'Authorization: Bearer abc.def', " 'Bearer abc.def' "):
            self.assertEqual(normalize_token(token), 'abc.def')

    def test_control_character_error_does_not_echo_secret(self):
        with self.assertRaises(CollectionError) as ctx:
            normalize_token('private\x16value')
        self.assertIn('control characters', str(ctx.exception))
        self.assertNotIn('private', str(ctx.exception))

    def test_prompt_retries_without_network(self):
        with patch('jh_collect.getpass.getpass', side_effect=['bad token', 'Bearer abc']), patch('sys.stderr', new=io.StringIO()):
            self.assertEqual(prompt_token(), 'abc')

    def test_invalid_prompt_writes_safe_local_diagnostic(self):
        with patch('jh_collect.getpass.getpass', return_value='private\x16value'), patch('sys.stderr', new=io.StringIO()), patch('jh_collect.build_opener') as opener:
            status = main(['probe', '--url', 'https://example.com/api', '--prompt-token', '--out', str(self.out)])
        self.assertEqual(status, 2)
        opener.assert_not_called()
        result = read_json(self.out)
        self.assertFalse(result['request_sent'])
        self.assertNotIn('private', json.dumps(result))

    def test_debug_token_records_visible_raw_and_normalized_input(self):
        debug_log = Path(self.temp.name) / 'token-debug.log'
        with patch('builtins.input', return_value='Bearer sample-token'), patch('jh_collect.getpass.getpass') as hidden:
            result = prompt_token(debug_log)
        self.assertEqual(result, 'sample-token')
        hidden.assert_not_called()
        entry = json.loads(debug_log.read_text())
        self.assertEqual(entry['raw_input'], 'Bearer sample-token')
        self.assertEqual(entry['normalized_token'], 'sample-token')
        self.assertTrue(entry['format_valid'])

    def test_debug_token_records_control_character_for_diagnosis(self):
        debug_log = Path(self.temp.name) / 'token-debug.log'
        with patch('builtins.input', side_effect=['sample\x16token', 'sample-token']), patch('sys.stderr', new=io.StringIO()):
            prompt_token(debug_log)
        entries = [json.loads(line) for line in debug_log.read_text().splitlines()]
        self.assertEqual(entries[0]['raw_input'], 'sample\x16token')
        self.assertFalse(entries[0]['format_valid'])
        self.assertTrue(entries[1]['format_valid'])

    def test_redact_before_truncation(self):
        token = "abc" * 300
        text = safe_error_text("failure " + token, token)
        self.assertEqual(text, "failure [REDACTED]")

    def test_error_text_masks_credential_fields(self):
        for text in ("Authorization: Bearer xyz", "token=abc", "cookie: SESSION=abc"):
            self.assertNotIn("xyz", safe_error_text(text))
            self.assertNotIn("abc", safe_error_text(text))

    def test_success_does_not_capture_body_as_error(self):
        t = HTTPTransport("https://example.com/api", {})
        with patch.object(t.opener, "open", return_value=FakeResponse(200, {"data":[],"msg":"private data"})):
            t.fetch(1)
        self.assertNotIn("error_text", t.diagnostics)


if __name__ == "__main__":
    unittest.main()
