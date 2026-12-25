"""Kokeilee sivua oikeaa verkkoa vasten: YouTuben nimitiedot ja soitin sekä sanalähteet. Käyttö: python3 testit/verkko.py [chromium|webkit] [osoite]
YouTuben toistoa ei vaadita, koska YouTube torjuu yleensä testikoneet. Sanoja ei tulosteta, vain niiden määrä."""
import sys
from playwright.sync_api import sync_playwright
import apu
from apu import KUVAT, ok, done, serve
engine = sys.argv[1] if len(sys.argv) > 1 else 'chromium'; BASE = sys.argv[2] if len(sys.argv) > 2 else serve()
def until(p, code, seconds=15):
    try: p.wait_for_function(code, timeout=seconds * 1000); return True
    except Exception: return False
with sync_playwright() as pw:
    b = getattr(pw, engine).launch(); phone = {k: v for k, v in pw.devices['iPhone 14' if engine == 'webkit' else 'Pixel 7'].items() if k != 'default_browser_type'}
    ctx = b.new_context(**phone, locale='fi-FI'); p = ctx.new_page(); errors = []; p.on('pageerror', lambda e: errors.append(str(e))); p.goto(BASE); ok('sivu aukeaa', until(p, "typeof S === 'object' && document.body.dataset.view === 'idle'")); print('      osoite', p.url, 'tallennus', p.evaluate('Boolean(Library.db)'))
    p.fill('#wish', 'https://youtu.be/M7lc1UVf-VE'); p.click('#adderButton'); ok('videon nimi YouTubelta', until(p, "S.song && S.song.title.length > 3")); print('      ', p.evaluate('[S.song.artist, S.song.title]')); ok('YouTuben soitin latautuu', until(p, 'player.ready', 25)); ok('soitin kertoo pituuden', until(p, 'player.duration > 60')); p.wait_for_timeout(2500); p.screenshot(path=str(KUVAT / ('verkko-%s.png' % engine)))
    p.evaluate('player.play()'); p.wait_for_timeout(6000); print('      toisto:', p.evaluate('[player.state, S.trouble, player.trace.slice(-6)]'))
    found = p.evaluate("searchLyrics('Love Me Do', 'The Beatles', 143).then(({ found, down }) => ({ maara: found.length, varma: found.filter((f) => f.sure).length, ajastettu: found.filter((f) => f.synced).length, rivit: found[0] ? lyricsFrom(found[0], true, true).plain.length : 0, down }))"); print('      LRCLIB', found); ok('LRCLIB vastaa puhelimen selaimelle', found['varma'] > 0 and found['ajastettu'] > 0 and found['rivit'] > 5 and 'LRCLIB' not in found['down'])
    wiki = p.evaluate("askWikisource('Maamme').then((f) => f.length, (e) => String(e))"); print('      Wikiaineisto', wiki); ok('Wikiaineisto vastaa puhelimen selaimelle', isinstance(wiki, int))
    shared = p.evaluate("askUnison('Explorer', 'Justice', 0, 'Ugr4KKK_SqY', true).then((f) => f.map((x) => [x.title, x.lines.length, Boolean(x.credit.by)]), (e) => String(e))"); print('      Unison', shared); ok('Unison vastaa puhelimen selaimelle', isinstance(shared, list))
    for kind in ('gemini', 'youtube'): answer = p.evaluate("(kind) => checkKey(kind, 'tama-avain-ei-ole-oikea-vaan-testi').then(() => 'kelpasi', (e) => e.message)", kind); print('      ', kind, answer); ok('Google vastaa puhelimen selaimelle: ' + kind, answer.startswith('Google ei hyväksynyt avainta'))
    written = p.evaluate("writeLyrics('tama-avain-ei-ole-oikea-vaan-testi', 'M7lc1UVf-VE', 'Testi', 'Testaaja').then(() => 'kelpasi', (e) => e.message)"); print('       Gemini', written); ok('sanojen pyyntö pääsee perille', written, 'Google ei hyväksynyt Gemini-avainta. Tarkista se asetuksista.')
    if BASE.startswith('https'):
        ok('sovellus toimii ilman verkkoa', until(p, 'navigator.serviceWorker && navigator.serviceWorker.controller', 20))
        if engine == 'chromium': # ehdottaako Chrome asennusta: tyhjä luettelo tarkoittaa, että sivun voi asentaa puhelimeen
            import tempfile
            home = pw.chromium.launch_persistent_context(tempfile.mkdtemp(), **phone, locale='fi-FI'); q = home.pages[0]; q.goto(BASE); until(q, 'navigator.serviceWorker.controller', 20); q.wait_for_timeout(1500); cdp = home.new_cdp_session(q)
            manifest = cdp.send('Page.getAppManifest'); found = cdp.send('Page.getInstallabilityErrors')['installabilityErrors']; print('      manifesti', manifest.get('url'), [e.get('message') for e in manifest.get('errors', [])], 'asennuksen esteet', found); ok('sivun voi asentaa puhelimeen', [e['errorId'] for e in found], []); home.close()
    print('      olematon video:', p.evaluate("askVideo('xxxxxxxxxxx').then((v) => JSON.stringify(v), (e) => e.message)")); ok('sivulla ei ole virheitä', errors, []); b.close()
done()
