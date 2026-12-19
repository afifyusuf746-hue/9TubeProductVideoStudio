import importlib.util
import io
import pathlib
import unittest
import openpyxl

path = pathlib.Path(__file__).resolve().parents[1] / 'api' / 'import-products.py'
spec = importlib.util.spec_from_file_location('import_products', path)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class MarketDetectionTests(unittest.TestCase):
    def check(self, row, expected, sheet='Products'):
        self.assertEqual(mod.detect_country(row, sheet)['country'], expected)

    def test_explicit_us(self): self.check({'country':'USA'}, 'US')
    def test_explicit_brasil(self): self.check({'market':'Brasil'}, 'BR')
    def test_channel_alias(self): self.check({'channel':'nexora_ofertas_brasil'}, 'BR')
    def test_australia_not_us(self): self.check({'country':'Australia','currency':'USD'}, 'UNKNOWN')
    def test_britain_not_brazil(self): self.check({'country':'Britain'}, 'UNKNOWN')
    def test_generic_dot_com(self): self.check({'promotion url':'https://example.com/item'}, 'UNKNOWN')
    def test_generic_dollar(self): self.check({'discount price':'$12'}, 'UNKNOWN')
    def test_usd(self): self.check({'currency':'USD'}, 'US')
    def test_brl(self): self.check({'discount price':'R$ 12'}, 'BR')
    def test_br_domain(self): self.check({'promotion url':'https://example.com.br/item'}, 'BR')
    def test_fake_br_domain(self): self.check({'promotion url':'https://example.com.br.evil.test/item'}, 'UNKNOWN')
    def test_conflicting_currency(self): self.check({'country':'USA','currency':'BRL'}, 'UNKNOWN')
    def test_conflicting_sheet(self): self.check({'currency':'USD'}, 'UNKNOWN', 'BR products')
    def test_review_reasons(self):
        self.assertEqual(mod.detect_country({'country':'Australia'}, 'Products')['detectionSource'], 'unsupported')
        self.assertEqual(mod.detect_country({'country':'USA','currency':'BRL'}, 'Products')['detectionSource'], 'conflicting')
    def test_unknown_is_unassigned(self):
        result = mod.detect_country({}, 'Products')
        self.assertEqual(result['channelKey'], '')
        self.assertEqual(result['narrationLang'], '')
    def test_real_xlsx_in_memory(self):
        workbook = openpyxl.Workbook()
        ws = workbook.active
        ws.title = 'Products'
        ws.append(['Product Desc','Image Url','Promotion Url','Currency','Country'])
        ws.append(['Fixture US','https://example.com/us.jpg','https://example.com/us','USD','USA'])
        ws.append(['Fixture BR','https://example.com/br.jpg','https://example.com/br','BRL','Brasil'])
        ws.append(['Fixture Unknown','https://example.com/u.jpg','https://example.com/u','',''])
        buf = io.BytesIO()
        workbook.save(buf)
        rows = mod.products(buf.getvalue())
        self.assertEqual([v['country'] for v in rows], ['US','BR','UNKNOWN'])
        self.assertEqual(rows[0]['image'], 'https://example.com/us.jpg')
        self.assertEqual(rows[1]['link'], 'https://example.com/br')
        self.assertEqual(rows[2]['channelKey'], '')

if __name__ == '__main__':
    unittest.main()
