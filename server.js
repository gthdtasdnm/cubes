// CUBES – Deno-Server: statische Dateien + WebSocket + Rundenlogik.
// Keine Abhaengigkeiten, kein Build-Schritt. `deno task dev` oder direkt:
//   deno run --allow-net --allow-read --allow-env --allow-sys server.js
//
// Raum, Host, Bereit, Karenzzeit und Bremse stehen in raum.js und statisch.js
// – Kopien aus /var/www/html/gemeinsam/, die `node werkzeug/verteilen.mjs`
// hierher schreibt. Hier steht nur, was dieses Spiel ausmacht.
//
// Der Unterschied zu den anderen Spielen: hier laeuft eine Uhr. Der Server
// setzt Quadrate, laesst sie ablaufen und zaehlt Treffer – die Runde wartet
// auf niemanden. Deshalb gibt es einen Takt (`tick`) statt eines Zustands, der
// sich nur bei Nachrichten aendert.
//
// Die Regel, an der das Spiel haengt: **jeder darf nur seine eigenen Quadrate
// antippen.** Der Client zeigt fremde gar nicht erst als Knopf, aber
// entschieden wird es hier unten – sonst tippt in Runde 3 jemand mit einem
// selbstgebauten Client auf deine Minusfelder.

import { ARTEN, artFuer, FARBEN, neuesFeld } from "./runden.js";
import { darfRaumOeffnen, raumVermerkt } from "./bremse.js";
import { cleanName, raumverwaltung, shuffle } from "./raum.js";
import { starte } from "./statisch.js";

const PORT = Number(Deno.env.get("PORT") ?? 8071);
const HOST = Deno.env.get("HOST") ?? "0.0.0.0";

const PUBLIC = new URL("./public/", import.meta.url);

// ---------------------------------------------------------------------------
// Spielkonstanten
// ---------------------------------------------------------------------------

// Sechs, weil es sechs unterscheidbare Farben gibt. Eine siebte, die neben
// Pink und Orange noch als eigene Farbe durchgeht, findet man nicht.
const MAX_PLAYERS = 6;
// Zu zweit funktioniert es: beide sehen dasselbe Feld und jagen nebeneinander.
const MIN_PLAYERS = 2;

const SPALTEN = 5;
const ZEILEN = 5;
const ZELLEN = SPALTEN * ZEILEN;

const DAUER_OPTIONEN = [20, 40, 60];       // Sekunden je Runde
const DURCHGAENGE_OPTIONEN = [1, 2];       // wie oft die drei Arten kommen

// Verschnaufen zwischen zwei Runden, mit Zwischenstand. Der Host kann
// durchdruecken, aber von allein geht es weiter – ein Tempospiel soll nicht
// darauf warten, dass jemand einen Knopf findet.
const PAUSE_MS = 4500;

// Der Takt der Runde. 60 ms ist fein genug, dass ein ablaufendes Quadrat nicht
// sichtbar zu lange stehen bleibt, und grob genug, dass ein Raum davon nichts
// merkt.
const TAKT_MS = 60;

// Hoechstens so viele Quadrate je Spieler gleichzeitig. Ohne die Grenze fuellt
// sich das Feld bei jemandem, der nicht mitkommt, bis nichts mehr nachwaechst.
const FELDER_JE_SPIELER = 2;

// ---------------------------------------------------------------------------
// Raeume
// ---------------------------------------------------------------------------

const {
  rooms, browsing,
  createRoom, clearTimers, anwesende,
  send, raw, broadcast,
  roomList, pushState, pushRoomList,
  makePlayer, attach, dropPlayer,
} = raumverwaltung({
  maxPlayers: MAX_PLAYERS,
  minPlayers: MIN_PLAYERS,
  einstellungen: { dauer: 40, durchgaenge: 1 },
  raumfelder: () => ({ tick: null }),
  spielerfelder: () => ({
    farbe: null,
    treffer: 0,
    verpasst: 0,
    rundePunkte: 0,
  }),
  listeneintrag: (room) => ({ dauer: room.settings.dauer }),

  zustandZusatz: (room) => ({
    spalten: SPALTEN,
    zeilen: ZEILEN,
    gesamtRunden: gesamtRunden(room),
    arten: ARTEN.map((a) => ({ key: a.key, titel: a.titel, kurz: a.kurz })),
    // Die Farbe gehoert zum Spieler, nicht zur Runde: man will schon im
    // Warteraum sehen, welche man abbekommen hat.
    farben: [...room.players.values()].map((p) => ({ id: p.id, farbe: p.farbe })),
  }),

  beimBeitritt: (room, player) => {
    if (player.farbe == null) player.farbe = freieFarbe(room);
    if (room.phase === "playing" && room.aktuell) {
      send(player, rundeNachricht(room));
      send(player, feldNachricht(room));
    }
  },

  // Wer weg ist, laesst keine toten Quadrate stehen – die wuerden Zellen
  // blockieren, die niemand mehr antippen kann.
  beimVerlassen: (room, player) => raeumeFelderVon(room, player.id),
  beimPlatzfrei: (room, id) => raeumeFelderVon(room, id),

  zurueckZurLobby: (room) => backToLobby(room),
});

