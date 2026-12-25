"""Sivun testien yhteiset osat: paikallinen palvelin, jäljitelty YouTube ja jäljitellyt sanalähteet. Oikeaa verkkoa ei tarvita."""
import functools, http.server, json, os, pathlib, re, sys, threading, urllib.parse
from playwright.sync_api import sync_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
KUVAT = pathlib.Path(os.environ.get('KUVAT', '/tmp/kuvat')); KUVAT.mkdir(parents=True, exist_ok=True)
bad = 0
def ok(name, got, want=True):
    global bad
    if got != want: bad += 1; print('VIRHE %s: sain %r, odotin %r' % (name, got, want), flush=True)
    else: print('ok    ' + name, flush=True)
def done():
    print('Virheitä:', bad); sys.exit(bool(bad))

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
def serve():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT))); threading.Thread(target=server.serve_forever, daemon=True).start()
    return 'http://localhost:%d/' % server.server_port

# Soitin käyttäytyy kuten puhelimessa: se ei ala soida sovelluksen käskystä ennen kuin käyttäjä on napauttanut videota kerran (tap).
TUBE = r'''
window.YT = { Player: class {
  constructor(node, o) { this.o = o; this.t = 0; this.st = -1; this.len = window.__len || 60; this.id = o.videoId; this.muted_ = false; this.allowed = false; this.asked = 0;
    const box = document.createElement('div'); box.className = 'vale'; box.style.cssText = 'position:absolute;top:0;left:0;width:100%;height:100%;display:grid;place-items:center;background:#0b0b0b;color:#777;font:16px sans-serif'; box.textContent = 'YouTube-video'; box.onclick = () => this.tap(); node.replaceWith(box);
    window.__yt = this; window.__made = (window.__made || 0) + 1; setTimeout(() => o.events.onReady({ target: this }), 60); }
  set(s) { this.st = s; this.o.events.onStateChange({ data: s, target: this }); }
  run() { clearInterval(this.i); this.at = performance.now(); this.from = this.t; this.set(1); this.i = setInterval(() => { if (this.st !== 1) return; this.t = this.from + (performance.now() - this.at) / 1000 * (window.__speed || 1); if (this.t >= this.len) { this.t = this.len; clearInterval(this.i); this.set(0); } }, 200); }
  tap() { this.allowed = true; if (this.st === 1) this.pauseVideo(); else this.run(); }
  playVideo() { this.asked++; const e = (window.__broken || {})[this.id]; if (e) { this.o.events.onError({ data: e }); return; } if (!this.allowed) { if (this.o.events.onAutoplayBlocked) this.o.events.onAutoplayBlocked({ target: this }); return; } this.run(); }
  pauseVideo() { clearInterval(this.i); if (this.st === 1) this.set(2); } stopVideo() { clearInterval(this.i); this.t = 0; this.set(5); }
  seekTo(t) { this.t = t; this.from = t; this.at = performance.now(); } cueVideoById(id) { clearInterval(this.i); this.id = id; this.t = 0; this.len = window.__len || 60; this.set(5); }
  getCurrentTime() { return this.t; } getDuration() { return this.len; } setVolume(v) { this.vol = v; } isMuted() { return this.muted_; } unMute() { this.muted_ = false; } getVolume() { return this.vol; }
  loadModule(m) { this.caps = m; } unloadModule() { this.caps = ''; } getOption() { return window.__tracks || []; } setOption() {} destroy() {}
} }; window.onYouTubeIframeAPIReady();'''
VIDEOS = {
    'AAAAAAAAAA1': ('Koe-Eero - Laiturivalssi (Official Video)', 'Koe-Eero'), 'AAAAAAAAAA2': ('Mallimuusikko – Hiljainen testi [HD]', 'Mallimuusikko'), 'AAAAAAAAAA3': ('Koe-Eero - Laiturivalssi (Karaoke Version)', 'Karaoke Koe'),
    'AAAAAAAAAA4': ('Tuntematon - Sanaton kappale', 'Tuntematon'), 'AAAAAAAAAA5': ('Kansanlaulu koetta varten', 'Kuorokoe'),
}
LINES = ['Testi alkaa laiturilta', 'Lamput syttyy yksitellen', 'Mikki odottaa jo vuoroaan', 'Kaiku vastaa rannalta', '', 'Rivi viisi tulee ajallaan', 'Kuudes seuraa perässä', 'Seitsemäs on vähän pidempi kuin kaikki muut rivit täällä', 'Kahdeksas on lyhyt', 'Yhdeksäs kysyy kuuluuko', 'Kymmenes vastaa että kyllä', 'Yksitoista kääntyy kotiin', 'Kahdestoista sammuttaa valot']
timed = lambda shift=0: '\n'.join('[%02d:%05.2f]%s' % ((3 + 4 * i + shift) // 60, (3 + 4 * i + shift) % 60, t) for i, t in enumerate(LINES))
SONGS = [
    {'id': 1, 'trackName': 'Laiturivalssi', 'artistName': 'Koe-Eero', 'albumName': 'Testit', 'duration': 60, 'syncedLyrics': timed(), 'plainLyrics': '\n'.join(LINES)},
    {'id': 2, 'trackName': 'Laiturivalssi (Live)', 'artistName': 'Koe-Eero', 'albumName': 'Live', 'duration': 95, 'syncedLyrics': timed(8), 'plainLyrics': '\n'.join(LINES)},
    {'id': 3, 'trackName': 'Hiljainen testi', 'artistName': 'Mallimuusikko', 'albumName': 'Testit', 'duration': 58, 'syncedLyrics': None, 'plainLyrics': '\n'.join('Hiljainen rivi %d kulkee ohi' % i for i in range(1, 13))},
]
WIKI = '<poem>\nVapaa rivi yksi\nVapaa rivi kaksi\nVapaa rivi kolme\nVapaa rivi neljä\n</poem>'
calls = []
def words(route):
    q = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlsplit(route.request.url).query).items()}; calls.append(('lrclib', q)); need = ' '.join(q.values()).lower().split()
    route.fulfill(json=[s for s in SONGS if all(w in ('%s %s' % (s['trackName'], s['artistName'])).lower() for w in need)], headers={'Access-Control-Allow-Origin': '*'})
