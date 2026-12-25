# karaoke
Lightweight karaoke software that allows integrated search and fetched lyrics. Songs will be fetched from youtube.com, lyrics from several sources. If no sources for lyrics exist, lyrics will be automatically generated. Lyrics are cached locally.

## Juhon karaoke puhelimessa

Karaoke, joka toimii puhelimen selaimessa. Mitään ei tarvitse asentaa, ei puhelimeen eikä televisioon.

**Osoite:** https://raivaussahajaba.github.io/karaoke/

### Näin laulat

1. Avaa osoite puhelimella. Kirjoita kappaleen nimi tai liitä YouTube-linkki.
2. Napauta videota. Sanat lähtevät itsestään.
3. Jos sanat ovat väärässä kohdassa, napauta riviä, jota lauletaan. Kohta jää muistiin.
4. Lisää seuraavat kappaleet jonoon. Ne alkavat itsestään lyhyen väliajan jälkeen.

### Kuva televisioon

Puhelin jakaa näyttönsä televisioon. Paina sovelluksessa **TV**, niin näet ohjeet omalle puhelimellesi. Kun puhelin on vaakasuorassa, sanat ja video täyttävät ruudun ja säätimet väistyvät laulun ajaksi.

- **Android:** Google Cast tai näytön jakaminen, Samsungissa Smart View.
- **iPhone:** AirPlay, eli ohjauskeskuksen Näytön peilaus.
- **Kaikki:** HDMI-sovitin, jos puhelin tukee sitä.

### Kappaleiden haku

Haku avaa YouTuben. Kopioi sieltä linkki (Jaa, Kopioi linkki) ja palaa sovellukseen. Androidissa voit myös asentaa sovelluksen ja jakaa kappaleen sinne suoraan YouTuben Jaa-valikosta. Laulu ei katkea.

Jos haluat hakutulokset suoraan sovellukseen, tarvitset Googlen ilmaisen YouTube-avaimen (YouTube Data API v3). Saman avaimen kanssa sovellus etsii sanoja myös videon kuvauksesta.

### Sanat

Sanat haetaan itsestään: Unison, LRCLIB, videon kuvaus ja Wikiaineisto. Jos niitä ei löydy, on kaksi tapaa:

- **Kopioi ne muualta.** Paina *Lisää sanat*, avaa Genius tai Google, kopioi sanat, palaa sovellukseen ja paina *Liitä kopioidut sanat*. Jos kopioit YouTuben transkription, myös ajat tulevat mukana.
- **Anna Geminin kirjoittaa ne.** Googlen Gemini kuuntelee YouTube-videon ja kirjoittaa sanat aikoineen. Niissä voi olla virheitä. Tarvitset oman ilmaisen avaimen [Google AI Studiosta](https://aistudio.google.com/apikey).

Avaimet liitetään sovelluksen asetuksiin, ja ne tallentuvat vain omaan puhelimeen. Avain on henkilökohtainen, joten älä laita sitä tähän repoon.

### Mihin tiedot tallentuvat

Kappaleet, sanat ja jono ovat vain omassa puhelimessasi. Kirjaston voi viedä tiedostona toiseen puhelimeen sovelluksen asetuksista.

Sovellus ei lataa eikä tallenna YouTuben ääntä tai kuvaa, vaan näyttää videon YouTuben omassa soittimessa. Haetut sanat ovat tekijöidensä omaisuutta ja tarkoitettu omaan käyttöön.

## Tiedostot

Sivu on pelkkiä tiedostoja ilman kokoamista: kun muutat tiedostoa GitHubissa, muutos näkyy sivulla parissa minuutissa.

| Tiedosto | Tehtävä |
| --- | --- |
| `index.html`, `style.css` | Sivun rakenne ja ulkoasu |
| `app.js` | Lava, jono, kappaleet ja asetukset |
| `lyrics.js` | Sanojen haku ja videon nimen siistiminen |
| `timing.js` | Sanojen ajoitus |
| `player.js` | YouTuben soitin |
| `library.js` | Kirjasto puhelimen muistissa |
| `base.js` | Rullaavat sanat ja valoketju |
| `sw.js`, `manifest.webmanifest`, `icons` | Asennus puhelimeen, käyttö pätkivällä verkolla ja YouTubesta jaetut linkit |
| `testit` | Testit. GitHub ajaa ne aina, kun koodi muuttuu |

Testit omalla koneella: `pip install playwright`, `playwright install chromium webkit`, `python testit/sivu.py chromium`.

Fontit Sansita ja Sofia Sans Semi Condensed ovat SIL Open Font License 1.1 -lisenssillä: `fonts/OFL.txt`.
