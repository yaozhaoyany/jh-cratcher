"""Catalog and card-list collector. Replay is offline; list HTTP requires a verified endpoint.

Python 3.10+, standard library only. Does not launch, connect to, or depend on WeChat.
No implementation of the proprietary ft encryption or WeChat identity protocol.
"""
from __future__ import annotations

import argparse
import hashlib
import getpass
import json
import math
import os
from pathlib import Path
import re
import socket
import ssl
import sys
import time
from datetime import datetime, timezone
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class CollectionError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def write_json(path, value):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def integer(value, field, minimum=0):
    if isinstance(value, bool) or not isinstance(value, (int, str)) or not str(value).isdigit():
        raise CollectionError("SCHEMA", f"{field} must be an integer")
    result = int(value)
    if result < minimum:
        raise CollectionError("SCHEMA", f"{field} is out of range")
    return result


def safe_error_text(value, token=None):
    """Bounded error diagnostic, not a raw request/response dump."""
    text = str(value)
    if token:
        text = text.replace(token, "[REDACTED]")
    text = re.sub(r"(?i)\bBearer\s+[^\s\"'<>]+", "Bearer [REDACTED]", text)
    text = re.sub(r"(?i)((?:token|authorization|cookie|secret|password)\s*[\"']?\s*[:=]\s*)[^\r\n,;<>]+", r"\1[REDACTED]", text)
    text = re.sub(r"[A-Za-z0-9_./+%=-]{32,}", "[REDACTED_LONG_VALUE]", text)
    text = "".join(c if c in "\n\t" or ord(c) >= 32 else " " for c in text)
    return text[:512]


def normalize_token(value):
    """Remove unambiguous copied header wrappers; never guess missing characters."""
    token = value.strip()
    for _ in range(3):
        before = token
        if len(token) >= 2 and token[0] == token[-1] and token[0] in "\"'":
            token = token[1:-1].strip()
        token = re.sub(r"(?i)^Authorization\s*:\s*", "", token)
        token = re.sub(r"(?i)^Bearer[ \t]+", "", token).strip()
        if token == before:
            break
    if not token:
        reason = "Input is empty"
    elif any(ord(c) < 32 or ord(c) == 127 for c in token):
        reason = "Input contains control characters; try terminal right-click Paste or Shift+Insert"
    elif any(ord(c) > 127 for c in token):
        reason = "Input contains non-ASCII or invisible Unicode characters; recopy the original raw value"
    elif token.startswith(("{", "[")):
        reason = "Input looks like JSON; copy only the token field value"
    elif any(c.isspace() for c in token):
        reason = "Input contains internal whitespace; copy the entire token as one line"
    elif not re.fullmatch(r"[A-Za-z0-9._~+/-]+=*", token):
        reason = "Input contains characters outside Bearer token syntax; copy the raw value, not an expression or formatted text"
    else:
        return token
    raise CollectionError("TOKEN_FORMAT", reason + "; no request was sent")


def prompt_token(debug_log=None):
    def log_entry(entry):
        if debug_log is not None:
            with Path(debug_log).open("a", encoding="utf-8") as stream:
                stream.write(json.dumps(entry, ensure_ascii=True) + "\n")

    for attempt in range(3):
        if debug_log is not None:
            value = input("Token (VISIBLE; recorded in local token-debug.log): ")
        else:
            value = getpass.getpass("Token (hidden; raw value or Authorization/Bearer header): ")
        try:
            normalized = normalize_token(value)
            log_entry({"attempt": attempt + 1, "raw_input": value,
                       "normalized_token": normalized, "format_valid": True,
                       "raw_length": len(value), "normalized_length": len(normalized)})
            return normalized
        except CollectionError as error:
            log_entry({"attempt": attempt + 1, "raw_input": value,
                       "raw_length": len(value), "format_valid": False,
                       "error": str(error)})
            if attempt == 2:
                raise
            print(f"{error.code}: {error}. Please paste again.", file=sys.stderr)


