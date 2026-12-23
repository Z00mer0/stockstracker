"""company_profile: dopasowanie spółki i czytanie jej strony (bez sieci). python3 test_company_profile.py"""
import company_profile as c

rows = [{'key': 'SAP', 'label': 'Sappi', 'en': 'Sappi'}, {'key': 'SAP', 'label': 'SAP', 'pl': 'SAP (przedsiębiorstwo)', 'en': 'SAP'}]
assert c.pick(rows, 'SAP SE') == ('pl', 'SAP (przedsiębiorstwo)')
assert c.pick(rows, 'Sapient Corp') is None and c.pick(rows, '') is None and c.pick([], 'SAP SE') is None
assert c.pick([{'label': 'Coca-Cola', 'en': 'The Coca-Cola Company'}], 'COCA COLA CO') == ('en', 'The Coca-Cola Company')

card = lambda www: f'<table><tr><th>Numer faksu:</th><td></td></tr><tr><th>Strona www:</th><td>{www}</td></tr><tr><th>E-mail:</th><td>biuro@r22.pl</td></tr></table>'
assert c.website(card('<a href="http://www.r22.pl">www.r22.pl</a> &nbsp;')) == 'https://www.r22.pl'
assert c.website(card('http://zabkagroup.com')) == 'http://zabkagroup.com' and c.website(card('')) is None

home = '''<head><meta name="description" content="Synektik dostarcza technologie medyczne &amp; robotykę."><style>p{color:red}</style></head>
<nav><ul><li>Menu, które jest bardzo długie i ma więcej niż pięćdziesiąt znaków tekstu</li></ul></nav>
<p>Krótko.</p><p>Spółka sprzedaje i serwisuje systemy <b>robotyczne</b> da Vinci w szpitalach w Polsce i Czechach.</p>
<a href="https://facebook.com/o-nas/">fb</a><a href="/o-firmie/kariera/">praca</a><a href="/o-firmie/">O firmie</a><script>var a="<p>x</p>"</script>'''
assert c.page_text(home.replace('Krótko.', 'Szpitale i placówki medyczne korzystają także z serwisu urządzeń.'))[1].startswith('Szpitale')
assert c.page_text(home)[:2] == ['Synektik dostarcza technologie medyczne & robotykę.', 'Spółka sprzedaje i serwisuje systemy robotyczne da Vinci w szpitalach w Polsce i Czechach.'], c.page_text(home)
assert c.about_link(home, 'https://www.synektik.com.pl') == 'https://www.synektik.com.pl/o-firmie/'
assert c.shorten('Zdanie pierwsze . Zdanie drugie jest długie.', 30) == 'Zdanie pierwsze.' and c.shorten(None) == ''

assert c.page_text('<div>Producent gier</div>') == ['Producent gier']

assert c.tidy('Orlen – polski koncern. W 2022 roku zatrudnionych było 65 tysięcy osób. W 2022 koncern był na 155. pozycji na świecie.') == 'Orlen – polski koncern.'
nokia = 'Nokia – fińskie, międzynarodowe przedsiębiorstwo działające w branży telekomunikacyjnej. Założona w 1865 roku jako fabryka masy papierniczej. Główna siedziba znajduje się w Espoo.'
assert c.tidy(nokia) == 'Nokia – fińskie, międzynarodowe przedsiębiorstwo działające w branży telekomunikacyjnej.'
assert c.tidy('Shell plc (wym. [ʃɛl], wcześniej Royal Dutch Shell plc) – brytyjski koncern petrochemiczny.') == 'Shell plc – brytyjski koncern petrochemiczny.'
cbf = 'cyber_Folks S.A. (do 2023 roku pod nazwą R22 S.A.) – polska grupa kapitałowa z siedzibą w Poznaniu. Dostarcza m.in. usługi hostingowe i platformy (CPaaS). Od 2017 roku spółka jest notowana na GPW.'
assert c.tidy(cbf) == 'cyber_Folks S.A. – polska grupa kapitałowa z siedzibą w Poznaniu. Dostarcza m.in. usługi hostingowe i platformy (CPaaS).', c.tidy(cbf)

# strona zabrania robotom → nic nie czytamy; nie działa → pusty tekst
pages = {}
def fake(url, *a, **k):
    if url not in pages:
        raise OSError(url)
    return pages[url]
c._get = fake
pages.update({'https://a.pl/robots.txt': 'User-agent: *\nDisallow: /', 'https://a.pl': home, 'https://b.pl': home, 'https://b.pl/o-firmie/': '<p>' + 'Działamy w dwóch segmentach: sprzęt medyczny i radiofarmaceutyki.' + '</p>'})
assert c.site_text('https://a.pl') == '' and c.site_text('https://nie-ma.pl') == ''
assert 'radiofarmaceutyki' in c.site_text('https://b.pl') and 'da Vinci' in c.site_text('https://b.pl')
# po nazwie: tylko ta sama pełna nazwa i wzmianka o giełdzie
import json
hits = lambda *p: setattr(c, '_get', lambda *a, **k: json.dumps({'query': {'pages': {str(i): {'title': t, 'extract': x} for i, (t, x) in enumerate(p)}}}))
hits(('Toya (operator telewizji kablowej)', 'TOYA Sp. z o.o. – polski operator telewizji kablowej.'), ('La Toya Jackson', 'Piosenkarka.'))
assert c.page_by_name('TOYA SPÓŁKA AKCYJNA') is None
hits(('PBS', 'PBS DGA na GPW'), ('DGA', 'DGA S.A. – grupa konsultingowa, notowana na warszawskiej Giełdzie Papierów Wartościowych.'))
assert c.page_by_name('DGA S.A.') == ('pl', 'DGA') and c.page_by_name('S.A.') is None
c._get = lambda *a, **k: json.dumps({'query': {'pages': {'1': {'title': 'IMS', 'pageprops': {'disambiguation': ''}, 'extract': 'IMS S.A. – spółka z GPW; IMS – samochody'}}}})
assert c.page_by_name('IMS SA') is None                      # strona ujednoznaczniająca
print('OK test_company_profile')
