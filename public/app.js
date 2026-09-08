// Client: Verbindung, Warteraum, Raster, Zwischenstand.
//
// Der Spielbildschirm hat eine Eigenheit, die die anderen Spiele nicht haben:
// er muss flüssig sein. Deshalb zwei Entscheidungen, die hier oben stehen,
// damit sie niemand versehentlich zurückbaut:
//
//  1. Getippt wird auf `pointerdown`, nicht auf `click`. Ein Klick kommt erst
//     beim Loslassen – in einem Reaktionsspiel sind das geschenkte 80 ms.
//  2. Der Ablaufbalken ist eine CSS-Animation mit fester Dauer, keine Schleife
//     in JavaScript. Er wird genau einmal gesetzt, wenn das Quadrat erscheint.
//     Die Restzeit steht in der Nachricht selbst (`endet` minus `jetzt` des
//     Servers) – dafür braucht es keinen Uhrenabgleich.

import { starteSprache, t, uebersetze } from "./sprache.js";
import { WOERTER } from "./texte.js";

// Vor allem, was zeichnet: der Warteraum soll gleich in der richtigen
// Sprache dastehen. Deutsch steht im HTML und in den Aufrufen hier.
starteSprache(WOERTER);

const $ = (id) => document.getElementById(id);

const AVATARS = ["🦊", "🐙", "🦅", "🐺", "🦁", "🐉"];
const avatarFor = (id) =>
  AVATARS[[...String(id)].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATARS.length];

const state = {
  you: null,
  code: null,
  room: null,
  runde: null,
  felder: null,
  pendingIntent: null,
  visibility: "public",
  dauer: 40,
  // Serveruhr minus eigene Uhr. Nur für die Rundenuhr im Kopf – die Quadrate
  // rechnen ohne ihn.
  versatz: 0,
  uhrTimer: null,
};

// ---------------------------------------------------------------------------
// Verbindung
// ---------------------------------------------------------------------------

let sock = null;
let retryIn = 500;

// Die eigene Kennung. Gleiche Regel wie in `gemeinsam/schale.js`, hier von
// Hand – dieser Client hat die Schale nicht.
//
// Bis zum 17.08.2026 lag sie im `sessionStorage` und starb mit dem Tab. Auf
// dem Handy schließt Safari Tabs von sich aus; wer zurückkam, war für den
// Server ein neuer Spieler, während sein alter Platz mit dem Hostzeichen
// stehenblieb – und niemand mehr starten konnte. Das war Bugreport 4.
//
// Jetzt `localStorage` plus Herzschlag: der Tab, dem die Kennung gehört,
// frischt sie alle vier Sekunden auf und schreibt seine Tabkennung dazu.
//
//   gleiche Tabkennung        → das sind wir selbst (Neuladen)
//   fremd, Herzschlag frisch  → ein anderer Tab spielt gerade, Finger weg
//   fremd, Herzschlag alt     → niemand da, Kennung übernehmen
//
// Ohne den mittleren Fall zögen sich zwei Tabs abwechselnd den Platz weg.
// Nach zwei Stunden verfällt der Eintrag: dann gibt es den Raum längst nicht
// mehr, und niemand will morgen früh in die Runde von gestern geworfen werden.
const SITZ_KEY = "cubes";
const HERZ_MS = 4000;
const HERZ_TOT = 12_000;
const SITZ_VERFALL = 2 * 60 * 60 * 1000;
const TAB = (() => {
  try {
    const t = sessionStorage.getItem("spiele_tab") ??
      (crypto.randomUUID?.() ?? String(Date.now()) + String(Math.random()).slice(2));
    sessionStorage.setItem("spiele_tab", t);
    return t;
  } catch {
    return "tab";
  }
})();
let herzUhr = null;

function session() {
  try {
    const s = JSON.parse(localStorage.getItem(SITZ_KEY) ?? "null");
    if (!s || !s.code || !s.token) return null;
    const alt = Date.now() - (s.herz ?? 0);
    if (alt > SITZ_VERFALL) { localStorage.removeItem(SITZ_KEY); return null; }
    if (s.tab !== TAB && alt < HERZ_TOT) return null;
    return s;
  } catch {
    return null;
  }
}