def catalog_url(game_key, game_sub_key):
    for value in (game_key, game_sub_key):
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,31}", value):
            raise CollectionError("CONFIG", "game_key/game_sub_key must be lowercase identifiers, not paths")
    return ("https://m-static-src.jihuanshe.com/configs/category_tree/"
            f"category_tree_{game_key}_{game_sub_key}_v2.json?time={int(time.time() * 1000)}")


def normalize_catalog(tree, game_key, game_sub_key, category_id=None):
    """Preserve the published directory and build scoped, deduplicated jobs.

    type=1 category references are not pack IDs; their expansion is not yet known.
    Jobs exclude hidden entries and cross-game supplies, while raw_tree retains all.
    """
    if not isinstance(tree, list) or not tree:
        raise CollectionError("CATALOG_SCHEMA", "Expected a nonempty category tree array")
    packs, references, unknown, groups, conflicts = {}, {}, [], [], []
    requested_category_id = category_id
    navigation = []
    entry_count = 0
    group_ids = set()
    for group in tree:
        if not isinstance(group, dict) or not isinstance(group.get("packList"), list):
            raise CollectionError("CATALOG_SCHEMA", "Each category must contain packList")
        category_id = integer(group.get("categoryId"), "categoryId", 1)
        if category_id in group_ids:
            raise CollectionError("CATALOG_SCHEMA", "Duplicate top-level categoryId")
        group_ids.add(category_id)
        group_hidden = integer(group.get("mini_app_hidden", 0), "category.hidden") != 0
        groups.append({"category_id": category_id, "name": group.get("categoryName"),
                       "parent_id": group.get("parent_id"), "hidden": group_hidden,
                       "entry_count": len(group["packList"])})
        route = {"category_id": category_id, "name": group.get("categoryName"),
                 "selected": requested_category_id is None or requested_category_id == category_id,
                 "entries": []}
        navigation.append(route)
        for position, item in enumerate(group["packList"]):
            entry_count += 1
            if not isinstance(item, dict):
                raise CollectionError("CATALOG_SCHEMA", "Directory entry must be an object")
            kind = integer(item.get("type"), "entry.type")
            if kind not in (1, 2):
                unknown.append({"category_id": category_id, "position": position, "entry": item})
                route["entries"].append({"type": kind, "position": position, "next_step": "unknown"})
                continue
            entry_game, entry_sub = item.get("game_key"), item.get("game_sub_key")
            if not isinstance(entry_game, str) or not isinstance(entry_sub, str):
                raise CollectionError("CATALOG_SCHEMA", "Entry lacks game/language identity")
            id_field = "packId" if kind == 2 else "categoryId"
            identity = integer(item.get(id_field), id_field, 1)
            key = (entry_game, entry_sub, identity)
            target = packs if kind == 2 else references
            hidden = group_hidden or integer(item.get("mini_app_hidden", 0), "entry.hidden") != 0
            route["entries"].append({"type": kind, "position": position,
                                      "game_key": entry_game, "game_sub_key": entry_sub,
                                      "name": item.get("packName") if kind == 2 else item.get("categoryName"),
                                      "next_step": "pack_list" if kind == 2 else "category_expansion",
                                      "target": {id_field: identity}, "hidden": hidden,
                                      "in_requested_game": entry_game == game_key and entry_sub == game_sub_key})
            if key not in target:
                target[key] = {"game_key": entry_game, "game_sub_key": entry_sub,
                               "pack_id" if kind == 2 else "category_id": identity,
                               "name": item.get("packName") if kind == 2 else item.get("categoryName"),
                               "alias": item.get("packAlias") if kind == 2 else item.get("categoryAlias"),
                               "visible": False, "memberships": []}
            record = target[key]
            current_name = item.get("packName") if kind == 2 else item.get("categoryName")
            current_alias = item.get("packAlias") if kind == 2 else item.get("categoryAlias")
            if record["name"] != current_name or record["alias"] != current_alias:
                conflicts.append({"type": kind, "id": identity, "category_id": category_id,
                                  "reason": "Same identity has inconsistent name/alias; see raw_tree"})
            record["visible"] = record["visible"] or not hidden
            record["memberships"].append({"category_id": category_id, "position": position,
                                          "hidden": hidden})
    if requested_category_id is not None and requested_category_id not in group_ids:
        raise CollectionError("CATEGORY_NOT_FOUND", "Requested categoryId is not in this published tree")
    selected_ids = [g["category_id"] for g in navigation if g["selected"]]
    matches = lambda r: (r["game_key"] == game_key and r["game_sub_key"] == game_sub_key and
                         any(not m["hidden"] and m["category_id"] in selected_ids for m in r["memberships"]))
    pack_jobs = [{"packId": r["pack_id"], "game_key": game_key,
                  "game_sub_key": game_sub_key, "page": 1, "sorting_price_type": "product"}
                 for r in packs.values() if matches(r)]
    category_jobs = [{"categoryId": r["category_id"], "game_key": game_key,
                      "game_sub_key": game_sub_key, "status": "needs_expansion_adapter"}
                     for r in references.values() if matches(r)]
    return {"complete": True, "scope": "published_category_tree_only",
            "game_key": game_key, "game_sub_key": game_sub_key,
            "selected_category_ids": selected_ids, "navigation": navigation,
            "raw_tree": tree, "categories": groups, "packs": list(packs.values()),
            "category_references": list(references.values()), "unknown_entries": unknown,
            "metadata_conflicts": conflicts, "pack_jobs": pack_jobs, "category_jobs": category_jobs,
            "pack_ids": [job["packId"] for job in pack_jobs],
            "all_catalog_targets_resolved": not category_jobs and not unknown and not conflicts,
            "stats": {"categories": len(groups), "raw_entries": entry_count,
                      "unique_packs_all_games": len(packs), "unique_category_references": len(references),
                      "pack_jobs": len(pack_jobs), "category_jobs": len(category_jobs),
                      "unknown_entries": len(unknown), "metadata_conflicts": len(conflicts)}}


