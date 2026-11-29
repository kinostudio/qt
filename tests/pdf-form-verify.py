from pathlib import Path
from pypdf import PdfReader

for source in Path('tmp/pdfs').glob('client-form-*.pdf'):
    if source.stem.endswith('-filled'):
        continue
    reader = PdfReader(source)
    fields = reader.get_fields()
    assert set(fields) == {'clientCompany', 'clientContact', 'clientTaxId', 'clientPhone'}
    widgets = [a.get_object() for p in reader.pages for a in p.get('/Annots', []) if a.get_object().get('/Subtype') == '/Widget']
    assert len(widgets) == 4
    assert all(w.get('/AP', {}).get('/N') for w in widgets)
    values = {'clientCompany': '甲方測試有限公司', 'clientContact': '王小明', 'clientTaxId': '12345678', 'clientPhone': '0912345678'}
    output = source.with_stem(source.stem+'-reader-filled')
    assert output.exists(), 'Run tests/pdf-form-reader.cjs before this verification'
    saved = PdfReader(output)
    assert all(saved.get_fields()[k]['/V'] == v for k, v in values.items())
    print('PASS canonical values, widgets and PDF.js Chinese round-trip:', source.name)
