"""Look up each version's captured prices by card_id in a collected pack JSON."""
import argparse
import json
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('card_id', type=int)
    parser.add_argument('--data', type=Path, required=True)
    parser.add_argument('--version-id', type=int)
    args = parser.parse_args()
    snapshot = json.loads(args.data.read_text(encoding='utf-8-sig'))
    if not snapshot.get('complete'):
        parser.error('Snapshot is incomplete')
    cards = [c for group in ('cards', 'boxes', 'others') for c in snapshot.get(group, [])
             if c['card_id'] == args.card_id
             and (args.version_id is None or c['card_version_id'] == args.version_id)]
    print(json.dumps({'card_id': args.card_id, 'pack': snapshot['pack'],
                      'price_fields': {'min_price': '最低价', 'avg_price': '集换价'},
                      'scope': 'versions in the specified pack snapshot',
                      'versions': cards}, ensure_ascii=False, indent=2))
    return 0 if cards else 1


if __name__ == '__main__':
    raise SystemExit(main())
