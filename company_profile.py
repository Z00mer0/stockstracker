"""Czym zajmuje się spółka: z Wikipedii (po numerze ISIN albo symbolu giełdowym) lub z oficjalnej
strony spółki, której adres podaje GPW. Sama nazwa nie wystarcza: Toya (narzędzia) ma
w Wikipedii imienniczkę, telewizję kablową."""
import html
import json
import re
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser

UA = 'Zyskomierz/1.0 (+https://myfund-app.vercel.app)'


def _get(url, data=None, accept='*/*', timeout=15, limit=600_000):
    req = urllib.request.Request(url, data=data, headers={'User-Agent': UA, 'Accept': accept, 'Accept-Language': 'pl-PL,pl;q=0.9'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read(limit).decode(r.headers.get_content_charset() or 'utf-8', errors='replace')


def _sparql(where):
    query = ('SELECT ?key ?label ?pl ?en WHERE { ' + where + ' OPTIONAL { ?c rdfs:label ?label. FILTER(lang(?label)="en") }'
             ' OPTIONAL { ?p1 schema:about ?c; schema:isPartOf <https://pl.wikipedia.org/>; schema:name ?pl }'
             ' OPTIONAL { ?p2 schema:about ?c; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?en } }')
    raw = _get('https://query.wikidata.org/sparql', urllib.parse.urlencode({'query': query}).encode(), 'application/sparql-results+json', 40, 5_000_000)
    rows = [{k: v['value'] for k, v in b.items()} for b in json.loads(raw)['results']['bindings']]
    return [r for r in rows if r.get('pl') or r.get('en')]


def _page(row):
    return ('pl', row['pl']) if row.get('pl') else ('en', row['en'])


def pages_by_isin(isins):
    """{ISIN: (język, tytuł artykułu)}"""
    values = ' '.join(f'"{i}"' for i in isins if re.fullmatch(r'[A-Z0-9]{12}', i))
    return {r['key']: _page(r) for r in _sparql(f'VALUES ?key {{ {values} }} ?c wdt:P946 ?key.')}


def _words(name):
    return [w for w in re.findall(r'\w+', name.lower()) if w != 'the']


def pick(rows, name):
    """Artykuł spółki o tym symbolu, której nazwa zaczyna się tak samo (SAP to także ticker Sappi)."""
    want = _words(name)
    same = [r for r in rows if want and any(_words(r.get(k) or '')[:1] == want[:1] for k in ('label', 'en', 'pl'))]
    return _page(max(same, key=lambda r: len(set(want) & set(_words(r.get('label') or '') + _words(r.get('en') or ''))))) if same else None


def page_by_ticker(symbol, name):
    ticker = re.sub(r'\.[A-Z]{1,2}$', '', symbol).replace('-', '.')
    return pick(_sparql(f'BIND("{ticker}" AS ?key) ?c p:P414/pq:P249 ?key.'), name)


def shorten(text, limit=900):
    text = re.sub(r'\s+([.,])', r'\1', re.sub(r'\s+', ' ', text or '')).strip()
    return text if len(text) <= limit else text[:limit].rpartition('. ')[0] + '.'


_ASIDE = re.compile(r'założon|powstał|histori|kapitalizacj|na liście|akcjonariusz|notowan|siedzib|prezes|zatrudni|pozycji na świecie|fabryka masy', re.I)


def tidy(about, limit=600):
    """Profil do pokazania: bez wymowy, dawnych nazw i zdań o historii, siedzibie czy akcjonariuszach (pierwsze zdanie zostaje)."""
    about = re.sub(r'\s*\((?:[^()]*\b(?:wym|niem|ang|fr|skrót|wcześniej|dawniej|do \d{4} roku)\b[^()]*|[A-Z]{2,5})\)', '', about)
    first, *rest = re.split(r'(?<=[.!?])(?<!S\.A\.)(?<!m\.in\.)(?<!\br\.)\s+(?=[A-ZĄĆĘŁŃÓŚŹŻ])', about)
    return shorten(' '.join([first] + [z for z in rest if not _ASIDE.search(z)]), limit)


def intro(lang, title):
    """(wstęp artykułu, adres)"""
    q = urllib.parse.urlencode({'action': 'query', 'prop': 'extracts', 'exintro': 1, 'explaintext': 1, 'redirects': 1, 'format': 'json', 'titles': title})
    page = next(iter(json.loads(_get(f'https://{lang}.wikipedia.org/w/api.php?{q}'))['query']['pages'].values()))
    return shorten(page.get('extract')), f'https://{lang}.wikipedia.org/wiki/{urllib.parse.quote(page["title"].replace(" ", "_"))}'


def page_by_name(name):
    """Artykuł o tej samej pełnej nazwie, który mówi o notowaniu na warszawskiej giełdzie, albo None."""
    core = lambda n: [w for w in _words(re.sub(r'\(.*?\)', '', n)) if w not in ('s', 'a', 'sa', 'se', 'spółka', 'akcyjna', 'europejska')]
    if not core(name):
        return None
    q = urllib.parse.urlencode({'action': 'query', 'generator': 'search', 'gsrsearch': f'intitle:"{" ".join(core(name))}"', 'gsrlimit': 5,
                                'prop': 'extracts|pageprops', 'ppprop': 'disambiguation', 'exintro': 1, 'explaintext': 1, 'exlimit': 5, 'format': 'json'})
    found = (json.loads(_get(f'https://pl.wikipedia.org/w/api.php?{q}')).get('query') or {}).get('pages') or {}
    return next((('pl', p['title']) for p in found.values()
                 if core(p['title']) == core(name) and 'pageprops' not in p and re.search(r'GPW|Giełd\w+ Papierów Wartościowych|warszawsk\w+ giełd', p.get('extract') or '', re.I)), None)


def _text(fragment):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', fragment))).strip()


def website(card):
    """Karta spółki na GPW (infoTab) → adres jej strony albo None."""
    m = re.search(r'Strona www:\s*((?:https?://)?[\w-]+(?:\.[\w-]+)+[^\s]*)', _text(card))
    return m and (m[1] if m[1].startswith('http') else 'https://' + m[1])


def page_text(page):
    """Opis strony i jej akapity, bez menu, skryptów i krótkich haseł."""
    page = re.sub(r'(?s)<(script|style|noscript|nav|footer)\b.*?(</\1>|$)', ' ', page)
    metas = [re.search(r'content=(["\'])(.*?)\1', t, re.S) for t in re.findall(r'<meta[^>]+(?:name|property)=["\'](?:og:)?description["\'][^>]*>', page, re.I)]
    paras = [_text(m[1]) for m in re.finditer(r'(?s)<(?:p|h1|h2|li)\b[^>]*>(.*?)</(?:p|h1|h2|li)>', page)]
    found = list(dict.fromkeys([_text(m[2]) for m in metas if m] + [p for p in paras if len(p) > 50]))
    return found if sum(map(len, found)) > 150 else found + [_text(page)[:2000]]       # strona bez akapitów


def about_link(page, base):
    """Podstrona „o firmie” w tym samym serwisie."""
    host = lambda u: (urllib.parse.urlparse(u).hostname or '').removeprefix('www.')
    for href in re.findall(r'<a\b[^>]*href=["\']([^"\'#]+)["\']', page):
        url = urllib.parse.urljoin(base, html.unescape(href))
        if host(url) == host(base) and re.search(r'/(o-nas|o-firmie|o-spolce|o-grupie|about(-us)?|kim-jestesmy|profil-dzialalnosci|dzialalnosc|corporate-profile)[^/]*/?$', url, re.I):
            return url


def site_text(url):
    """Tekst ze strony głównej i „o firmie” ('' gdy strona nie działa albo nie pozwala robotom)."""
    robots = urllib.robotparser.RobotFileParser()
    try:
        robots.parse(_get(urllib.parse.urljoin(url, '/robots.txt'), timeout=8).splitlines())
    except (OSError, ValueError):
        robots.parse([])
    parts = []
    try:
        if robots.can_fetch(UA, url):
            try:
                home = _get(url)
            except OSError:                    # zepsuty certyfikat albo tylko http
                url = url.replace('https://', 'http://')
                home = _get(url)
            parts = page_text(home)
            about = about_link(home, url)
            if about and robots.can_fetch(UA, about):
                parts = parts[:3] + page_text(_get(about)) + parts[3:]
    except (OSError, ValueError):
        pass
    return '\n'.join(dict.fromkeys(parts))[:3500]