/** Token für genau diesen Raum – sonst nichts, damit kein fremder mitfährt. */
const tokenFuer = (code) => (session()?.code === code ? session().token : undefined);

function saveSession(data) {
  try {
    clearInterval(herzUhr);
    herzUhr = null;
    if (!data) { localStorage.removeItem(SITZ_KEY); return; }
    const schreibe = () => localStorage.setItem(
      SITZ_KEY,
      JSON.stringify({ ...data, tab: TAB, herz: Date.now() }),
    );
    schreibe();
    herzUhr = setInterval(schreibe, HERZ_MS);
  } catch { /* Privatmodus – dann eben ohne Wiedereinstieg */ }
}

function send(msg) {
  if (sock && sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(msg));
}

function connect() {
  // Muss aus dem Basispfad kommen: das Spiel laeuft in Produktion unter
  // /cubes/, ein festes "/ws" landet auf der Domainwurzel.
  const url = new URL("ws", document.baseURI);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  sock = new WebSocket(url);

  sock.onopen = () => {
    retryIn = 500;
    setStatus("");
    const s = session();
    if (state.pendingIntent) {
      send(state.pendingIntent);
      state.pendingIntent = null;
    } else if (s && s.code && s.token) {
      send({ t: "join", code: s.code, token: s.token, name: s.name });
    } else {
      send({ t: "browse" });
    }
  };

  sock.onmessage = (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    onMessage(msg);
  };

  sock.onclose = () => {
    setStatus(t("c.weg", {}, "Verbindung weg – neuer Versuch …"));
    setTimeout(connect, retryIn);
    retryIn = Math.min(retryIn * 1.8, 8000);
  };
}

// Lebenszeichen alle 20 s. Der Server räumt Verbindungen ab, die 180 s lang
// schweigen (die Geisterwache in `server.js`) – das sind neun Pings Luft.
// Vorher: 25 s Takt gegen 65 s Frist, also zwei; wer eine Weile nur zusah und
// nichts drückte, flog dadurch mitten im Spiel aus dem Raum. Gleicher Takt wie
// in `gemeinsam/schale.js`.
setInterval(() => send({ t: "ping", c: Date.now() }), 20_000);

// ---------------------------------------------------------------------------
// Bildschirme
// ---------------------------------------------------------------------------

function show(name) {
  for (const s of document.querySelectorAll(".screen")) {
    s.classList.toggle("active", s.id === `screen-${name}`);
  }
  if (name === "home") send({ t: "browse" });
}

function setStatus(text) {
  $("status").textContent = text;
  $("status").classList.toggle("show", !!text);
}

function toast(text) {
  const t = $("toast");
  t.textContent = text;
  t.classList.add("show");
  clearTimeout(toast._id);
  toast._id = setTimeout(() => t.classList.remove("show"), 2600);
}

function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

const farbeVon = (id) =>
  state.room?.farben?.find((f) => f.id === id)?.farbe ?? "#9c8fc2";

// ---------------------------------------------------------------------------
// Nachrichten vom Server
// ---------------------------------------------------------------------------

function onMessage(msg) {
  switch (msg.t) {
    case "rooms":
      renderRooms(msg.rooms);
      break;

    case "joined":
      state.you = msg.you;
      state.code = msg.code;
      saveSession({ code: msg.code, token: msg.token, name: $("name").value.trim() });
      location.hash = msg.code;
      break;

    case "room":
      state.room = msg;
      if (msg.phase !== "playing") {
        state.runde = null;
        state.felder = null;
      }
      renderRoom();
      break;

    case "runde":
      state.versatz = msg.jetzt - Date.now();
      state.runde = msg;
      renderRunde();
      break;

    case "feld":
      state.felder = msg;
      renderFelder(msg);
      renderPunktleiste(msg);
      break;

    case "final":
      renderFinal(msg);
      break;

    case "error":
      toast(msg.msg);
      show("home");
      break;
  }
}

// ---------------------------------------------------------------------------
// Offene Räume
// ---------------------------------------------------------------------------

