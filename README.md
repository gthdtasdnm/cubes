# Cubes

Ein Raster aus Quadraten, jeder Spieler eine eigene Farbe. Alle sehen dasselbe
Feld – antippen darf jeder **nur seine eigenen** Quadrate.

Läuft unter <https://inf-zeus.de/cubes/>, 2 bis 6 Leute, jeder mit eigenem
Gerät. Kein Download, kein Account: Raum aufmachen, Code weitergeben.

## Die drei Runden

| # | Art | Was zu tun ist |
|---|---|---|
| 1 | **Antippen** | Quadrate erscheinen und verschwinden von selbst wieder. Wer seine rechtzeitig trifft, bekommt den Punkt. |
| 2 | **Mehrfach** | Jedes Quadrat braucht zwei bis vier Treffer. Die Restzahl steht drin. Punkte gibt es erst beim letzten – ein halb abgeräumtes zählt nicht. |
| 3 | **Plus und Minus** | Die Quadrate tragen Werte, positive wie negative. Gesucht sind die positiven; die negativen gehen auch von allein weg. |

Das Raster ist dabei **immer voll**: jede Zelle, die frei wird, ist sofort
wieder besetzt. Es soll wimmeln, und ungefähr die Hälfte gehört den anderen –
seine eigenen zu finden ist die halbe Aufgabe.

Voreingestellt sind drei Runden à 40 Sekunden. Der Host kann auf 20 oder 60
Sekunden stellen und die drei Arten zweimal durchlaufen lassen.

## Die eine Regel, die auf dem Server steht

**Niemand kann für jemand anderen tippen.** Der Client zeigt fremde Quadrate
blass und ohne Zeiger, aber entschieden wird es in `server.js`:

```js
if (feld.besitzer !== player.id) break;
```

Ohne diese Zeile wäre Runde 3 kein Spiel mehr, sondern ein Wettrennen darum,
wer den anderen schneller über dessen Minusfelder ruiniert – ein selbstgebauter
Client müsste dafür nur eine fremde Feld-Id schicken. `probe.js` greift genau
das an: zwei Clients hämmern fünfmal auf das Minusfeld eines dritten und der
Punktestand darf sich nicht rühren.

## Aufbau

```
server.js          Runden, Takt, Treffer          (~500 Zeilen)
runden.js          die drei Rundenarten + Farben – die einzigen Zahlen
probe.js           spielt eine Partie mit drei echten Verbindungen durch
public/            index.html, style.css, app.js
bremse.js  raum.js  statisch.js   ← Kopien aus /var/www/html/gemeinsam/,
                                    nicht hier ändern
```

Anders als die übrigen Spiele hat Cubes eine **Uhr**: `tick()` läuft alle 60 ms
und lässt Quadrate ablaufen, setzt neue und beendet die Runde. Die Runde wartet
auf niemanden.

Vier Entscheidungen, die man leicht zurückbaut und dann bereut:

- **Quadrate werden reihum vergeben, nicht zufällig.** Bei Zufall hätte in
  einer 40-Sekunden-Runde regelmäßig jemand deutlich weniger Quadrate als die
  anderen und verlöre, ohne etwas falsch gemacht zu haben.
- **Der Ablaufbalken ist eine CSS-Animation**, die beim Erscheinen einmal
  gesetzt wird. Die Restzeit misst der Server und schickt sie als `ms` mit –
  dafür braucht es keinen Uhrenabgleich und keine Schleife im Client.
- **Minusfelder sehen aus wie Plusfelder.** Sie hatten einmal eine Schraffur;
  die nimmt der Runde ihren Sinn, weil man dann nicht mehr danebengreifen
  kann. Der Unterschied ist allein die Zahl mit ihrem Vorzeichen – und die ist
  lesbar, egal wie jemand Farben sieht.
- **Die Beschriftung hängt an der Rundenart, nicht am Wert.** Die Regel war
  einmal „Wert 1 zeigt keine Zahl" (richtig für Runde 1) und damit stand ein
  `+1` in Runde 3 ohne Zahl im Raster. `pruefe-cubes.mjs` prüft seitdem jedes
  Quadrat im echten Browser nach.

## Warum die Feldnachricht so knapp ist

Sie geht bis zu sechzehnmal in der Sekunde an jeden im Raum und enthält seit
dem vollen Raster 25 Quadrate statt einer Handvoll. Gemessen waren das erst
**148 KB/s je Spieler** – auf Mobilfunk neun Megabyte in der Minute. Nach vier
Änderungen sind es **11,8 KB/s**:

| Was | Warum |
|---|---|
| Treffer lösen keinen Sofortversand mehr aus | vier Hämmernde erzeugten 44 Rundrufe/s statt 16 |
| Besitzer als Platznummer statt UUID | 25 × 36 Zeichen waren allein 900 Byte |
| `ms` statt Zeitstempel | vier Ziffern statt dreizehn |
| Vorgabewerte weglassen | `bedarf` ist außer in Runde 2 immer 1, `minus` außer in Runde 3 immer falsch |

Die Vorgaben stehen im Client in **einer** Funktion (`feldAus`), damit beide
Seiten dieselbe Abmachung meinen; `probe.js` schreibt sie genauso aus und
prüft das nebenbei mit.

## Entwickeln

```bash
DENO_DIR=/tmp/deno-check deno check server.js runden.js probe.js public/app.js
DENO_DIR=/tmp/deno-check PORT=8171 HOST=127.0.0.1 deno task dev

# in einer zweiten Sitzung
WS_URL=ws://127.0.0.1:8171/ws deno task probe
# oder gegen die Live-Fassung
WS_URL=wss://inf-zeus.de/cubes/ws deno task probe
```

Die Probe braucht gut eine Minute. Der längere Teil am Ende ist Absicht: sie
spielt eine Runde, in der **nichts gedrückt wird**, um nachzuweisen, dass die
Runde von der Uhr beendet wird und die nächste von allein startet. Alle anderen
Runden kürzt sie über den Host-Knopf ab.

Dazu der Browserlauf – er prüft, was die serverseitige Probe nicht sehen kann:

```bash
cd /root/werkzeug-screenshots && node pruefe-cubes.mjs
```

Betrieb: `systemctl status cubes`, Port 8071, Apache-Regel in
`/etc/apache2/conf-available/cubes.conf`.