function freieFarbe(room) {
  const belegt = new Set([...room.players.values()].map((p) => p.farbe));
  return FARBEN.find((f) => !belegt.has(f)) ?? FARBEN[0];
}

function gesamtRunden(room) {
  return ARTEN.length * room.settings.durchgaenge;
}

// ---------------------------------------------------------------------------
// Das Feld
// ---------------------------------------------------------------------------

function raeumeFelderVon(room, spielerId) {
  const cur = room.aktuell;
  if (!cur || cur.schritt !== "laeuft") return;
  for (const f of [...cur.felder.values()]) {
    if (f.besitzer === spielerId) entferne(cur, f);
  }
  pushFelder(room, true);
}

function entferne(cur, feld) {
  cur.felder.delete(feld.id);
  cur.belegt.delete(feld.zelle);
}

/**
 * Wer bekommt das naechste Quadrat? Reihum, nicht zufaellig.
 *
 * Bei Zufall haette in einer 40-Sekunden-Runde regelmaessig jemand deutlich
 * weniger Quadrate als die anderen und verlaere, ohne etwas falsch gemacht zu
 * haben. Die Reihe wird neu gemischt, sobald sich die Runde der Anwesenden
 * aendert – sonst bekommt ein Nachzuegler nie einen Zug.
 */
function naechsterBesitzer(cur, anwesend) {
  const ids = anwesend.map((p) => p.id);
  const passt = cur.reihe.length === ids.length &&
    cur.reihe.every((id) => ids.includes(id));
  if (!passt) {
    cur.reihe = shuffle(ids.slice());
    cur.zeiger = 0;
  }
  if (!cur.reihe.length) return null;
  const id = cur.reihe[cur.zeiger % cur.reihe.length];
  cur.zeiger = (cur.zeiger + 1) % cur.reihe.length;
  return id;
}

function spawn(room, anwesend) {
  const cur = room.aktuell;
  if (!cur) return false;
  const art = artFuer(cur.art);
  if (cur.felder.size >= Math.min(FELDER_JE_SPIELER * anwesend.length, ZELLEN)) {
    return false;
  }
  const frei = [];
  for (let z = 0; z < ZELLEN; z++) if (!cur.belegt.has(z)) frei.push(z);
  if (!frei.length) return false;

  const besitzer = naechsterBesitzer(cur, anwesend);
  if (!besitzer) return false;

  const { bedarf, wert, minus } = neuesFeld(art);
  const zelle = frei[Math.floor(Math.random() * frei.length)];
  const feld = {
    id: cur.naechsteId++,
    zelle,
    besitzer,
    bedarf,
    rest: bedarf,
    wert,
    minus,
    endet: Date.now() + art.lebenMs,
  };
  cur.felder.set(feld.id, feld);
  cur.belegt.add(zelle);
  return true;
}

// ---------------------------------------------------------------------------
// Der Takt
// ---------------------------------------------------------------------------

function stoppeTick(room) {
  if (room.tick != null) {
    clearInterval(room.tick);
    room.tick = null;
  }
}

function starteTick(room) {
  stoppeTick(room);
  room.tick = setInterval(() => {
    try {
      tick(room);
    } catch (err) {
      console.error("Fehler im Takt:", err);
      stoppeTick(room);
    }
  }, TAKT_MS);
}