function renderRooms(list) {
  const box = $("roomList");
  $("roomsCount").textContent = list.length ? `(${list.length})` : "";
  if (!list.length) {
    box.innerHTML = `<p class="rooms-empty">${
      t("c.keinRaum", {}, "Gerade ist kein Raum offen. Eröffne einen – er erscheint dann bei den anderen in der Liste.")
    }</p>`;
    return;
  }
  box.innerHTML = list.map((r) => `
    <button class="roomrow" data-code="${escapeHtml(r.code)}">
      <span class="roomrow-name">${escapeHtml(r.host)}</span>
      <span class="roomrow-meta">${r.dauer} s je Runde</span>
      <span class="roomrow-count">${r.count}/${r.max}</span>
    </button>`).join("");

  for (const b of box.querySelectorAll(".roomrow")) {
    b.addEventListener("click", () => joinCode(b.dataset.code));
  }
}

// Gemeinsam mit den anderen Spielen: wer bei einem seinen Namen eintippt,
// findet ihn beim nächsten schon vor.
const NAME_KEY = "spiele_name";

function meinName() {
  return $("name").value.trim();
}

function joinCode(code) {
  try {
    localStorage.setItem(NAME_KEY, meinName());
  } catch { /* egal */ }
  state.pendingIntent = { t: "join", code, token: tokenFuer(code), name: meinName() };
  if (sock?.readyState === WebSocket.OPEN) {
    send(state.pendingIntent);
    state.pendingIntent = null;
  }
}

function verlassen() {
  send({ t: "leave" });
  saveSession(null);
  state.room = null;
  state.runde = null;
  state.felder = null;
  state.you = null;
  location.hash = "";
  show("home");
}

// ---------------------------------------------------------------------------
// Startseite
// ---------------------------------------------------------------------------

for (const b of document.querySelectorAll("[data-dauer]")) {
  b.addEventListener("click", () => {
    state.dauer = Number(b.dataset.dauer);
    for (const x of document.querySelectorAll("[data-dauer]")) {
      x.classList.toggle("sel", x === b);
    }
  });
}

for (const b of document.querySelectorAll("[data-vis]")) {
  b.addEventListener("click", () => {
    state.visibility = b.dataset.vis;
    for (const x of document.querySelectorAll("[data-vis]")) {
      x.classList.toggle("sel", x === b);
    }
  });
}

$("createBtn").addEventListener("click", () => {
  try {
    localStorage.setItem(NAME_KEY, meinName());
  } catch { /* egal */ }
  state.pendingIntent = {
    t: "create",
    name: meinName(),
    isPublic: state.visibility === "public",
    dauer: state.dauer,
  };
  if (sock?.readyState === WebSocket.OPEN) {
    send(state.pendingIntent);
    state.pendingIntent = null;
  }
});

$("joinBtn").addEventListener("click", () => {
  const code = $("codeInput").value.toUpperCase().trim();
  if (code.length < 3) return toast(t("c.codeBitte", {}, "Bitte den vierstelligen Code eingeben"));
  joinCode(code);
});

$("codeInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("joinBtn").click();
});

$("helpBtn").addEventListener("click", () => { $("help").hidden = false; });
$("helpClose").addEventListener("click", () => { $("help").hidden = true; });

// ---------------------------------------------------------------------------
// Warteraum
// ---------------------------------------------------------------------------