def fetch_catalog(game_key, game_sub_key, timeout, category_id=None):
    # Deliberately no Authorization, Cookie, Referer or WeChat-specific headers.
    url = catalog_url(game_key, game_sub_key)
    request = Request(url, headers={"Accept": "application/json", "Accept-Encoding": "identity"})
    try:
        with build_opener(NoRedirect()).open(request, timeout=timeout) as response:
            raw = response.read(8 * 1024 * 1024 + 1)
            metadata = {"url": url, "authorization_sent": False, "cookie_sent": False,
                        "http_status": response.code, "etag": response.headers.get("ETag"),
                        "last_modified": response.headers.get("Last-Modified"),
                        "fetched_at": datetime.now(timezone.utc).isoformat()}
            if response.headers.get("Content-Encoding", "identity").lower() not in ("identity", ""):
                raise CollectionError("ENCODING", "Catalog ignored identity encoding; no compressed content was parsed")
    except HTTPError as error:
        raise CollectionError("CATALOG_HTTP", f"Catalog HTTP {error.code}; game/language URL may not exist") from None
    except (URLError, OSError) as error:
        raise CollectionError("CATALOG_NETWORK", "Catalog request failed; no token required or sent") from None
    if len(raw) > 8 * 1024 * 1024:
        raise CollectionError("SIZE", "Catalog exceeds 8 MiB limit")
    try:
        tree = json.loads(raw)
    except (ValueError, UnicodeError):
        raise CollectionError("CATALOG_SCHEMA", "Catalog is not JSON") from None
    result = normalize_catalog(tree, game_key, game_sub_key, category_id)
    metadata["body_sha256"] = hashlib.sha256(raw).hexdigest()
    result["source"] = metadata
    result["mode"] = "catalog"
    return result


