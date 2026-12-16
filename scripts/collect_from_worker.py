"""Collect a pack through the running local CDP worker (Python standard library)."""
import argparse
import json
from pathlib import Path
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
CONTROL = ROOT / 'runs/cdp-control'


def request(method, params=None):
    name = uuid.uuid4().hex
    target = CONTROL / ('command-' + name + '.json')
    temporary = target.with_suffix('.tmp')
    temporary.write_text(json.dumps({'method': method, 'params': params or {}}), encoding='utf-8')
    temporary.replace(target)
    output = CONTROL / ('result-' + name + '.json')
    deadline = time.monotonic() + 25
    while not output.exists():
        if time.monotonic() > deadline:
            raise TimeoutError('CDP worker did not answer; command not retried')
        time.sleep(0.2)
    reply = json.loads(output.read_text(encoding='utf-8'))
    if not reply.get('ok'):
        raise RuntimeError(reply.get('error'))
    result = reply['result']
    if result.get('exceptionDetails'):
        raise RuntimeError('Miniapp expression failed; inspect local worker result')
    return result


def evaluate(context, expression):
    return request('Runtime.evaluate', {'contextId': context, 'expression': expression,
                                       'returnByValue': True, 'timeout': 5000})['result'].get('value')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pack-id', type=int, default=100027)
    parser.add_argument('--expected-number')
    parser.add_argument('--game-key', default='dgm')
    parser.add_argument('--game-sub-key', default='sc')
    args = parser.parse_args()
    if args.pack_id <= 0:
        parser.error('--pack-id must be positive')
    status = json.loads((CONTROL / 'status.json').read_text(encoding='utf-8'))
    if not status.get('connected'):
        raise RuntimeError('Start scripts/cdp-worker.mjs first')
    if status.get('pause'):
        raise RuntimeError('Miniapp is paused; leave recovery to the debugger before collecting')
    candidates = []
    for context in status['contexts'].values():
        if context.get('origin') != 'https://servicewechat.com':
            continue
        available = evaluate(context['id'], 'typeof wx!=="undefined" && typeof wx.cloud?.callFunction==="function" && typeof getApp==="function" && typeof require==="function"')
        if available:
            candidates.append(context['id'])
    if len(candidates) != 1:
        raise RuntimeError(f'Expected one miniapp logic context, got {len(candidates)}')
    context = candidates[0]
    # Temporarily suppress saved user breakpoints, then reactivate on exit.
    request('Debugger.setBreakpointsActive', {'active': False})
    output = ROOT / 'runs' / (f'auto-pack-{args.pack_id}-' + str(time.time_ns()) + '.json')
    try:
        config = {'packId': args.pack_id, 'gameKey': args.game_key,
                  'gameSubKey': args.game_sub_key, 'expectedNumber': args.expected_number}
        expression = 'globalThis.__jhCollectOptions=' + json.dumps(config) + ';\n'
        expression += (ROOT / 'scripts/devtools/08-auto-collect.js').read_text(encoding='utf-8')
        started = evaluate(context, expression)
        if not started or not started.get('started'):
            raise RuntimeError('Collector did not start')
        deadline = time.monotonic() + 360
        previous = None
        while True:
            state = json.loads(evaluate(context, 'JSON.stringify(globalThis.__jhAutoRun)'))
            temporary = output.with_suffix('.tmp')
            temporary.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding='utf-8')
            temporary.replace(output)
            progress = (len(state['pages']), sum(len(state[key]) for key in ('cards', 'boxes', 'others')))
            if progress != previous:
                print(f'Pages: {progress[0]}, versions: {progress[1]}', flush=True)
                previous = progress
            if not state['running']:
                print('Output:', output)
                if not state['complete']:
                    raise RuntimeError(state.get('error', 'Incomplete collection'))
                return
            if time.monotonic() > deadline:
                evaluate(context, 'globalThis.__jhAutoRun.cancel=true')
                raise TimeoutError('Collection deadline exceeded; partial output saved')
            time.sleep(2)
    finally:
        request('Debugger.setBreakpointsActive', {'active': True})


if __name__ == '__main__':
    main()