function tick(room) {
  const cur = room.aktuell;
  if (!cur || cur.schritt !== "laeuft") return stoppeTick(room);

  const jetzt = Date.now();
  let geaendert = false;

  // Abgelaufene Quadrate. Ein verpasstes kostet nichts – es zaehlt nur mit,
  // damit am Ende dasteht, wie viele man hat liegen lassen.
  for (const f of [...cur.felder.values()]) {
    if (f.endet <= jetzt) {
      entferne(cur, f);
      if (!f.minus) {
        const p = room.players.get(f.besitzer);
        if (p) p.verpasst++;
      }
      geaendert = true;
    }
  }

  const anwesend = anwesende(room);
  if (anwesend.length) {
    const takt = artFuer(cur.art).taktMs / anwesend.length;
    // Nach einer Haenger-Pause nicht alles nachholen: sonst knallen zehn
    // Quadrate auf einmal ins Feld.
    if (cur.naechsterSpawn < jetzt - 1000) cur.naechsterSpawn = jetzt;
    while (cur.naechsterSpawn <= jetzt) {
      if (spawn(room, anwesend)) geaendert = true;
      cur.naechsterSpawn += takt;
    }
  }

  if (jetzt >= cur.endet) return rundeVorbei(room);
  if (geaendert || cur.dirty) pushFelder(room);
}

// ---------------------------------------------------------------------------
// Nachrichten ueber die Runde
// ---------------------------------------------------------------------------

/** Rahmen der Runde: welche Art, wie lange noch, welcher Zwischenstand. */
function rundeNachricht(room) {
  const cur = room.aktuell;
  const art = artFuer(cur.art);
  return {
    t: "runde",
    n: room.rundeNr,
    total: gesamtRunden(room),
    art: art.key,
    titel: art.titel,
    kurz: art.kurz,
    schritt: cur.schritt,
    endet: cur.endet,
    jetzt: Date.now(),
    stand: cur.stand,
  };
}

/**
 * Das Feld. Geht als Rundruf an alle: hier ist nichts geheim – dass man sieht,
 * wie die anderen ihre Quadrate wegraeumen, ist der halbe Reiz. Nur *antippen*
 * darf man sie nicht.
 *
 * `jetzt` ist die Serveruhr. Der Client rechnet daraus seinen Versatz aus und
 * laesst die Balken lokal ablaufen, statt auf die naechste Nachricht zu warten.
 */
function feldNachricht(room) {
  const cur = room.aktuell;
  return {
    t: "feld",
    jetzt: Date.now(),
    felder: [...cur.felder.values()].map((f) => ({
      id: f.id,
      z: f.zelle,
      b: f.besitzer,
      rest: f.rest,
      bedarf: f.bedarf,
      wert: f.wert,
      minus: f.minus,
      endet: f.endet,
    })),
    punkte: [...room.players.values()].map((p) => ({ id: p.id, punkte: p.punkte })),
  };
}

/**
 * Feldzustand verschicken, hoechstens alle 60 ms. Ein Treffer soll sofort zu
 * sehen sein, aber sechs Leute, die gleichzeitig haemmern, sollen den Raum
 * nicht mit Rundrufen fluten. Was in der Sperrzeit anfaellt, holt der naechste
 * Takt nach – deshalb `dirty`.
 */
function pushFelder(room, sofort = false) {
  const cur = room.aktuell;
  if (!cur) return;
  const jetzt = Date.now();
  if (!sofort && jetzt - cur.zuletztGesendet < TAKT_MS) {
    cur.dirty = true;
    return;
  }
  cur.dirty = false;
  cur.zuletztGesendet = jetzt;
  broadcast(room, feldNachricht(room));
}

function pushRunde(room) {
  if (!room.aktuell) return;
  broadcast(room, rundeNachricht(room));
  if (room.aktuell.schritt === "laeuft") pushFelder(room, true);
}

// ---------------------------------------------------------------------------
// Spielablauf
// ---------------------------------------------------------------------------

function startGame(room) {
  clearTimers(room);
  stoppeTick(room);
  room.phase = "playing";
  room.rundeNr = 0;
  for (const p of room.players.values()) {
    p.punkte = 0;
    p.treffer = 0;
    p.verpasst = 0;
    p.rundePunkte = 0;
    p.ready = false;
  }
  pushState(room);
  naechsteRunde(room);
  pushRoomList();
}

