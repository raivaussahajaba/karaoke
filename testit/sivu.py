"""Koko sivun testi puhelimen kokoisessa selaimessa. Käyttö: python3 testit/sivu.py [chromium|webkit]
Tarvitsee Playwrightin: pip install playwright, playwright install chromium webkit"""
import os, sys
from apu import *
import apu
ENGINE = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
BASE = serve()

def until(p, code, seconds=8):
    """Odottaa, kunnes ehto toteutuu sivulla."""
    try: p.wait_for_function(code, timeout=seconds * 1000); return True
    except Exception: return False
def fresh(b, phone, **more):
    ctx = context(b, {**phone, **more}); p = ctx.new_page(); p.errors = []; p.on('pageerror', lambda e: p.errors.append(str(e))); p.set_default_timeout(9000); p.goto(BASE); until(p, 'typeof S === "object" && Library.db !== undefined && document.body.dataset.view'); p.wait_for_timeout(300); return ctx, p
def add(p, video):
    p.click('#goSongs'); p.fill('#wish', 'https://youtu.be/%s?si=xyz' % video); p.click('#adderButton'); p.wait_for_timeout(500)
now = "(document.querySelector('.line[data-at=now], .line[data-at=near]') || {}).textContent"

with sync_playwright() as pw:
    phone = {k: v for k, v in pw.devices['iPhone 14' if ENGINE == 'webkit' else 'Pixel 7'].items() if k != 'default_browser_type'}
    b = getattr(pw, ENGINE).launch(**({'executable_path': os.environ['CHROME']} if ENGINE == 'chromium' and os.environ.get('CHROME') else {}))
    ctx, p = fresh(b, phone)

    # tyhjä alku
    ok('alkaa kappaleista', p.evaluate('[S.view, S.tab]'), ['idle', 'songs']); ok('mikään ei mene yli reunan', p.evaluate('document.documentElement.scrollWidth <= innerWidth')); ok('tyhjän kirjaston ohje', 'Kirjasto on tyhjä' in p.inner_text('#songs')); ok('lava on tyhjä', (p.click('#goStage'), p.evaluate('S.tab'))[1], 'songs')
    ok('säätimiä ei ole ilman kappaletta', p.is_visible('#play'), False)

    # ensimmäinen kappale
    add(p, 'AAAAAAAAAA1'); ok('kappale tuli lavalle', [p.evaluate('S.song.title'), p.evaluate('S.song.artist'), p.evaluate('[S.view, S.tab]')], ['Laiturivalssi', 'Koe-Eero', ['ready', 'stage']])
    ok('ajastetut sanat', until(p, 'S.mode === "synced"')); ok('aloitus videosta', 'Aloita napauttamalla videota' in p.inner_text('#card')); ok('video on tarpeeksi iso', p.evaluate("(() => { const r = $('#screen').getBoundingClientRect(); return r.width >= 200 && r.height >= 200; })()")); ok('mikään ei peitä videota', p.evaluate("(() => { const r = $('#screen').getBoundingClientRect(); return [[.5, .5], [.05, .05], [.95, .95], [.05, .95], [.95, .05]].every(([x, y]) => $('#screen').contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))); })()"))
    p.click('.vale'); ok('laulu alkaa', until(p, 'S.view === "live" && S.playing')); p.evaluate('__yt.seekTo(7.2)'); p.wait_for_timeout(700); ok('sanat kulkevat', p.evaluate(now), 'Lamput syttyy yksitellen'); ok('soitin on luotettu', until(p, 'player.trusted', 5)); ok('pituus muistissa', until(p, 'S.song.duration === 60'))
    p.click('#play'); p.wait_for_timeout(200); ok('tauko', p.evaluate('S.playing'), False); p.click('#play'); p.wait_for_timeout(200); ok('jatkuu', p.evaluate('S.playing'))

    # sanojen kohdistus napauttamalla
    p.evaluate('__yt.seekTo(9)'); p.wait_for_timeout(500); p.click('.line:has-text("Kaiku vastaa rannalta")' if ENGINE != 'x' else ''); p.wait_for_timeout(500); ok('napautettu rivi on nyt', p.evaluate(now), 'Kaiku vastaa rannalta'); ok('kohta tallessa', p.evaluate('S.song.marks.length'), 1)
    p.click('#toast >> text=Kumoa'); p.wait_for_timeout(300); ok('kumoa', [p.evaluate('S.song.marks.length'), p.evaluate(now)], [0, 'Lamput syttyy yksitellen']); p.click('#later'); p.click('#later'); ok('myöhemmin', p.evaluate('S.song.offset'), 1); p.click('#earlier'); p.click('#earlier'); ok('takaisin', p.evaluate('S.song.offset'), 0)

    # jono laulun aikana
    add(p, 'AAAAAAAAAA2'); add(p, 'AAAAAAAAAA3'); ok('laulun aikana jonoon', [p.evaluate('S.party.queue.length'), p.evaluate('S.song.title'), p.evaluate('S.playing'), p.evaluate('S.tab')], [2, 'Laiturivalssi', True, 'songs']); ok('sama video ei tule kahdesti', (add(p, 'AAAAAAAAAA2'), p.evaluate('[Library.songs.size, S.party.queue.length]'))[1], [3, 3]); p.click('#queue li:nth-child(3) button >> nth=1'); ok('jonosta poisto', p.evaluate('S.party.queue.length'), 2)
    p.fill('#queue li:nth-child(1) .singer', 'Maija'); p.press('#queue li:nth-child(1) .singer', 'Enter'); p.wait_for_timeout(300); ok('laulajan nimi', p.evaluate('S.party.queue[0].singer'), 'Maija'); p.click('#queue li:nth-child(2) button >> nth=0'); ok('järjestys vaihtuu', p.evaluate('S.party.queue[1].singer'), 'Maija'); p.click('#queue li:nth-child(2) button >> nth=0'); p.wait_for_timeout(100); ok('karaokevideossa sanat ovat videossa', p.evaluate("Library.byVideo('AAAAAAAAAA3').lyrics.origin"), 'video')
    ok('sanat haettiin jo jonossa', until(p, "Library.byVideo('AAAAAAAAAA2').lyrics.plain.length === 12"))

    # väliaika ja seuraava itsestään
    p.evaluate("remember.set('gap', 3)"); p.evaluate('__yt.seekTo(59.6)'); ok('väliaika alkaa', until(p, 'Boolean(S.rest)')); ok('väliajan teksti', ['Maija' in p.inner_text('#card'), 'Alkaa' in p.inner_text('#card'), p.evaluate('S.tab')], [True, True, 'stage']); ok('seuraava alkaa itsestään', until(p, 'S.view === "live" && S.song.title === "Hiljainen testi" && S.playing', 7)); ok('sama soitin koko ajan', p.evaluate('__made'), 1)
    ok('ajastamattomat sanat rullaavat', p.evaluate('S.mode'), 'rolling'); ok('laulettu kerran', p.evaluate("Library.byVideo('AAAAAAAAAA1').sung"), 1); ok('laulajan väri', p.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--singer').trim()"), p.evaluate("LAMPS[S.party.singers['Maija']]"))

    # vaakanäkymä televisiota varten
    size = p.viewport_size; p.set_viewport_size({'width': 844, 'height': 390}); p.wait_for_timeout(500); r = p.evaluate("(() => { const r = (q) => { const b = $(q).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }; return { video: r('#screen'), lava: r('.stage'), saatimet: r('#desk') }; })()"); ok('vaakana video oikealla ja sanat vasemmalla', [r['video'][2], r['video'][1], r['lava'][0], r['lava'][3], r['video'][3] - r['video'][1] >= 200, r['lava'][2] <= r['video'][0] + 1, r['saatimet'][3] <= 390], [844, 0, 0, 390, True, True, True])
    ok('säätimet väistyvät', until(p, "document.body.classList.contains('rest-hands')", 7)); p.wait_for_timeout(500); ok('televisiossa vain lava', p.evaluate("[$('#desk'), $('#nudge')].every((n) => getComputedStyle(n).opacity === '0')")); p.screenshot(path=str(KUVAT / ('%s-tv.png' % ENGINE))); p.mouse.click(700, 330); p.wait_for_timeout(500); ok('napautus tuo säätimet', p.evaluate("getComputedStyle($('#desk')).opacity"), '1')
    p.evaluate('nextTurn()'); p.wait_for_timeout(900); ok('karaokevideo täyttää ruudun', p.evaluate("(() => { const r = $('#screen').getBoundingClientRect(); return [S.song.videoId, S.mode, Math.round(r.height), r.width > 600]; })()"), ['AAAAAAAAAA3', 'video', 390, True]); ok('ja säätimet mahtuvat viereen', p.evaluate("(() => { const d = $('#desk').getBoundingClientRect(), v = $('#screen').getBoundingClientRect(); return d.left >= v.right - 1 && d.right <= innerWidth + 1 && d.bottom <= innerHeight + 1; })()")); p.screenshot(path=str(KUVAT / ('%s-video.png' % ENGINE))); p.set_viewport_size(size)

    # kaikki säilyy, kun sivu avataan uudelleen
    p.wait_for_timeout(700); p.reload(); until(p, 'S.song'); ok('kirjasto ja lava säilyvät', p.evaluate('[Library.songs.size, S.song.videoId, S.view]'), [3, 'AAAAAAAAAA3', 'ready']); ok('sanat säilyvät ilman uutta hakua', [p.evaluate("Library.byVideo('AAAAAAAAAA1').lyrics.synced.length"), len([c for c in apu.calls if c[0] == 'lrclib' and 'Laiturivalssi' in str(c)]) <= 3], [13, True])
    ok('sivulla ei ole virheitä', p.errors, []); ctx.close()

    # sanaton kappale, tekstitys ja sanojen lisääminen
    ctx, p = fresh(b, phone); add(p, 'AAAAAAAAAA4'); ok('sanattomaan tarjotaan tekstitystä', until(p, "S.mode === 'video' && looked.has(S.song.id)")); ok('nimi videosta', p.evaluate('[S.song.artist, S.song.title]'), ['Tuntematon', 'Sanaton kappale']); p.click('.vale'); ok('ilman tekstitystä kerrotaan', until(p, "S.noCaptions === S.song.id", 9)); ok('lisää sanat', p.is_visible('#card >> text=Lisää sanat')); p.click('#card >> text=Lisää sanat'); p.wait_for_timeout(400); ok('video näkyy sanoja vaihtaessa', p.is_visible('#screen')); p.fill('#sheet textarea', 'Oma eka rivi\nOma toka rivi\nOma kolmas\nOma neljäs'); p.click('#sheet >> text=Tallenna sanat'); p.wait_for_timeout(300); ok('omat sanat käyttöön', p.evaluate('[S.song.lyrics.origin, S.lines.length, S.tab]'), ['paste', 4, 'stage'])
    p.click('#goSongs'); p.click('#library .pick'); p.click('#library >> text=Sanat ja tiedot'); p.fill('#sheet input >> nth=0', 'Laiturivalssi'); p.fill('#sheet input >> nth=1', 'Koe-Eero'); p.click('#sheet >> text=Hae sanat'); p.wait_for_selector('.result'); ok('hakutulokset', p.locator('.result').count(), 2); ok('paras ensin', 'Laiturivalssi' in p.inner_text('.result >> nth=0') and 'Ajastettu' in p.inner_text('.result >> nth=0')); p.click('.result >> nth=0'); p.wait_for_timeout(300); ok('valitut sanat', p.evaluate('[S.song.lyrics.source, S.mode, S.song.title]'), ['LRCLIB', 'synced', 'Laiturivalssi'])
    add(p, 'AAAAAAAAAA5'); ok('vapaa teksti Wikiaineistosta', until(p, "Library.byVideo('AAAAAAAAAA5').lyrics.source === 'Wikiaineisto'", 12)); ok('ei virheitä', p.errors, []); ctx.close()

    # puuttuvat sanat: mistä haettiin, sivut muualla, kopioidut sanat
    ctx, p = fresh(b, phone); add(p, 'AAAAAAAAAA9'); until(p, "looked.has(S.song.id)"); p.wait_for_timeout(300); ok('kerrotaan, mistä haettiin', p.inner_text('#card .hint'), 'Sanoja ei löytynyt. Haettu: Unison, LRCLIB, Wikiaineisto. Tilalla näkyy YouTuben tekstitys, jos videossa on sellainen.'); p.click('#card >> text=Lisää sanat'); p.wait_for_selector('#sheet >> text=Genius'); ok('Genius oikealla nimellä', p.get_attribute('#sheet a >> text=Genius', 'href'), 'https://genius.com/search?q=Pihab%C3%A4ndi%20Kellarin%20kaiku'); ok('sivu mahtuu', p.evaluate('document.documentElement.scrollWidth <= innerWidth')); p.wait_for_timeout(500); p.screenshot(path=str(KUVAT / ('%s-sanat.png' % ENGINE)))
    if ENGINE == 'chromium':
        ctx.grant_permissions(['clipboard-read', 'clipboard-write']); p.evaluate("navigator.clipboard.writeText('https://koe.example')"); p.click('#sheet >> text=Liitä kopioidut sanat'); p.wait_for_timeout(300); ok('muu kuin sanat ei kelpaa', p.inner_text('#toast'), 'Leikepöydällä ei ole sanoja. Kopioi ne ensin sivulta.')
        p.evaluate("navigator.clipboard.writeText('Sign Up\\nKellarin kaiku Lyrics\\n[Verse 1]\\nEka\\nToka\\nKolmas\\nNeljäs\\n3Embed\\nHow to Format Lyrics:\\nohje')"); p.click('#sheet >> text=Liitä kopioidut sanat'); ok('kopioidut sanat yhdellä napautuksella', until(p, "S.song.lyrics.origin === 'paste'")); ok('koko sivusta vain sanat', p.evaluate('S.song.lyrics.plain'), ['Eka', 'Toka', 'Kolmas', 'Neljäs'])
        p.evaluate("openSong(S.song)"); p.wait_for_timeout(300); p.evaluate("navigator.clipboard.writeText('Ohita navigointi\\nLitteraatti\\n0.020 sekuntiaLyhty palaa rannalla\\n0.090 sekuntia[Musiikkia]\\n0.120 sekuntiaVesi nousee kivelle\\n1.051 sekuntiKuka sinne kulki\\n1.121 sekuntiOvi jäi raolleen\\nLaiturivalssi\\n186 tilaajaa\\n5.43\\nToinen video')"); p.click('#sheet >> text=Liitä kopioidut sanat'); ok('YouTuben transkriptio ajastettuna', until(p, "S.song.lyrics.synced") and p.evaluate('S.song.lyrics.synced'), [[2, 'Lyhty palaa rannalla'], [9, ''], [12, 'Vesi nousee kivelle'], [65, 'Kuka sinne kulki'], [72, 'Ovi jäi raolleen']])
    else: p.fill('#sheet textarea', 'Eka\nToka\nKolmas\nNeljäs'); p.click('#sheet >> text=Tallenna sanat'); until(p, "S.song.lyrics.origin === 'paste'")

    # Unison tuntee videon, ja sen lähettäjä mainitaan
    add(p, 'AAAAAAAAAA7'); p.click('#goSongs'); ok('sanat videon perusteella', until(p, "Library.byVideo('AAAAAAAAAA7').lyrics.source === 'Unison'")); ok('muilta ei kysytty', [c for c in apu.calls if c[0] == 'lrclib' and 'Yhteisön' in str(c)], []); p.evaluate("goOnStage({ id: 'x', song: Library.byVideo('AAAAAAAAAA7').id, singer: '' }); go('stage')"); p.wait_for_timeout(500); ok('maininta kortissa', p.inner_text('#card .hint'), 'Sanat on ajastettu valmiiksi. Lyrics from Unison, lähettänyt Lähettäjä & Co.'); ok('maininnan linkit', p.eval_on_selector_all('#card .hint a', 'n => n.map((x) => x.href)'), ['https://unison.betterlyrics.org/song/AAAAAAAAAA7', 'https://unison.betterlyrics.org/curator/abc123'])
    p.click('.vale'); until(p, 'S.playing'); p.evaluate('__yt.seekTo(24)'); p.wait_for_timeout(900); ok('sanat oikein', p.evaluate('S.lines.map(([at, t]) => t)'), ['Yhdessä testataan (testataan)', 'Lyhtyjä & laitureita', '', 'Kolmas rivi', 'Viimeinen rivi']); ok('maininta sanojen lopussa', p.evaluate("(() => { const c = $('#words .credit'), r = c.getBoundingClientRect(), w = $('#words').getBoundingClientRect(); return [c.textContent, r.top > w.top && r.top < w.bottom]; })()"), ['Lyrics from Unison, lähettänyt Lähettäjä & Co', True]); p.screenshot(path=str(KUVAT / ('%s-maininta.png' % ENGINE)))

    # avaimet: videon kuvaus ja Gemini
    p.click('#goSongs'); p.click('#moreButton'); key = lambda name, value: (p.fill('#sheet input[aria-label=%s]' % name, value), p.press('#sheet input[aria-label=%s]' % name, 'Enter'), p.wait_for_timeout(500))
    key('YouTube-avain', 'lyhyt'); ok('liian lyhyt avain', p.inner_text('#toast'), 'Tämä ei näytä avaimelta. Kopioi avain kokonaan.'); key('YouTube-avain', 'pois-paalta-avain-joka-on-pitka'); ok('rajapinta ei päällä', 'YouTube Data API v3 ei ole sille päällä' in p.inner_text('#toast')); key('YouTube-avain', 'AIzaKoeavainJokaKelpaa_123'); ok('YouTube-avain käytössä', [p.inner_text('#sheet [data-place=youtube]').split('\n')[0], p.evaluate("remember.get('key')")], ['Käytössä', 'AIzaKoeavainJokaKelpaa_123'])
    add(p, 'AAAAAAAAAA8'); ok('sanat videon kuvauksesta', until(p, "Library.byVideo('AAAAAAAAAA8').lyrics.source === 'Videon kuvaus'")); ok('kuvauksesta vain sanat', p.evaluate("Library.byVideo('AAAAAAAAAA8').lyrics.plain"), LINES); ok('kuvauksen sanoja ei viedä tiedostoon', p.evaluate("JSON.parse(Library.pack()).songs.find((s) => s.videoId === 'AAAAAAAAAA8').lyrics.origin"), 'none')
    p.evaluate("(async () => { const s = Library.byVideo('AAAAAAAAAA8'); s.lyrics.fetched -= 31 * 86400000; await Library.save(s); await Library.forgetOld(); })()"); p.wait_for_timeout(300); ok('vanhentunut kuvaus poistuu', p.evaluate("[Library.byVideo('AAAAAAAAAA8').lyrics.origin, Library.byVideo('AAAAAAAAAA7').lyrics.source]"), ['none', 'Unison'])
    p.click('#goSongs'); p.click('#moreButton'); key('Gemini-avain', 'vaara-avain-joka-on-pitka'); ok('väärä Gemini-avain', p.inner_text('#toast'), 'Google ei hyväksynyt avainta. Kopioi se uudelleen Google AI Studiosta.'); ok('väärä avain ei tallennu', p.evaluate("remember.get('gemini', '')"), ''); key('Gemini-avain', 'AQ.koeavain-joka-kelpaa-123'); ok('Gemini käytössä', p.inner_text('#sheet [data-place=gemini]').split('\n')[0], 'Käytössä'); p.locator('#sheet [data-place=gemini]').scroll_into_view_if_needed(); p.screenshot(path=str(KUVAT / ('%s-avaimet.png' % ENGINE)))
    p.evaluate('(() => { const real = writeLyrics; window.writeLyrics = async (...a) => { await pauseFor(1200); return real(...a); }; })()'); add(p, 'AAAAAAAAAA4'); ok('Gemini aloittaa itse', until(p, 'S.writing.size === 1', 12)); p.click('#goSongs'); ok('tila kirjastossa', 'Sanat tulossa' in p.inner_text('#library')); ok('laulu jatkuu', p.evaluate('S.playing')); ok('Gemini kirjoitti sanat jonossa', until(p, "Library.byVideo('AAAAAAAAAA4').lyrics.origin === 'gemini'", 12)); sent = [c for c in apu.calls if 'generateContent' in str(c[1])][-1]; body = json.loads(sent[3]); ok('pyyntö on oikea', [sent[1], sent[2], body['contents'][0]['parts'][0]['fileData']['fileUri'], sorted(body['generationConfig'])], ['/v1beta/models/gemini-flash-latest:generateContent', 'AQ.koeavain-joka-kelpaa-123', 'https://www.youtube.com/watch?v=AAAAAAAAAA4', ['mediaResolution', 'responseMimeType', 'responseSchema', 'thinkingConfig']])
    p.evaluate("goOnStage({ id: 'y', song: Library.byVideo('AAAAAAAAAA4').id, singer: '' }); go('stage')"); p.wait_for_timeout(500); ok('Geminin sanoista varoitetaan', [p.inner_text('#card .hint'), p.evaluate('S.mode'), p.evaluate('S.lines.length')], ['Sanat kirjoitti Gemini kuulemansa perusteella, joten niissä voi olla virheitä.', 'synced', 12])
    MODE['gemini'] = 'suoja'; p.click('#card >> text=Vaihda sanat'); p.click('#sheet >> text=Pyydä Geminiltä'); ok('esto kerrotaan', until(p, "S.refused.size === 1")); p.wait_for_timeout(200); ok('syy näkyy ja sanat säilyvät', [p.inner_text('#toast'), p.evaluate('S.song.lyrics.origin')], ['Google ei anna tämän kappaleen sanoja, koska se pitää niitä suojattuina.', 'gemini']); MODE['gemini'] = 'maara'; p.click('#card >> text=Vaihda sanat'); p.click('#sheet >> text=Pyydä Geminiltä'); ok('määrä täynnä', until(p, "document.querySelector('#toast').textContent.startsWith('Geminin ilmainen määrä')")); MODE['gemini'] = 'ok'
    ok('puuttuvista sanoista ei virheitä', p.errors, []); ctx.close()

    # viat
    ctx, p = fresh(b, phone); add(p, 'XXXXXXXXXXX'); ok('olematon video', 'Videota ei löytynyt' in p.inner_text('#toast')); add(p, 'YYYYYYYYYYY'); ok('estetty video', 'ei salli soittamista' in p.inner_text('#toast')); ok('kirjasto pysyi tyhjänä', p.evaluate('Library.songs.size'), 0)
    p.evaluate("window.__broken = { AAAAAAAAAA2: 150 }"); add(p, 'AAAAAAAAAA1'); p.click('.vale'); until(p, 'player.trusted', 5); add(p, 'AAAAAAAAAA2'); add(p, 'AAAAAAAAAA3'); p.evaluate("remember.set('gap', 0)"); p.evaluate('__yt.seekTo(59.7)'); ok('soimaton kappale ohitetaan', until(p, "S.song.videoId === 'AAAAAAAAAA3' && S.playing", 14)); ok('ei virheitä vioista', p.errors, []); ctx.close()

    # haku YouTubessa ja jaettu linkki
    ctx, p = fresh(b, phone)
    with ctx.expect_page() as t: p.fill('#wish', 'kesäyö'); p.click('#adderButton')
    ok('haku avaa YouTuben', t.value.url.startswith('https://m.youtube.com/results?search_query=kes%C3%A4y%C3%B6')); t.value.close(); p.bring_to_front(); ok('paluuohje', 'Kopioi linkki' in p.inner_text('#found') and p.is_visible('#found >> text=Liitä linkki'))
    if ENGINE == 'chromium':
        ctx.grant_permissions(['clipboard-read', 'clipboard-write']); p.evaluate("navigator.clipboard.writeText('Katso tämä https://youtu.be/AAAAAAAAAA1?si=1')"); p.click('#found >> text=Liitä linkki'); ok('linkki leikepöydältä', until(p, "S.song && S.song.title === 'Laiturivalssi'")); ok('ohje poistui', p.inner_text('#found'), '')
    p.goto(BASE + '?nimi=x&jaettu=' + 'https%3A%2F%2Fyoutu.be%2FAAAAAAAAAA2%3Fsi%3D1'); ok('jaettu linkki lisää kappaleen', until(p, "Boolean(Library.byVideo('AAAAAAAAAA2'))")); ok('osoite siistitään', p.evaluate('location.search'), '')
    ctx.route(re.compile(r'https://www\.googleapis\.com/youtube/v3/search'), lambda r: r.fulfill(json={'items': [{'id': {'videoId': 'AAAAAAAAAA3'}, 'snippet': {'title': 'Koe-Eero - Laiturivalssi (Karaoke &amp; sanat)', 'channelTitle': 'Karaoke Koe', 'thumbnails': {'medium': {'url': 'icons/192.png'}}}}]}, headers={'Access-Control-Allow-Origin': '*'}))
    p.click('#goSongs'); p.click('#moreButton'); p.fill('#sheet input[aria-label=YouTube-avain]', 'AIzaKoeavainJokaKelpaa_123'); p.press('#sheet input[aria-label=YouTube-avain]', 'Enter'); p.wait_for_selector('#sheet >> text=Käytössä'); p.click('#sheet >> text=Valmis'); p.click('#goSongs'); p.fill('#wish', 'laiturivalssi karaoke'); p.click('#adderButton'); p.wait_for_selector('.hit'); ok('haku sovelluksessa', p.inner_text('.hit .title'), 'Koe-Eero - Laiturivalssi (Karaoke & sanat)'); p.click('.hit'); ok('tuloksesta kirjastoon', until(p, "Boolean(Library.byVideo('AAAAAAAAAA3'))"))

    # kirjaston vienti ja tuonti, poisto, kyltti ja ohjeet
    pack = p.evaluate('Library.pack()'); size = p.evaluate('Library.songs.size'); ctx2, q = fresh(b, phone); ok('kirjasto toiseen puhelimeen', q.evaluate('(t) => Library.unpack(t)', pack), size); ok('väärä tiedosto', q.evaluate("Library.unpack('{}').then(() => '', (e) => e.message)"), 'Tiedosto ei ole Juhon karaoken kirjasto.'); ok('vahingollinen teksti pysyy tekstinä', q.evaluate("(async () => { await Library.unpack(JSON.stringify({ app: 'juhon-karaoke', songs: [{ videoId: 'BBBBBBBBBBB', title: '<img src=x onerror=alert(1)>', lyrics: { origin: 'paste', plain: ['<b>x</b>'] } }] })); drawLists(); return document.querySelectorAll('#library img, #library b').length; })()"), 0); ctx2.close()
    p.click('#goSongs'); p.click('#library .pick >> nth=0'); p.click('#library >> text=Poista'); p.click('#library >> text=Poista pysyvästi'); p.wait_for_timeout(300); ok('poisto', p.evaluate('Library.songs.size'), size - 1)
    for _ in range(7): p.click('#wordmark', delay=10)
    ok('tekijän kyltti', p.inner_text('.sign'), 'Tämän sovelluksen vibekoodasi Juho, ei Henkka'); p.click('.sign'); p.click('#tvButton'); ok('televisio-ohje', ('Näytön peilaus' if ENGINE == 'webkit' else 'Suoratoisto') in p.inner_text('#sheet')); ok('lopussa ei virheitä', p.errors, []); ctx.close()

    # taustaskripti: jaettu linkki ei katkaise laulua, ja sivu aukeaa ilman verkkoa
    ctx, p = fresh(b, phone, service_workers='allow'); ok('taustaskripti käytössä', until(p, 'navigator.serviceWorker.controller && navigator.serviceWorker.controller.state === "activated"', 9)); p.evaluate('window.sama = true')
    if ENGINE == 'chromium': # iPhonessa ei ole jakovalikon kautta tulevia linkkejä, eikä testin YouTube-jäljitelmä toimi WebKitissä taustaskriptin kanssa
        add(p, 'AAAAAAAAAA1'); p.click('.vale'); until(p, 'S.playing')
        try: p.evaluate("location.href = './?jaettu=' + encodeURIComponent('https://youtu.be/AAAAAAAAAA2')")
        except Exception: pass
        ok('jaettu linkki jonoon kesken laulun', until(p, "window.sama && S.playing && S.party.queue.length === 1", 6)); p.wait_for_timeout(700)
    p.wait_for_timeout(800); ctx.set_offline(True)
    try: p.reload(wait_until='commit')
    except Exception as error: print('      lataus:', str(error)[:120])
    ok('sivu aukeaa ilman verkkoa', until(p, "typeof S === 'object' && Library.db && !window.sama", 9)); ctx.close()

    # eri kokoiset näytöt: mikään ei mene yli eikä video jää liian pieneksi
    for w, h in ((320, 568), (360, 640), (412, 915), (568, 320), (667, 375), (932, 430), (820, 1180), (1280, 720), (1920, 1080)):
        ctx, p = fresh(b, {**phone, 'viewport': {'width': w, 'height': h}}); add(p, 'AAAAAAAAAA1'); p.click('.vale'); p.wait_for_timeout(500); fits = p.evaluate("(() => { const v = $('#screen').getBoundingClientRect(), d = $('#desk').getBoundingClientRect(), s = $('.stage').getBoundingClientRect(); return [document.documentElement.scrollWidth <= innerWidth, document.documentElement.scrollHeight <= innerHeight, v.width >= 200 && v.height >= 200, d.bottom <= innerHeight + 1 && d.right <= innerWidth + 1, s.height > 90, [...document.querySelectorAll('.transport > :not([hidden]), .tabs button')].every((n) => { const r = n.getBoundingClientRect(); return r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; })]; })()"); ok('näyttö %d×%d' % (w, h), fits, [True] * 6)
        if not all(fits): print('      yli:', p.evaluate("[...document.querySelectorAll('body *')].filter((n) => n.getClientRects().length && n.getBoundingClientRect().right > innerWidth + .5).map((n) => (n.id || n.getAttribute('class') || n.tagName) + ' ' + Math.round(n.getBoundingClientRect().right)).slice(0, 8)"))
        ctx.close()
    b.close()
done()