function renderRoom() {
  const r = state.room;
  if (!r) return;

  if (r.phase === "final") return;  // das Endbild steht schon
  if (r.phase === "playing") {
    renderPunktleiste();
    return;                         // den Spielbildschirm zeichnet renderRunde()
  }

  show("lobby");
  stoppeUhr();

  $("roomCode").textContent = r.code;
  const da = r.players.filter((p) => p.connected).length;
  $("lobbyCount").textContent = `${da}/${r.maxPlayers}`;
  $("roomVis").textContent =
    (r.isPublic
      ? t("c.oeffentlich", {}, "Öffentlich – steht in der Liste")
      : t("c.privat", {}, "Privat – nur mit Code")) +
    ` · ${r.gesamtRunden} Runden à ${r.settings.dauer} s`;

  const list = $("playerList");
  list.textContent = "";
  const plaetze = Math.max(r.players.length + 1, 4);
  for (let i = 0; i < Math.min(plaetze, r.maxPlayers); i++) {
    const p = r.players[i];
    const card = document.createElement("div");
    card.className = "seat" + (p ? "" : " empty") +
      (p?.ready ? " ready" : "") + (p && !p.connected ? " off" : "");
    if (!p) {
      card.innerHTML =
        `<div class="av">🪑</div><div class="nm">${t("c.frei", {}, "frei")}</div>` +
        `<div class="st">${t("c.wartet", {}, "wartet")}</div>`;
    } else {
      // Der Farbtupfer ist keine Zierde: im Spiel erkennt man seine Quadrate
      // nur an ihr, und wer sie hier zum ersten Mal sieht, sucht später nicht.
      card.style.setProperty("--farbe", farbeVon(p.id));
      card.innerHTML = `
        <div class="av">${avatarFor(p.id)}</div>
        <div class="nm">${escapeHtml(p.name)}${p.id === state.you ? t("c.du", {}, " (du)") : ""}</div>
        <div class="st">${
        !p.connected
          ? t("cubes.weg", {}, "weg")
          : p.host
          ? t("cubes.startet", {}, "startet")
          : p.ready
          ? t("cubes.bereit", {}, "✓ bereit")
          : t("c.wartet", {}, "wartet")
      }</div>
        ${p.host ? `<div class="host">${t("c.host", {}, "HOST")}</div>` : ""}`;
      card.classList.add("bunt");
    }
    list.append(card);
  }

  const isHost = r.hostId === state.you;
  const me = r.players.find((p) => p.id === state.you);
  $("hostControls").hidden = !isHost;
  $("guestControls").hidden = isHost;

  for (const b of document.querySelectorAll("[data-lobbydauer]")) {
    b.classList.toggle("sel", Number(b.dataset.lobbydauer) === r.settings.dauer);
  }
  for (const b of document.querySelectorAll("[data-durchgaenge]")) {
    b.classList.toggle("sel", Number(b.dataset.durchgaenge) === r.settings.durchgaenge);
  }
  for (const b of document.querySelectorAll("[data-lobbyvis]")) {
    b.classList.toggle("sel", (b.dataset.lobbyvis === "public") === r.isPublic);
  }

  const here = r.players.filter((p) => p.connected);
  const others = here.filter((p) => p.id !== r.hostId);
  const allReady = others.every((p) => p.ready);
  $("startBtn").disabled = here.length < r.minPlayers || !allReady;
  $("startHint").textContent = here.length < r.minPlayers
    ? t("cubes.zuZweit", {}, "Zu zweit geht es los – allein hat das Feld keinen Gegner.")
    : allReady
    ? t("c.alleBereit", {}, "Alle bereit!")
    : t("cubes.warten", {}, "Warten auf die anderen …");

  $("readyBtn").textContent = me?.ready
    ? t("cubes.dochNicht", {}, "Doch nicht bereit")
    : t("schale.bereitKnopf", {}, "Bereit!");
  $("readyBtn").classList.toggle("on", !!me?.ready);
}

$("readyBtn").addEventListener("click", () => {
  const me = state.room?.players.find((p) => p.id === state.you);
  send({ t: "ready", value: !me?.ready });
});

$("startBtn").addEventListener("click", () => send({ t: "start" }));
// Zwei Stufen, aber nur wo es weh tut: im Warteraum kostet ein Fehlgriff
// nichts, in der laufenden Runde das Blatt. Seit dem 08.09.2026 ist dieser
// Knopf der einzige Weg, den Platz wirklich aufzugeben – alles andere
// (weggewischt, gesperrt, Funkloch) hält der Server minutenlang frei. Der
// Knopf schreibt sich dafür kurz um, statt einen Dialog aufzumachen:
// `confirm()` blockiert auf dem Handy die ganze Seite, und die Verbindung
// läuft derweil weiter.
const BEDENK_MS = 4000;

function knopfRaus(b) {
  if (!b) return;
  let scharf = null;
  const zurueck = () => {
    clearTimeout(scharf);
    scharf = null;
    if (b.dataset.wortlaut != null) b.textContent = b.dataset.wortlaut;
    b.classList.remove("fragt");
  };
  b.addEventListener("click", () => {
    const raum = state.room;
    if (!raum || raum.phase === "lobby") return verlassen();
    if (scharf) { zurueck(); return verlassen(); }
    b.dataset.wortlaut = b.textContent;
    b.textContent = t("schale.wirklichRaus", {}, "Wirklich raus?");
    b.classList.add("fragt");
    scharf = setTimeout(zurueck, BEDENK_MS);
  });
}