function naechsteRunde(room) {
  clearTimers(room);
  stoppeTick(room);

  if (room.rundeNr >= gesamtRunden(room)) return finishGame(room);
  if (anwesende(room).length < MIN_PLAYERS) {
    // Allein hat das Feld keinen Gegner. Stehen bleiben und warten, ob jemand
    // zurueckkommt – der Raumzustand sagt es.
    room.aktuell = null;
    pushState(room);
    return;
  }

  room.rundeNr++;
  const art = ARTEN[(room.rundeNr - 1) % ARTEN.length];
  const jetzt = Date.now();
  for (const p of room.players.values()) p.rundePunkte = 0;

  room.aktuell = {
    art: art.key,
    schritt: "laeuft",
    felder: new Map(),
    belegt: new Set(),
    naechsteId: 1,
    reihe: shuffle(anwesende(room).map((p) => p.id)),
    zeiger: 0,
    // Eine halbe Sekunde Vorlauf: sonst steht das erste Quadrat schon da,
    // bevor der Bildschirm ueberhaupt umgeschaltet hat.
    naechsterSpawn: jetzt + 500,
    endet: jetzt + room.settings.dauer * 1000,
    zuletztGesendet: 0,
    dirty: false,
    stand: null,
  };

  pushRunde(room);
  pushState(room);
  starteTick(room);
}

/** Zwischenstand einer Runde: was hat sie jedem eingebracht? */
function standTabelle(room) {
  return [...room.players.values()]
    .map((p) => ({
      id: p.id,
      name: p.name,
      farbe: p.farbe,
      runde: p.rundePunkte,
      punkte: p.punkte,
    }))
    .sort((a, b) => b.runde - a.runde || b.punkte - a.punkte);
}

function rundeVorbei(room) {
  const cur = room.aktuell;
  if (!cur || cur.schritt !== "laeuft") return;
  stoppeTick(room);
  cur.schritt = "pause";
  cur.felder.clear();
  cur.belegt.clear();
  cur.stand = standTabelle(room);
  pushRunde(room);
  pushFelder(room, true);   // leeres Feld, sonst bleiben die Quadrate stehen
  pushState(room);

  const letzte = room.rundeNr >= gesamtRunden(room);
  const id = setTimeout(
    () => (letzte ? finishGame(room) : naechsteRunde(room)),
    PAUSE_MS,
  );
  room.timers.add(id);
}

function finishGame(room) {
  clearTimers(room);
  stoppeTick(room);
  room.phase = "final";
  const gespielt = room.rundeNr;
  room.aktuell = null;
  const tabelle = [...room.players.values()]
    .map((p) => ({
      id: p.id,
      name: p.name,
      farbe: p.farbe,
      punkte: p.punkte,
      treffer: p.treffer,
      verpasst: p.verpasst,
    }))
    .sort((a, b) => b.punkte - a.punkte || b.treffer - a.treffer);
  for (const p of room.players.values()) p.ready = false;
  broadcast(room, { t: "final", tabelle, runden: gespielt });
  pushState(room);
  pushRoomList();
}

function backToLobby(room) {
  clearTimers(room);
  stoppeTick(room);
  room.phase = "lobby";
  room.aktuell = null;
  room.rundeNr = 0;
  for (const p of room.players.values()) {
    p.ready = false;
    p.punkte = 0;
    p.treffer = 0;
    p.verpasst = 0;
    p.rundePunkte = 0;
  }
  pushState(room);
}

// ---------------------------------------------------------------------------
// Nachrichten
// ---------------------------------------------------------------------------