def unpack(payload, headers=None):
    """Accept the captured cloud envelope or its actual HTTP pagination body."""
    if not isinstance(payload, dict):
        raise CollectionError("SCHEMA", "Response is not a JSON object")
    if "result" in payload:
        result = payload["result"]
        if not isinstance(result, dict):
            raise CollectionError("SCHEMA", "Missing cloud result object")
        pagination = result.get("data")
        headers = result.get("headers") or result.get("header") or {}
    else:
        pagination = payload
        headers = headers or {}
    if not isinstance(pagination, dict) or not isinstance(pagination.get("data"), list):
        raise CollectionError("SCHEMA", "Response lacks the verified pagination structure; inspect authentication/adapter")
    if not isinstance(headers, dict):
        raise CollectionError("SCHEMA", "Invalid response headers")
    pack = {str(k).lower(): v for k, v in headers.items()}.get("pack")
    if isinstance(pack, str):
        try:
            pack = json.loads(pack)
        except ValueError:
            raise CollectionError("SCHEMA", "Invalid pack header JSON") from None
    if not isinstance(pack, dict):
        raise CollectionError("PACK", "Missing pack metadata; cannot prove package identity")
    # Do not export arbitrary server metadata or credentials.
    pack = {k: pack[k] for k in ("id", "name_cn", "name_origin", "number") if k in pack}
    return pagination, pack


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None  # Diagnose redirects explicitly; never forward credentials blindly.


class HTTPTransport:
    def __init__(self, url, params, token=None, timeout=20):
        split = urlsplit(url)
        if split.scheme not in ("http", "https") or not split.hostname or split.username or split.password:
            raise CollectionError("CONFIG", "Use an explicit HTTP(S) URL without credentials")
        if split.query or split.fragment:
            raise CollectionError("CONFIG", "Endpoint must not contain a query or fragment")
        if token and split.scheme != "https":
            raise CollectionError("CONFIG", "Bearer credentials require HTTPS")
        if token is not None:
            token = normalize_token(token)
        self.url, self.params, self.token, self.timeout = url, params, token, timeout
        self.opener = build_opener(NoRedirect())
        self.diagnostics = None

    def fetch(self, page):
        url = self.url + "?" + urlencode({**self.params, "page": page})
        headers = {"Accept": "application/json", "Accept-Encoding": "identity", "User-Agent": "jh-cratcher-poc/0.1"}
        if self.token:
            headers["Authorization"] = "Bearer " + self.token
        diag = {"transport": "http", "endpoint": self.url, "page": page,
                "authenticated": bool(self.token), "authorization_sent": bool(self.token),
                "checked_at": datetime.now(timezone.utc).isoformat()}
        # 'authenticated' retained for old report compatibility; it means a header was
        # sent, NOT that the server accepted the identity. Prefer authorization_sent.
        self.diagnostics = diag
        try:
            try:
                response = self.opener.open(Request(url, headers=headers), timeout=self.timeout)
            except HTTPError as error:
                response = error
            with response:
                diag["http_status"] = response.code
                response_headers = dict(response.headers.items())
                diag["content_type"] = response.headers.get("Content-Type", "")
                raw = response.read(8 * 1024 * 1024 + 1)
        except (URLError, TimeoutError, OSError) as error:
            reason = getattr(error, "reason", error)
            if isinstance(reason, ssl.SSLError):
                category = "TLS"
            elif isinstance(reason, socket.gaierror):
                category = "DNS"
            elif isinstance(reason, (TimeoutError, socket.timeout)):
                category = "TIMEOUT"
            else:
                category = "NETWORK"
            diag["failure"] = category
            raise CollectionError(category, "Independent request failed before a usable HTTP response") from None
        if len(raw) > 8 * 1024 * 1024:
            raise CollectionError("SIZE", "Response exceeds 8 MiB limit")
        diag["body_bytes"] = len(raw)
        diag["body_sha256"] = hashlib.sha256(raw).hexdigest()
        try:
            payload = json.loads(raw)
        except (ValueError, UnicodeError):
            payload = None
        if isinstance(payload, dict):
            diag["json_keys"] = sorted(str(k) for k in payload)[:30]
            for key in ("code", "errcode", "error_code"):
                value = payload.get(key)
                if isinstance(value, (str, int)) and re.fullmatch(r"[A-Za-z0-9_.:-]{1,64}", str(value)):
                    diag["business_code"] = value
            value = payload.get("error")
            if isinstance(value, str) and re.fullmatch(r"[A-Z0-9_]{1,80}", value):
                diag["business_error"] = value
        status = diag["http_status"]
        if not 200 <= status < 300 or diag.get("business_error"):
            if isinstance(payload, dict):
                message = payload.get("msg", payload.get("message"))
                if isinstance(message, str):
                    diag["error_text"] = safe_error_text(message, self.token)
            elif diag["content_type"].lower().startswith("text/plain"):
                # Redact the full body before truncation to avoid exposing token prefixes.
                diag["error_text"] = safe_error_text(raw.decode("utf-8", errors="replace"), self.token)
        if status in (401, 403):
            raise CollectionError("ACCESS", f"HTTP {status}; authentication or access policy not satisfied")
        if status == 429:
            raise CollectionError("RATE_LIMIT", "HTTP 429; stopped without retry")
        if not 200 <= status < 300:
            raise CollectionError("HTTP", f"HTTP {status}; stopped without redirect or retry")
        if payload is None:
            raise CollectionError("NOT_JSON", "HTTP succeeded but the body is not JSON")
        if diag.get("business_error"):
            raise CollectionError("BUSINESS", "Server returned " + diag["business_error"])
        return payload, response_headers