knopfRaus($("leaveBtn"));
// Derselbe Weg hinaus von überall: Lobby, Spielbildschirm, Endstand.
for (const b of document.querySelectorAll("[data-raus]")) knopfRaus(b);


for (const b of document.querySelectorAll("[data-lobbydauer]")) {
  b.addEventListener("click", () => send({ t: "settings", dauer: Number(b.dataset.lobbydauer) }));
}
for (const b of document.querySelectorAll("[data-durchgaenge]")) {
  b.addEventListener("click", () =>
    send({ t: "settings", durchgaenge: Number(b.dataset.durchgaenge) })
  );
}
for (const b of document.querySelectorAll("[data-lobbyvis]")) {
  b.addEventListener("click", () =>
    send({ t: "settings", isPublic: b.dataset.lobbyvis === "public" })
  );
}

$("copyBtn").addEventListener("click", async () => {
  const link = location.origin + location.pathname + "#" + (state.code ?? "");
  try {
    await navigator.clipboard.writeText(link);
    toast(t("schale.kopiert", {}, "Link kopiert"));
  } catch {
    // Ohne Zwischenablage (http, altes Handy) bleibt nur Vorlesen.
    toast(link);
  }
});

// ---------------------------------------------------------------------------
// Das Raster
// ---------------------------------------------------------------------------

/** Die Zellen werden einmal angelegt und danach nur noch umgefärbt. */
let zellen = [];

function baueRaster(spalten, zeilen) {
  const raster = $("raster");
  if (zellen.length === spalten * zeilen) return;
  raster.style.setProperty("--spalten", String(spalten));
  raster.textContent = "";
  zellen = [];
  for (let z = 0; z < spalten * zeilen; z++) {
    const el = document.createElement("button");
    el.className = "zelle";
    el.type = "button";
    el.dataset.zelle = String(z);
    el.innerHTML = `<span class="zahl"></span><span class="balken"></span>`;
    // pointerdown, nicht click: siehe Kopf der Datei.
    el.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      tippe(el);
    });
    raster.append(el);
    zellen.push(el);
  }
}

function tippe(el) {
  const id = el.dataset.feld;
  if (!id || !el.classList.contains("mein")) return;
  send({ t: "tipp", feld: Number(id) });
  // Sofortige Rückmeldung, ohne auf den Server zu warten. Punkte vergibt sie
  // nicht – nur das Gefühl, dass der Finger angekommen ist.
  el.classList.remove("gedrueckt");
  void el.offsetWidth;              // Animation neu starten
  el.classList.add("gedrueckt");
}

function leere(el) {
  delete el.dataset.feld;
  el.className = "zelle";
  el.style.removeProperty("--farbe");
  el.querySelector(".zahl").textContent = "";
  el.querySelector(".balken").style.animation = "none";
}

/**
 * Ein Quadrat aus der Nachricht in seine ausgeschriebene Form bringen.
 *
 * Der Server lässt weg, was dem Üblichen entspricht – das spart bei 25
 * Quadraten je Nachricht spürbar Platz. Hier stehen die Vorgaben, und zwar
 * genau einmal.
 */
function feldAus(msg, f) {
  return {
    id: f.id,
    zelle: f.z,
    besitzer: msg.spieler[f.b],
    bedarf: f.bedarf ?? 1,
    rest: f.rest ?? 1,
    wert: f.wert ?? 1,
    minus: !!f.minus,
    ms: f.ms,
  };
}

/**
 * Was im Quadrat steht – entschieden nach der Rundenart, nicht nach dem Wert.
 *
 * Der Unterschied ist nicht kosmetisch: die Regel war einmal „Wert 1 zeigt
 * nichts", und damit stand ein **+1 in Runde 3 ohne Zahl** im Raster. Genau
 * dort ist die Zahl aber das Einzige, was ein Plus- von einem Minusfeld
 * unterscheidet.
 */
function beschrifte(el, f, art) {
  const zahl = el.querySelector(".zahl");
  if (art === "mehrfach") zahl.textContent = String(f.rest);
  else if (art === "plusminus") zahl.textContent = (f.minus ? "−" : "+") + f.wert;
  else zahl.textContent = "";
}

