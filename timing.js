'use strict';
/* Sanojen ajoitus. Kohta (mark) on hetki, jolloin laulaja on osoittanut laulettavan rivin: [rivi, sekunti].
   Yksi kohta siirtää sanat oikeaan paikkaan, useampi opettaa myös tahdin. */

const Timing = {
  /** Valmiiksi ajastetut rivit. Kohdat kertovat, paljonko tämä video poikkeaa sanojen omasta ajoituksesta. */
  shift(lines, marks) {
    if (!marks.length) return lines;
    const moves = marks.map(([row, at]) => at - lines[row][0]);
    let floor = -Infinity;
    return lines.map(([time, text], i) => {
      const next = marks.findIndex(([row]) => row > i);
      let move = next < 0 ? moves[moves.length - 1] : moves[Math.max(0, next - 1)];
      if (next > 0) {
        const from = marks[next - 1][0], to = marks[next][0], change = moves[next] - moves[next - 1];
        if (Math.abs(change) <= 3) move += (change * (time - lines[from][0])) / Math.max(0.1, lines[to][0] - lines[from][0]);
        else if (i >= this.longestBreak(lines, from, to)) move = moves[next];
      }
      const latest = next < 0 ? Infinity : marks[next][1]; // seuraava osoitettu rivi pitää paikkansa
      floor = Math.max(floor, Math.min(time + move, latest));
      return [floor, text];
    });
  },

  /** Videossa on joskus ylimääräinen jakso. Se on todennäköisimmin siellä, missä laulussa on pisin tauko. */
  longestBreak(lines, from, to) {
    let best = to, most = -1;
    for (let i = from + 1; i <= to; i++) {
      const gap = lines[i][0] - lines[i - 1][0];
      if (gap > most) { most = gap; best = i; }
    }
    return best;
  },

  /** Ajastamattomat rivit. Pitkä rivi saa enemmän aikaa kuin lyhyt. Ilman kohtia sanat jaetaan tasan välille from–to. */
  spread(texts, from, to, length, marks) {
    const at = [0];
    texts.forEach((text, i) => at.push(at[i] + (text ? 1 + Math.min(text.length, 60) / 40 : 0.9)));
    const all = at[texts.length], usual = (to - from) / all;
    if (!marks.length) return texts.map((text, i) => [from + at[i] * usual, text]);
    const [first, start] = marks[0], [last, end] = marks[marks.length - 1], left = all - at[last];
    // Tahti lasketaan kohdista vasta, kun niiden väli on tarpeeksi pitkä.
    const learned = last - first >= 3 && end - start >= 8 ? (end - start) / (at[last] - at[first]) : 0;
    const before = learned || usual;
    let after = learned || (texts.slice(0, first).some(Boolean) ? usual : Math.max(usual * 0.6, (to - end) / left));
    const room = (length - 3 - end) / left;
    if (room > 0.4) after = Math.min(after, room);
    return texts.map((text, i) => {
      if (i <= first) return [start - (at[first] - at[i]) * before, text];
      if (i >= last) return [end + (at[i] - at[last]) * after, text];
      const next = marks.findIndex(([row]) => row > i), [a, from2] = marks[next - 1], [b, to2] = marks[next];
      return [from2 + ((to2 - from2) * (at[i] - at[a])) / (at[b] - at[a]), text];
    });
  },

  /** Lisää kohdan. Vanhat kohdat, jotka eivät voi pitää paikkaansa sen kanssa, poistuvat: laulaja korjasi ne. */
  mark(marks, row, time) {
    const fits = (r, t) => (r < row ? time - t >= 0.35 * (row - r) : r > row && t - time >= 0.35 * (r - row));
    return [...marks.filter(([r, t]) => fits(r, t)), [row, Math.round(time * 100) / 100]].sort((a, b) => a[0] - b[0]);
  },

  /** Onko suurin osa riveistä osoitettu. Silloin rivi näytetään tarkasti eikä rullaten. */
  exact(texts, marks) { return marks.length >= 4 && marks.length >= 0.6 * texts.filter(Boolean).length; },
};