class ReplayTransport:
    """Reconstruct pages from the saved collection. Never presented as live HTTP."""
    def __init__(self, archive):
        archive = read_json(archive)
        cards, pages = archive.get("cards"), archive.get("pages")
        if archive.get("complete") is not True or not isinstance(cards, list) or not pages:
            raise CollectionError("FIXTURE", "Expected a completed archived collection")
        if archive.get("schema_version") == 2:
            if not all(isinstance(archive.get(key), list) for key in ("boxes", "others")):
                raise CollectionError("FIXTURE", "Missing product arrays")
            cards = cards + archive["boxes"] + archive["others"]
            cards.sort(key=lambda item: item.get("source_index", -1))
            if any(item.get("source_index") != i for i, item in enumerate(cards)):
                raise CollectionError("FIXTURE", "Invalid product order")
        self.responses = {}
        offset = 0
        for index, page in enumerate(pages, 1):
            if page.get("page") != index:
                raise CollectionError("FIXTURE", "Archived page sequence is invalid")
            count = integer(page["count"], "count")
            rows = [{**c, "name_cn": c["name"]} for c in cards[offset:offset + count]]
            offset += count
            self.responses[index] = ({"current_page": index, "last_page": len(pages),
                                     "total": archive["expected_total"], "data": rows},
                                    {"pack": json.dumps(archive["pack"])})
        if offset != len(cards):
            raise CollectionError("FIXTURE", "Archived page counts do not match records")

    def fetch(self, page):
        return self.responses[page]