function handle(ws, msg) {
  const room = ws._room;
  const player = ws._player;

  if (msg.t === "ping") {
    raw(ws, { t: "pong", c: msg.c, s: Date.now() });
    return;
  }

  if (msg.t === "browse") {
    if (!ws._room) {
      browsing.add(ws);
      raw(ws, { t: "rooms", rooms: roomList() });
    }
    return;
  }

  if (msg.t === "create") {
    if (room) return;
    if (!darfRaumOeffnen(ws._ip)) {
      return raw(ws, { t: "error", msg: "Zu viele Räume in kurzer Zeit. Warte kurz." });
    }
    raumVermerkt(ws._ip);
    const r = createRoom(msg.isPublic);
    if (DAUER_OPTIONEN.includes(msg.dauer)) r.settings.dauer = msg.dauer;
    const p = makePlayer(msg.name, true);
    r.hostId = p.id;
    r.players.set(p.id, p);
    attach(ws, r, p);
    pushState(r);
    pushRoomList();
    return;
  }

  if (msg.t === "join") {
    if (room) return;
    const r = rooms.get(String(msg.code ?? "").toUpperCase().trim());
    if (!r) return raw(ws, { t: "error", msg: "Diesen Raum gibt es nicht" });

    if (msg.token) {
      const back = [...r.players.values()].find((p) => p.token === msg.token);
      if (back) {
        if (back.ws && back.ws !== ws && back.ws.readyState === WebSocket.OPEN) {
          try { back.ws.close(4001, "woanders geöffnet"); } catch { /* egal */ }
        }
        attach(ws, r, back);
        pushState(r);
        return;
      }
    }

    if (r.players.size >= MAX_PLAYERS) {
      return raw(ws, { t: "error", msg: `Der Raum ist voll (${MAX_PLAYERS} Spieler)` });
    }
    if (r.phase !== "lobby") {
      return raw(ws, { t: "error", msg: "Die Runde läuft schon" });
    }
    const p = makePlayer(msg.name, false);
    r.players.set(p.id, p);
    attach(ws, r, p);
    pushState(r);
    return;
  }

  if (!room || !player) return;
  room.lastActivity = Date.now();

  switch (msg.t) {
    case "name":
      player.name = cleanName(msg.name);
      pushState(room);
      break;

    case "ready":
      player.ready = !!msg.value;
      pushState(room);
      break;

    case "settings": {
      if (player.id !== room.hostId || room.phase !== "lobby") break;
      if (DAUER_OPTIONEN.includes(msg.dauer)) room.settings.dauer = msg.dauer;
      if (DURCHGAENGE_OPTIONEN.includes(msg.durchgaenge)) {
        room.settings.durchgaenge = msg.durchgaenge;
      }
      if (typeof msg.isPublic === "boolean") room.isPublic = msg.isPublic;
      pushState(room);
      pushRoomList();
      break;
    }

    case "start": {
      if (player.id !== room.hostId || room.phase !== "lobby") break;
      const da = anwesende(room);
      if (da.length < MIN_PLAYERS) break;
      if (!da.every((p) => p.ready || p.id === room.hostId)) break;
      startGame(room);
      break;
    }

    // Der einzige Zug des Spiels.
    case "tipp": {
      const cur = room.aktuell;
      if (!cur || cur.schritt !== "laeuft") break;
      const feld = cur.felder.get(Number(msg.feld));
      // Schon weg: kein Fehler, nur zu spät. Passiert bei jedem Wimpernschlag
      // Verzögerung und darf nichts kosten.
      if (!feld) break;

      // ── Der Riegel ──────────────────────────────────────────────────────
      // Fremde Quadrate sind tabu. Ohne diese Zeile koennte in Runde 3 jeder
      // fuer jeden auf dessen Minusfelder tippen, und das Spiel waere nur noch
      // ein Wettrennen darum, wer den anderen schneller ruiniert.
      if (feld.besitzer !== player.id) break;

      feld.rest--;
      if (feld.rest > 0) {
        // Zwischentreffer in Runde 2: sichtbar, aber noch keine Punkte.
        pushFelder(room);
        break;
      }

      entferne(cur, feld);
      const gewinn = feld.minus ? -feld.wert : feld.wert;
      player.punkte += gewinn;
      player.rundePunkte += gewinn;
      player.treffer++;
      pushFelder(room, true);
      break;
    }

    // Notausgang des Hosts: Runde jetzt beenden, statt die Uhr abzuwarten.
    case "ueberspringen":
      if (player.id !== room.hostId) break;
      if (room.aktuell?.schritt !== "laeuft") break;
      rundeVorbei(room);
      break;

    // In der Pause: nicht auf die Verschnaufzeit warten.
    case "weiter":
      if (player.id !== room.hostId) break;
      if (room.aktuell?.schritt !== "pause") break;
      if (room.rundeNr >= gesamtRunden(room)) finishGame(room);
      else naechsteRunde(room);
      break;

    case "ende":
      if (player.id !== room.hostId || room.phase !== "playing") break;
      finishGame(room);
      break;

    case "again":
      if (player.id !== room.hostId || room.phase !== "final") break;
      backToLobby(room);
      break;

    case "leave":
      dropPlayer(ws, { immediate: true });
      break;
  }
}

starte({
  port: PORT,
  host: HOST,
  publicDir: PUBLIC,
  titel: "CUBES",
  handle,
  dropPlayer,
});