def wiki(route):
    url = urllib.parse.urlsplit(route.request.url); q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}; calls.append(('wiki', url.hostname, q)); hit = url.hostname == 'fi.wikisource.org' and 'kansanlaulu koetta varten' in q.get('srsearch', '').lower()
    route.fulfill(json={'parse': {'wikitext': WIKI}} if q.get('action') == 'parse' else {'query': {'search': [{'title': 'Kansanlaulu koetta varten'}] if hit else []}}, headers={'Access-Control-Allow-Origin': '*'})
def oembed(route):
    q = urllib.parse.parse_qs(urllib.parse.urlsplit(route.request.url).query); found = VIDEOS.get(q['url'][0].split('v=')[1]); calls.append(('oembed', q['url'][0]))
    if found: route.fulfill(json={'title': found[0], 'author_name': found[1]}, headers={'Access-Control-Allow-Origin': '*'})
    else: route.fulfill(status=404 if 'XXXX' in q['url'][0] else 401, body='ei', headers={'Access-Control-Allow-Origin': '*'})
def context(browser, device=None, **more):
    ctx = browser.new_context(**{'locale': 'fi-FI', 'service_workers': 'block', **(device or {}), **more})
    ctx.route(re.compile(r'https://(www\.)?youtube\.com/iframe_api'), lambda r: r.fulfill(body=TUBE, content_type='text/javascript')); ctx.route(re.compile(r'https://www\.youtube\.com/oembed'), oembed)
    ctx.route(re.compile(r'https://lrclib\.net/'), words); ctx.route(re.compile(r'https://[a-z.]*wikisource\.org/'), wiki); ctx.route(re.compile(r'https://m\.youtube\.com/'), lambda r: r.fulfill(body='<title>YouTube</title>', content_type='text/html'))
    return ctx