function renderFelder(msg) {
  if (!zellen.length) return;
  const art = state.runde?.art;
  const belegt = new Map(msg.felder.map((f) => [f.z, feldAus(msg, f)]));

  for (let z = 0; z < zellen.length; z++) {
    const el = zellen[z];
    const f = belegt.get(z);

    if (!f) {
      if (el.dataset.feld) leere(el);
      continue;
    }

    if (el.dataset.feld !== String(f.id)) {
      // Neues Quadrat in dieser Zelle.
      el.dataset.feld = String(f.id);
      el.className = "zelle an" +
        (f.besitzer === state.you ? " mein" : " fremd") +
        (f.minus ? " minus" : "");
      el.style.setProperty("--farbe", farbeVon(f.besitzer));
      // `ms` ist die Restzeit, die der Server beim Absenden gemessen hat –
      // unabhängig von der Uhr dieses Geräts. Der Netzweg fehlt darin, das
      // sind ein paar Millisekunden auf mehrere Sekunden Laufzeit.
      const balken = el.querySelector(".balken");
      balken.style.animation = "none";
      void balken.offsetWidth;
      balken.style.animation = `schrumpf ${f.ms}ms linear forwards`;
    }
    beschrifte(el, f, art);
  }
}

// ---------------------------------------------------------------------------
// Spielbildschirm
// ---------------------------------------------------------------------------

function knopf(label, cls, fn) {
  const b = document.createElement("button");
  b.className = "btn " + cls;
  b.textContent = label;
  b.addEventListener("click", fn);
  return b;
}

function stoppeUhr() {
  if (state.uhrTimer) {
    clearInterval(state.uhrTimer);
    state.uhrTimer = null;
  }
}

function starteUhr() {
  stoppeUhr();
  zeigeUhr();
  state.uhrTimer = setInterval(zeigeUhr, 250);
}

function zeigeUhr() {
  const r = state.runde;
  if (!r) return;
  const rest = Math.max(0, r.endet - (Date.now() + state.versatz));
  const s = Math.ceil(rest / 1000);
  $("uhr").textContent = `${s} s`;
  $("uhr").classList.toggle("knapp", s <= 5);
}

function renderRunde() {
  const r = state.runde;
  if (!r || state.room?.phase !== "playing") return;
  show("game");

  const isHost = state.room.hostId === state.you;
  baueRaster(state.room.spalten, state.room.zeilen);

  $("rundeNo").textContent = String(r.n);
  $("rundeTotal").textContent = r.total ? ` / ${r.total}` : "";
  $("artTag").textContent = r.titel;
  $("artKurz").textContent = r.kurz;
  $("endeBtn").hidden = !isHost;

  const laeuft = r.schritt === "laeuft";
  $("raster").hidden = !laeuft;
  $("pause").hidden = laeuft;
  $("uhr").hidden = !laeuft;

  if (laeuft) {
    starteUhr();
  } else {
    stoppeUhr();
    for (const el of zellen) leere(el);
    renderPause(r);
  }

  // --- Knöpfe --------------------------------------------------------------
  const box = $("aktionen");
  box.textContent = "";
  if (isHost && laeuft) {
    box.append(knopf("Runde beenden", "ghost sm", () => send({ t: "ueberspringen" })));
  }
  if (isHost && !laeuft) {
    box.append(knopf(t("cubes.weiter", {}, "Weiter"), "primary", () => send({ t: "weiter" })));
  }

  renderPunktleiste();
}

function renderPause(r) {
  const letzte = r.n >= r.total;
  $("pauseTitel").textContent = letzte
    ? t("cubes.letzteVorbei", {}, "Letzte Runde vorbei")
    : t("cubes.rundeVorbei", { n: r.n }, `Runde ${r.n} vorbei`);

  const ol = $("pauseStand");
  ol.textContent = "";
  for (const e of r.stand ?? []) {
    const li = document.createElement("li");
    li.className = "stand-zeile" + (e.id === state.you ? " ich" : "");
    li.style.setProperty("--farbe", e.farbe ?? "#9c8fc2");
    li.innerHTML = `
      <span class="stand-punkt"></span>
      <span class="stand-name">${escapeHtml(e.name)}</span>
      <span class="stand-runde">${e.runde >= 0 ? "+" : ""}${e.runde}</span>
      <span class="stand-gesamt">${e.punkte}</span>`;
    ol.append(li);
  }

  $("pauseHint").textContent = letzte
    ? t("cubes.gleichEndstand", {}, "Gleich kommt der Endstand.")
    : t("cubes.gleichWeiter", {}, "Gleich geht es weiter.");
}

