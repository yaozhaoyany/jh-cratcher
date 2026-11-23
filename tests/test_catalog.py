import copy
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from jh_collect import CollectionError, catalog_url, normalize_catalog, fetch_catalog, read_json

ROOT = Path(__file__).resolve().parents[1]


class CatalogTests(unittest.TestCase):
    def setUp(self):
        self.tree = read_json(ROOT / 'data/catalog/dgm-sc/user-captured-tree.json')

    def test_real_catalog_counts_and_routing(self):
        result = normalize_catalog(self.tree, 'dgm', 'sc')
        self.assertEqual(result['stats'], {
            'categories': 6, 'raw_entries': 175, 'unique_packs_all_games': 154,
            'unique_category_references': 18, 'pack_jobs': 152, 'category_jobs': 18,
            'unknown_entries': 0, 'metadata_conflicts': 0})
        self.assertFalse(result['all_catalog_targets_resolved'])
        self.assertEqual(result['raw_tree'], self.tree)

    def test_recent_and_formal_category_do_not_duplicate_pack_jobs(self):
        result = normalize_catalog(self.tree, 'dgm', 'sc')
        self.assertEqual(result['pack_ids'].count(100027), 1)
        pack = next(p for p in result['packs'] if p['pack_id'] == 100027)
        self.assertEqual({m['category_id'] for m in pack['memberships']}, {99999, 59})

    def test_category_selected_before_type_dispatch(self):
        result = normalize_catalog(self.tree, 'dgm', 'sc', 58)
        self.assertEqual(result['selected_category_ids'], [58])
        self.assertEqual(len(result['pack_jobs']), 13)
        self.assertEqual(len(result['category_jobs']), 11)
        route = next(r for r in result['navigation'] if r['category_id'] == 58)
        for item in route['entries']:
            if item['type'] == 1:
                self.assertIn('categoryId', item['target'])
                self.assertNotIn('packId', item['target'])
                self.assertEqual(item['next_step'], 'category_expansion')
            elif item['type'] == 2:
                self.assertIn('packId', item['target'])
                self.assertEqual(item['next_step'], 'pack_list')

    def test_hidden_and_foreign_game_preserved_but_not_scheduled(self):
        result = normalize_catalog(self.tree, 'dgm', 'sc')
        self.assertNotIn(213, result['pack_ids'])
        self.assertTrue(any(p['pack_id'] == 213 for p in result['packs']))
        self.assertTrue(any(p['game_key'] == 'tcgsupply' for p in result['packs']))
        self.assertTrue(all(j['game_key'] == 'dgm' and j['game_sub_key'] == 'sc' for j in result['pack_jobs']))

    def test_visible_membership_elsewhere_does_not_override_hidden_selected_category(self):
        group = next(g for g in self.tree if g['categoryId'] == 59)
        next(p for p in group['packList'] if p.get('packId') == 100027)['mini_app_hidden'] = 1
        selected = normalize_catalog(self.tree, 'dgm', 'sc', 59)
        whole = normalize_catalog(self.tree, 'dgm', 'sc')
        self.assertNotIn(100027, selected['pack_ids'])
        self.assertIn(100027, whole['pack_ids'])

    def test_unknown_category_is_error_not_silent_empty(self):
        with self.assertRaises(CollectionError) as ctx:
            normalize_catalog(self.tree, 'dgm', 'sc', 123456789)
        self.assertEqual(ctx.exception.code, 'CATEGORY_NOT_FOUND')

    def test_unknown_types_preserved_as_unresolved(self):
        self.tree[0]['packList'].append({'type': 9, 'label': 'future type'})
        result = normalize_catalog(self.tree, 'dgm', 'sc')
        self.assertEqual(result['unknown_entries'][0]['entry']['label'], 'future type')
        self.assertEqual(result['navigation'][0]['entries'][-1]['next_step'], 'unknown')
        self.assertFalse(result['all_catalog_targets_resolved'])

    def test_inconsistent_duplicate_metadata_reported(self):
        group = next(g for g in self.tree if g['categoryId'] == 59)
        next(p for p in group['packList'] if p.get('packId') == 100027)['packName'] = 'changed'
        result = normalize_catalog(self.tree, 'dgm', 'sc')
        self.assertEqual(result['metadata_conflicts'][0]['id'], 100027)

    def test_category_reference_not_misread_even_if_category_id_equals_a_pack(self):
        group = next(g for g in self.tree if g['categoryId'] == 58)
        ref = next(p for p in group['packList'] if p['type'] == 1)
        ref['categoryId'] = 100027
        result = normalize_catalog(self.tree, 'dgm', 'sc')
        self.assertEqual(result['pack_ids'].count(100027), 1)
        self.assertTrue(any(j['categoryId'] == 100027 for j in result['category_jobs']))

    def test_no_auth_cookie_or_wechat_headers_on_catalog(self):
        response = io.BytesIO(json.dumps(self.tree).encode())
        response.code = 200
        response.headers = {'ETag': 'sample', 'Content-Encoding': 'identity'}
        with patch('jh_collect.build_opener') as build:
            build.return_value.open.return_value = response
            result = fetch_catalog('dgm', 'sc', 10)
        request = build.return_value.open.call_args.args[0]
        headers = {k.lower(): v for k, v in request.header_items()}
        self.assertEqual(set(headers), {'accept', 'accept-encoding'})
        self.assertIn('category_tree_dgm_sc_v2.json?time=', request.full_url)
        self.assertFalse(result['source']['authorization_sent'])
        self.assertFalse(result['source']['cookie_sent'])

    def test_invalid_game_key_cannot_change_request_path(self):
        for game in ('../dgm', 'dgm?token=x', 'https://other', ''):
            with self.assertRaises(CollectionError):
                catalog_url(game, 'sc')

    def test_unexpected_schema_is_rejected(self):
        for bad in ({'error':'failure'}, [], [{'categoryId':59,'packList':None}]):
            with self.assertRaises(CollectionError):
                normalize_catalog(bad, 'dgm', 'sc')


if __name__ == '__main__':
    unittest.main()
