"""Ottaa sivusta kuvat puhelimen kokoisena. Käyttö: python3 testit/kuvat.py [chromium|webkit] [lokiin]
lokiin: tulostaa kuvat myös lokiin tekstinä, jotta ne voi katsoa ilman tiedostojen lataamista."""
import base64, sys
from apu import *
engine = sys.argv[1] if len(sys.argv) > 1 else 'chromium'; BASE = serve(); taken = []
with sync_playwright() as pw:
    b = getattr(pw, engine).launch(**({'executable_path': os.environ['CHROME']} if os.environ.get('CHROME') else {})); phone = {k: v for k, v in pw.devices['iPhone 14' if engine == 'webkit' else 'Pixel 7'].items() if k != 'default_browser_type'}
    ctx = context(b, {**phone, 'viewport': {'width': 390, 'height': 664}, 'device_scale_factor': 1}); p = ctx.new_page()
    def shot(name): path = KUVAT / ('%s-%s.jpg' % (engine, name)); p.screenshot(path=str(path), type='jpeg', quality=72); taken.append(path)
    def add(video): p.click('#goSongs'); p.fill('#wish', 'https://youtu.be/' + video); p.click('#adderButton'); p.wait_for_timeout(900)
    p.goto(BASE); p.wait_for_timeout(900); shot('alku'); add('AAAAAAAAAA1'); shot('valmis'); p.click('.vale'); p.evaluate('__yt.seekTo(8)'); p.wait_for_timeout(6500); shot('laulu'); add('AAAAAAAAAA2'); p.fill('#queue .singer', 'Maija'); p.press('#queue .singer', 'Enter'); p.wait_for_timeout(5500); shot('kappaleet')
    p.click('#goStage'); p.set_viewport_size({'width': 844, 'height': 390}); p.wait_for_timeout(5600); shot('televisiossa'); p.evaluate('__yt.seekTo(59.6)'); p.wait_for_timeout(1500); shot('valiaika'); p.set_viewport_size({'width': 390, 'height': 664}); p.click('#goSongs'); p.click('#tvButton'); p.wait_for_timeout(500); shot('tv-ohje'); p.click('#goSongs'); p.click('#moreButton'); p.wait_for_timeout(400); shot('asetukset'); b.close()
if 'lokiin' in sys.argv:
    for path in taken:
        text = base64.b64encode(path.read_bytes()).decode(); print('KUVA-ALKAA', path.stem)
        for i in range(0, len(text), 160): print('KUVA:' + text[i:i + 160])
        print('KUVA-LOPPUU')
print('Kuvia', len(taken))