function renderPunktleiste(feldMsg) {
  const r = state.room;
  if (!r) return;
  // Der Punktestand kommt mit jedem Feldzustand mit – sonst müsste für jeden
  // Treffer der ganze Raumzustand hinterhergeschickt werden. `punkte` ist
  // genauso sortiert wie `spieler`.
  if (feldMsg) {
    for (const p of r.players) {
      const i = feldMsg.spieler.indexOf(p.id);
      if (i >= 0) p.punkte = feldMsg.punkte[i];
    }
  }
  const bar = $("punktleiste");
  bar.textContent = "";
  const sorted = r.players.slice().sort((a, b) => b.punkte - a.punkte);
  for (const p of sorted) {
    const chip = document.createElement("div");
    chip.className = "chip" + (p.id === state.you ? " me" : "") +
      (p.connected ? "" : " gone");
    chip.style.setProperty("--farbe", farbeVon(p.id));
    chip.innerHTML = `
      <span class="chip-punkt"></span>
      <span class="chip-name">${escapeHtml(p.name)}</span>
      <span class="chip-zahl">${p.punkte}</span>`;
    bar.append(chip);
  }
}

$("endeBtn").addEventListener("click", () => send({ t: "ende" }));

// ---------------------------------------------------------------------------
// Endstand
// ---------------------------------------------------------------------------

function renderFinal(msg) {
  show("final");
  stoppeUhr();
  const t = msg.tabelle;
  $("finalSub").textContent = t(
    "cubes.rundenGespielt",
    { n: msg.runden },
    `${msg.runden} Runde${msg.runden === 1 ? "" : "n"} gespielt`,
  );

  const ol = $("podium");
  ol.textContent = "";
  const maxPunkte = Math.max(...t.map((p) => p.punkte), 0);
  for (const p of t) {
    const li = document.createElement("li");
    li.className = "podest" + (p.id === state.you ? " me" : "") +
      (maxPunkte > 0 && p.punkte === maxPunkte ? " sieg" : "");
    li.style.setProperty("--farbe", p.farbe ?? "#9c8fc2");
    // Nur die Treffer. Wie viele Quadrate abgelaufen sind, zählt der Server
    // zwar mit, aber bei einem vollen Raster kann sie niemand alle treffen –
    // die Zahl wäre dreistellig und sähe nach Versagen aus, wo keins ist.
    const titel = `${p.treffer} Quadrate getroffen`;
    li.innerHTML = `
      <span class="podest-punkt"></span>
      <span class="podest-name">${escapeHtml(p.name)}
        <small>${escapeHtml(titel)}</small></span>
      <span class="podest-zahl">${p.punkte}<small>${t("cubes.punkte", {}, "Punkte")}</small></span>`;
    ol.append(li);
  }

  const isHost = state.room?.hostId === state.you;
  $("againBtn").hidden = !isHost;
  $("againHint").textContent = isHost
    ? t("cubes.zurueckWarteraum", {}, "Zurück in den Warteraum – dort könnt ihr die Rundendauer umstellen.")
    : t("schale.zurueckWarteraum", {}, "Der Host holt alle zurück in den Warteraum.");
}

$("againBtn").addEventListener("click", () => send({ t: "again" }));

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

try {
  const gemerkt = localStorage.getItem(NAME_KEY);
  if (gemerkt) $("name").value = gemerkt;
} catch { /* egal */ }

// Geteilter Link mit #CODE: Code eintragen und – wenn der Name schon feststeht –
// direkt beitreten.
const hash = location.hash.replace("#", "").toUpperCase().trim();
if (hash.length >= 3 && hash.length <= 5) {
  $("codeInput").value = hash;
  if (!session()?.token && $("name").value.trim()) {
    state.pendingIntent = { t: "join", code: hash, token: tokenFuer(hash), name: meinName() };
  }
}

connect();