def collect(transport, pack_id, out, mode, interval=1, max_pages=100):
    out = Path(out)
    out.parent.mkdir(parents=True, exist_ok=True)
    lock = out.with_name(out.name + ".lock")
    try:
        descriptor = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        raise CollectionError("LOCK", "Another run or stale lock exists for this output") from None
    os.close(descriptor)
    state = {"complete": False, "mode": mode, "started_at": datetime.now(timezone.utc).isoformat(),
             "pack": None, "expected_total": None, "pages": [], "cards": [], "card_ids": []}
    try:
        if out.exists():
            raise CollectionError("OUTPUT_EXISTS", "Choose a new output path; existing output is preserved")
        write_json(out, state)
        versions = set()
        page, last_page = 1, None
        try:
            while last_page is None or page <= last_page:
                payload, headers = transport.fetch(page)
                pagination, pack = unpack(payload, headers)
                if integer(pack.get("id"), "pack.id", 1) != pack_id:
                    raise CollectionError("PACK", "Returned pack differs from requested pack")
                current = integer(pagination.get("current_page"), "current_page", 1)
                end = integer(pagination.get("last_page"), "last_page", 1)
                total = integer(pagination.get("total"), "total")
                if current != page or end < page or end > max_pages:
                    raise CollectionError("PAGE", "Invalid page sequence or page limit")
                if last_page is None:
                    last_page = end
                    state["expected_total"], state["pack"] = total, pack
                elif end != last_page or total != state["expected_total"]:
                    raise CollectionError("CHANGED", "Pagination changed during collection; restart required")
                rows = pagination["data"]
                if not rows and not (total == 0 and page == 1 and end == 1):
                    raise CollectionError("EMPTY", "Unexpected empty page")
                pending, page_versions = [], set()
                for row in rows:
                    if not isinstance(row, dict):
                        raise CollectionError("SCHEMA", "Card must be an object")
                    card_id = integer(row.get("card_id"), "card_id", 1)
                    version_id = integer(row.get("card_version_id"), "card_version_id", 1)
                    if version_id in versions or version_id in page_versions:
                        raise CollectionError("DUPLICATE", "Repeated version ID; pagination may have shifted")
                    pending.append({"card_id": card_id, "card_version_id": version_id,
                                    "name": row.get("name_cn"), "number": row.get("number"),
                                    "image_url": row.get("image_url"),
                                    "rarity": row.get("rarity")})
                    page_versions.add(version_id)
                if len(state["cards"]) + len(pending) > total:
                    raise CollectionError("COUNT", "Returned records exceed advertised total")
                versions.update(page_versions)
                state["cards"].extend(pending)
                state["card_ids"] = list(dict.fromkeys(c["card_id"] for c in state["cards"]))
                state["pages"].append({"page": page, "count": len(pending)})
                write_json(out, state)
                print(f"[{mode}] page {page}/{end}; versions {len(versions)}/{total}")
                page += 1
                if page <= end:
                    time.sleep(interval)
            if len(versions) != state["expected_total"]:
                raise CollectionError("COUNT", "Unique version count differs from total")
            state["complete"] = True
            state["finished_at"] = datetime.now(timezone.utc).isoformat()
            write_json(out, state)
            return state
        except (CollectionError, KeyboardInterrupt) as error:
            state["error"] = {"code": getattr(error, "code", "CANCELLED"),
                              "message": str(error) or "Interrupted by user"}
            write_json(out, state)
            raise
    finally:
        lock.unlink()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("replay", "probe", "http", "catalog"))
    parser.add_argument("--game-key", "--game_key", default="dgm")
    parser.add_argument("--game-sub-key", "--game_sub_key", default="sc", help="Language/sub-game identifier; default sc")
    parser.add_argument("--category-id", "--categoryId", type=int, help="Select a top-level catalog category; omitted selects all")
    parser.add_argument("--pack-id", type=int, default=100027)
    parser.add_argument("--archive", default="data/poc/BT26/BT26-card-versions.json")
    parser.add_argument("--url", help="Verified endpoint, no query. Required for probe/http; never guessed.")
    auth = parser.add_mutually_exclusive_group()
    auth.add_argument("--token-env", help="Environment variable holding a Bearer token; HTTPS only")
    auth.add_argument("--prompt-token", action="store_true", help="Read token from hidden interactive input; copied Bearer headers accepted; HTTPS only")
    parser.add_argument("--debug-token", action="store_true", help="Show prompted token and save raw/normalized values to a local .token-debug.log (contains credentials)")
    parser.add_argument("--out", required=True)
    parser.add_argument("--interval", type=float, default=1)
    parser.add_argument("--timeout", type=float, default=20)
    parser.add_argument("--max-pages", type=int, default=100)
    args = parser.parse_args(argv)
    if args.pack_id < 1 or args.max_pages < 1 or not math.isfinite(args.interval) or args.interval < 0 or not math.isfinite(args.timeout) or args.timeout <= 0:
        parser.error("Invalid numeric option")
    if args.mode in ("probe", "http") and not args.url:
        parser.error("--url is required for independent HTTP; no verified endpoint is configured")
    if args.debug_token and (not args.prompt_token or args.mode not in ("probe", "http")):
        parser.error("--debug-token requires --prompt-token and probe/http mode")
    if args.mode == "catalog" and (args.prompt_token or args.token_env or args.url):
        parser.error("catalog uses its static URL and sends no token; omit auth and --url options")
    transport = None
    try:
        if Path(args.out).exists():
            raise CollectionError("OUTPUT_EXISTS", "Choose a new output path; existing output is preserved")
        if args.mode == "catalog":
            result = fetch_catalog(args.game_key, args.game_sub_key, args.timeout, args.category_id)
            write_json(args.out, result)
            print("[catalog] " + json.dumps(result["stats"]))
            print("Catalog saved; pack_jobs are list-call parameters, category_jobs still need an expansion adapter")
            return 0
        if args.mode == "replay":
            transport = ReplayTransport(args.archive)
        else:
            debug_log = None
            if args.debug_token:
                debug_log = Path(args.out).with_name(Path(args.out).name + ".token-debug.log")
                debug_log.parent.mkdir(parents=True, exist_ok=True)
                try:
                    with debug_log.open("x", encoding="utf-8"):
                        pass
                except FileExistsError:
                    raise CollectionError("OUTPUT_EXISTS", "Token debug log exists; choose a new output path") from None
                print(f"Local token log (contains credentials): {debug_log}")
            token = prompt_token(debug_log) if args.prompt_token else (os.environ.get(args.token_env) if args.token_env else None)
            if args.prompt_token and not token:
                raise CollectionError("CONFIG", "Token input was empty")
            if args.token_env and not token:
                raise CollectionError("CONFIG", "Requested token environment variable is missing")
            params = {"packId": args.pack_id, "sorting_price_type": "product",
                      "game_key": args.game_key, "game_sub_key": args.game_sub_key}
            transport = HTTPTransport(args.url, params, token, args.timeout)
        if args.mode == "probe":
            payload, headers = transport.fetch(1)
            pagination, pack = unpack(payload, headers)
            if integer(pack.get("id"), "pack.id", 1) != args.pack_id or integer(pagination.get("current_page"), "current_page", 1) != 1:
                raise CollectionError("PACK", "Probe returned the wrong pack or page")
            diag = transport.diagnostics
            diag.update({"schema_match": True, "pack": pack, "rows": len(pagination["data"]),
                         "total": pagination.get("total"), "last_page": pagination.get("last_page")})
            write_json(args.out, diag)
            print("Independent first-page probe succeeded; full collection and identity renewal remain unverified")
        else:
            collect(transport, args.pack_id, args.out, args.mode, args.interval, args.max_pages)
        return 0
    except CollectionError as error:
        if args.mode == "catalog" and error.code != "OUTPUT_EXISTS":
            write_json(args.out, {"complete": False, "mode": "catalog", "game_key": args.game_key,
                                  "game_sub_key": args.game_sub_key, "error": {"code": error.code, "message": str(error)}})
        if args.mode == "probe" and transport is not None and transport.diagnostics is not None:
            write_json(args.out, {**transport.diagnostics, "schema_match": False,
                                  "failure": error.code, "explanation": str(error)})
        elif args.mode == "probe" and error.code == "TOKEN_FORMAT":
            write_json(args.out, {"request_sent": False, "failure": error.code,
                                  "explanation": str(error)})
        print(f"{error.code}: {error}", file=sys.stderr)
        return 2
    except KeyboardInterrupt:
        print("Cancelled; partial output retained", file=sys.stderr)
        return 130


if __name__ == "__main__":
    raise SystemExit(main())
