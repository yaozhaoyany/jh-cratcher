"""Replay this task's captured read-only API request with a locally held token."""
import argparse
from datetime import datetime, timezone
import gzip
import json
from pathlib import Path
import sys
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, build_opener
from urllib.error import HTTPError
import zlib

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from jh_collect import NoRedirect, normalize_token, read_json, write_json, safe_error_text


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--request', required=True)
    auth = parser.add_mutually_exclusive_group(required=True)
    auth.add_argument('--token-log', help='Existing user-authorized local debug log; never exported')
    auth.add_argument('--anonymous', action='store_true', help='Control request without Authorization')
    parser.add_argument('--out-dir', required=True)
    parser.add_argument('--candidate-extra-params', action='store_true', help='Test reconstructed default _9s7fcd parameters; still a hypothesis')
    parser.add_argument('--clock-delay', type=int, default=1)
    args = parser.parse_args()
    config = read_json(args.request)
    if args.candidate_extra_params:
        from jh_signing import default_extra_parameters
        config['params'] = {**config['params'], **default_extra_parameters(args.clock_delay)}
        config['note'] = (config.get('note', '') + ' Candidate default helper fields added; not yet validated against runtime output.')
    split = urlsplit(config['url'])
    if split.scheme != 'https' or split.netloc != 'api.jihuanshe.com' or config['method'] != 'GET':
        parser.error('This probe only supports HTTPS GET to api.jihuanshe.com')
    output = Path(args.out_dir)
    output.mkdir(parents=True, exist_ok=False)
    token = None
    if args.token_log:
        entries = [json.loads(line) for line in Path(args.token_log).read_text(encoding='utf-8').splitlines()]
        token = normalize_token(next(e['normalized_token'] for e in reversed(entries) if e.get('format_valid')))
    headers = dict(config['headers'])
    if token:
        headers['Authorization'] = 'Bearer ' + token
    req = Request(config['url'] + '?' + urlencode(config['params']), headers=headers, method='GET')
    report = {'checked_at': datetime.now(timezone.utc).isoformat(), 'url': config['url'],
              'params': config['params'], 'authorization_sent': bool(token),
              'request_note': config.get('note')}
    try:
        try:
            response = build_opener(NoRedirect()).open(req, timeout=20)
        except HTTPError as error:
            response = error
        with response:
            report['http_status'] = response.code
            report['content_type'] = response.headers.get('Content-Type', '')
            encoding = response.headers.get('Content-Encoding', '').lower()
            report['content_encoding'] = encoding
            raw = response.read(8 * 1024 * 1024 + 1)
            if len(raw) > 8 * 1024 * 1024:
                raise ValueError('Response exceeds limit')
        if encoding == 'gzip':
            raw = gzip.decompress(raw)
        elif encoding == 'deflate':
            try:
                raw = zlib.decompress(raw)
            except zlib.error:
                raw = zlib.decompress(raw, -zlib.MAX_WBITS)
        elif encoding not in ('', 'identity'):
            raise ValueError('Unsupported response encoding: ' + encoding)
        if len(raw) > 8 * 1024 * 1024:
            raise ValueError('Decoded response exceeds limit')
        report['decoded_bytes'] = len(raw)
        try:
            body = json.loads(raw)
        except (ValueError, UnicodeError):
            report['error_text'] = safe_error_text(raw.decode('utf-8', errors='replace'), token)
            body = None
        if body is not None:
            # Store only API response, never request headers or the token log.
            # If a server unexpectedly echoes this token, redact before writing.
            serialized = json.dumps(body, ensure_ascii=False)
            if token:
                serialized = serialized.replace(token, '[REDACTED]')
            write_json(output / 'response.json', json.loads(serialized))
            report['json_type'] = type(body).__name__
            if isinstance(body, dict):
                report['json_keys'] = list(body)[:30]
                for key in ('error', 'msg', 'code'):
                    if isinstance(body.get(key), (str, int)):
                        report[key] = safe_error_text(body[key], token)
                report['data_type'] = type(body.get('data')).__name__
                if isinstance(body.get('data'), (dict, list)):
                    report['data_length'] = len(body['data'])
            elif isinstance(body, list):
                report['array_length'] = len(body)
        write_json(output / 'report.json', report)
        print(json.dumps(report, ensure_ascii=True, indent=2))
        return 0 if 200 <= report['http_status'] < 300 and body is not None and not report.get('error') else 2
    except Exception as error:
        report['failure'] = type(error).__name__
        report['explanation'] = safe_error_text(str(error), token)
        write_json(output / 'report.json', report)
        print(json.dumps(report, ensure_ascii=True, indent=2))
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
