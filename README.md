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

Zwei Entscheidungen, die man leicht zurückbaut und dann bereut:

- **Quadrate werden reihum vergeben, nicht zufällig.** Bei Zufall hätte in
  einer 40-Sekunden-Runde regelmäßig jemand deutlich weniger Quadrate als die
  anderen und verlöre, ohne etwas falsch gemacht zu haben.
- **Der Ablaufbalken ist eine CSS-Animation**, die beim Erscheinen einmal
  gesetzt wird. Die Restzeit steht in der Nachricht selbst (`endet` minus
  `jetzt` der Serveruhr) – dafür braucht es keinen Uhrenabgleich und keine
  Schleife im Client.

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

Betrieb: `systemctl status cubes`, Port 8071, Apache-Regel in
`/etc/apache2/conf-available/cubes.conf`.
