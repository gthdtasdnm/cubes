// Spielt Cubes mit drei Clients durch: Raum, Warteraum, alle drei Rundenarten,
// den Zwischenstand, den Endstand und den Neustart.
//
// Der wichtigste Teil steht in Runde 3: **niemand darf für einen anderen auf
// dessen Minusfeld tippen.** Das ist die Regel, an der das Spiel hängt, und
// die einzige, die man von außen angreifen könnte – ein eigener Client müsste
// dafür nur eine fremde Feld-Id schicken. Genau das macht diese Probe.
//
// Kein Testrahmen, keine Abhaengigkeit – das Skript wirft, wenn etwas nicht
// stimmt, und schreibt sonst mit, was passiert ist. Der Server muss laufen:
//
//   deno task dev            (in einer zweiten Sitzung)
//   deno task probe
// Gegen die Live-Fassung statt gegen den lokalen Server:
//   WS_URL=wss://inf-zeus.de/cubes/ws deno task probe

import { ARTEN, FARBEN, neuesFeld } from "./runden.js";

const PORT = Deno.env.get("PORT") ?? "8071";
const URL_WS = Deno.env.get("WS_URL") ?? `ws://127.0.0.1:${PORT}/ws`;

function client(name) {
  const c = {
    name, ws: new WebSocket(URL_WS), you: null, room: null, runde: null,
    feld: null, final: null, fehler: [],
  };
  c.ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === "joined") c.you = m.you;
    if (m.t === "room") c.room = m;
    if (m.t === "runde") c.runde = m;
    if (m.t === "feld") c.feld = m;
    if (m.t === "final") c.final = m;
    if (m.t === "error") c.fehler.push(m.msg);
  };
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.offen = new Promise((res) => { c.ws.onopen = res; });
  return c;
}

const warte = (ms) => new Promise((r) => setTimeout(r, ms));

async function bis(bedingung, was, ms = 6000) {
  const ende = Date.now() + ms;
  while (Date.now() < ende) {
    if (bedingung()) return;
    await warte(20);
  }
  throw new Error("Zeitüberschreitung: " + was);
}

// Die Feldnachricht ist auf Sparsamkeit getrimmt: Besitzer und Punkte stehen
// als Platznummer in `spieler`, und was dem Üblichen entspricht (ein Treffer,
// Wert 1, kein Minus), fehlt ganz. Diese drei Helfer schreiben es wieder aus –
// genau wie der Client, und deshalb prüfen sie nebenbei, dass beide Seiten
// dieselbe Abmachung meinen.

/** Punktestand einer Person aus der letzten Feldnachricht. */
function punkteVon(c, id) {
  const i = c.feld?.spieler.indexOf(id) ?? -1;
  return i >= 0 ? c.feld.punkte[i] : 0;
}

/** Alle gerade liegenden Quadrate einer Person, ausgeschrieben. */
function felderVon(c, id) {
  const msg = c.feld;
  if (!msg) return [];
  return msg.felder
    .filter((f) => msg.spieler[f.b] === id)
    .map((f) => ({
      id: f.id,
      z: f.z,
      bedarf: f.bedarf ?? 1,
      rest: f.rest ?? 1,
      wert: f.wert ?? 1,
      minus: !!f.minus,
      ms: f.ms,
    }));
}

// --- Erst die Rundenarten, ohne Server --------------------------------------

if (ARTEN.length !== 3) throw new Error("Es sollen genau drei Rundenarten sein");
if (new Set(ARTEN.map((a) => a.key)).size !== 3) throw new Error("Doppelte Rundenart");
if (new Set(FARBEN).size !== FARBEN.length) throw new Error("Doppelte Spielerfarbe");
if (FARBEN.length < 6) throw new Error("Weniger Farben als Plätze");
for (const a of ARTEN) {
  if (!a.titel || !a.kurz) throw new Error(`${a.key}: Titel oder Kurztext fehlt`);
  if (a.lebenMs < 1000) throw new Error(`${a.key}: unter einer Sekunde ist unfair`);
  if (a.lebenMs > 8000) throw new Error(`${a.key}: so lange steht kein Quadrat`);
}

// Tausendmal würfeln – die Grenzen müssen halten, sonst steht irgendwann eine
// 5 in einem Quadrat, das nur bis 4 gedacht war.
let minusGesehen = 0, plusGesehen = 0;
for (let i = 0; i < 1000; i++) {
  const a1 = neuesFeld(ARTEN[0]);
  if (a1.bedarf !== 1 || a1.wert !== 1 || a1.minus) throw new Error("Runde 1 würfelt Unerwartetes");

  const a2 = neuesFeld(ARTEN[1]);
  if (a2.bedarf < 2 || a2.bedarf > 4) throw new Error("Runde 2: Bedarf außerhalb 2–4");
  if (a2.wert !== a2.bedarf) throw new Error("Runde 2: Punkte müssen dem Bedarf entsprechen");
  if (a2.minus) throw new Error("Runde 2 darf keine Minusfelder haben");

  const a3 = neuesFeld(ARTEN[2]);
  if (a3.bedarf !== 1) throw new Error("Runde 3: ein Treffer muss reichen");
  if (a3.wert < 1 || a3.wert > 3) throw new Error("Runde 3: Wert außerhalb 1–3");
  if (a3.minus) minusGesehen++; else plusGesehen++;
}
if (!minusGesehen || !plusGesehen) throw new Error("Runde 3 würfelt nur eine Sorte");
console.log(
  `ok  Rundenarten: 3 Arten, ${FARBEN.length} Farben, ` +
    `Mischung in Runde 3 ${Math.round(minusGesehen / 10)}% minus`,
);

// --- Jetzt der Server -------------------------------------------------------

const A = client("Anna"), B = client("Ben"), C = client("Cem");
const alleC = [A, B, C];
await Promise.all(alleC.map((c) => c.offen));

A.send({ t: "create", name: "Anna", isPublic: true, dauer: 60 });
await bis(() => A.room, "Raum angelegt");
const code = A.room.code;
console.log("Raum:", code);

B.send({ t: "join", code, name: "Ben" });
C.send({ t: "join", code, name: "Cem" });
await bis(() => A.room.players.length === 3, "drei Spieler");

// Jeder eine eigene Farbe – im Spiel ist sie das einzige Erkennungszeichen.
const farben = A.room.farben.map((f) => f.farbe);
if (new Set(farben).size !== 3) throw new Error("Zwei Spieler haben dieselbe Farbe: " + farben);
console.log("ok  drei Spieler, drei verschiedene Farben");

A.send({ t: "start" });
await warte(150);
if (A.room.phase !== "lobby") throw new Error("Start ging ohne Bereit durch");
console.log("ok  Start blockiert, solange nicht alle bereit sind");

for (const c of [B, C]) c.send({ t: "ready", value: true });
await bis(() => A.room.players.every((p) => p.ready || p.host), "alle bereit");

A.send({ t: "start" });
await bis(() => A.runde && A.room.phase === "playing", "Runde 1 läuft");
if (A.runde.art !== "antippen") throw new Error(`Runde 1 ist nicht „Antippen“`);
if (A.runde.total !== 3) throw new Error("Erwartet: drei Runden");
console.log(`R1 „${A.runde.titel}“ – ${A.runde.total} Runden, ${A.room.settings.dauer} s`);

// --- Runde 1: eigenes Quadrat zählt, fremdes nicht --------------------------

await bis(() => felderVon(A, A.you).length > 0, "erstes Quadrat für Anna");
{
  const feld = felderVon(A, A.you)[0];
  const vorher = punkteVon(A, A.you);

  // Ben versucht Annas Quadrat. Der Client würde das gar nicht erst anbieten –
  // hier wird der Server selbst gefragt.
  B.send({ t: "tipp", feld: feld.id });
  await warte(200);
  if (punkteVon(A, A.you) !== vorher) throw new Error("Ben hat für Anna gepunktet");
  console.log("ok  fremdes Quadrat antippen bringt dem Fremden nichts");

  A.send({ t: "tipp", feld: feld.id });
  await bis(() => punkteVon(A, A.you) === vorher + 1, "Annas Punkt für ihr Quadrat");
  await bis(() => !felderVon(A, A.you).some((f) => f.id === feld.id), "Quadrat abgeräumt");
  console.log("ok  eigenes Quadrat: ein Punkt, Feld wieder frei");
}

// Das Raster ist immer voll: keine Zelle bleibt leer, auch nicht kurz nach
// einem Treffer. Und trotzdem laufen die einzelnen Quadrate ab – geprüft wird
// beides zusammen, denn genau daraus entsteht das Gewimmel.
{
  const zellen = A.room.spalten * A.room.zeilen;
  if (A.feld.felder.length !== zellen) {
    throw new Error(`Das Raster ist nicht voll: ${A.feld.felder.length} von ${zellen}`);
  }
  const belegt = new Set(A.feld.felder.map((f) => f.z));
  if (belegt.size !== zellen) throw new Error("Zwei Quadrate liegen auf derselben Zelle");
  console.log(`ok  alle ${zellen} Zellen belegt, jede genau einmal`);

  const vorher = A.feld.felder.map((f) => f.id);
  await bis(
    () => A.feld.felder.every((f) => !vorher.includes(f.id)),
    "alte Quadrate abgelaufen",
    9000,
  );
  if (A.feld.felder.length !== zellen) {
    throw new Error("Nach dem Ablaufen ist das Raster nicht wieder voll");
  }
  console.log("ok  nicht getroffene Quadrate verschwinden – und werden sofort ersetzt");

  // Die Ablaufzeiten dürfen nicht im Gleichtakt liegen, sonst leert und füllt
  // sich das Feld schlagartig, statt zu wimmeln.
  const enden = A.feld.felder.map((f) => f.ms);
  const spanne = Math.max(...enden) - Math.min(...enden);
  if (spanne < 400) throw new Error("Alle Quadrate laufen gleichzeitig ab: " + spanne + " ms");
  console.log(`ok  Ablaufzeiten gestreut über ${Math.round(spanne)} ms`);
}

// Die Uhr läuft wirklich.
if (!(A.runde.endet > A.runde.jetzt)) throw new Error("Die Runde hat kein Ende");

// --- Nur der Host darf die Runde abkürzen -----------------------------------

B.send({ t: "ueberspringen" });
await warte(200);
if (A.runde.schritt !== "laeuft") throw new Error("Ein Gast konnte die Runde beenden");
console.log("ok  nur der Host beendet eine Runde vorzeitig");

A.send({ t: "ueberspringen" });
await bis(() => A.runde.schritt === "pause", "Pause nach Runde 1");
if (!A.runde.stand?.length) throw new Error("Der Zwischenstand fehlt");
if (A.feld.felder.length) throw new Error("In der Pause liegen noch Quadrate");
console.log("ok  Pause mit Zwischenstand, Feld geräumt:",
  A.runde.stand.map((e) => `${e.name} ${e.runde >= 0 ? "+" : ""}${e.runde}`).join(" · "));

// In der Pause darf nicht mehr getippt werden.
{
  const vorher = punkteVon(A, A.you);
  A.send({ t: "tipp", feld: 1 });
  await warte(150);
  if (punkteVon(A, A.you) !== vorher) throw new Error("In der Pause wurde noch gepunktet");
  console.log("ok  in der Pause zählt kein Tipp mehr");
}

// --- Runde 2: mehrere Treffer je Quadrat ------------------------------------

A.send({ t: "weiter" });
await bis(() => A.runde.n === 2 && A.runde.schritt === "laeuft", "Runde 2");
if (A.runde.art !== "mehrfach") throw new Error(`Runde 2 ist nicht „Mehrfach“`);
console.log(`R2 „${A.runde.titel}“`);

{
  await bis(() => felderVon(A, A.you).length > 0, "Quadrat für Anna in Runde 2");
  const feld = felderVon(A, A.you)[0];
  if (feld.bedarf < 2 || feld.bedarf > 4) throw new Error("Bedarf außerhalb 2–4: " + feld.bedarf);
  const vorher = punkteVon(A, A.you);

  // Ein Treffer weniger als nötig: sichtbar, aber noch ohne Punkte.
  for (let i = 0; i < feld.bedarf - 1; i++) A.send({ t: "tipp", feld: feld.id });
  await bis(
    () => felderVon(A, A.you).find((f) => f.id === feld.id)?.rest === 1,
    "Restzahl heruntergezählt",
  );
  if (punkteVon(A, A.you) !== vorher) {
    throw new Error("Ein halb abgeräumtes Quadrat hat schon Punkte gegeben");
  }
  const bisher = feld.bedarf - 1;
  console.log(
    `ok  ${feld.bedarf}er-Quadrat: nach ${bisher} Treffer${bisher === 1 ? "" : "n"} noch keine Punkte`,
  );

  // Und Ben darf auch den letzten Treffer nicht setzen.
  B.send({ t: "tipp", feld: feld.id });
  await warte(200);
  if (!felderVon(A, A.you).some((f) => f.id === feld.id)) {
    throw new Error("Ben konnte Annas Quadrat abräumen");
  }

  A.send({ t: "tipp", feld: feld.id });
  await bis(() => punkteVon(A, A.you) === vorher + feld.bedarf, "Punkte beim letzten Treffer");
  console.log(`ok  letzter Treffer bringt alle ${feld.bedarf} Punkte auf einmal`);
}

// --- Runde 3: Plus und Minus, und der eigentliche Riegel --------------------

A.send({ t: "ueberspringen" });
await bis(() => A.runde.schritt === "pause", "Pause nach Runde 2");
A.send({ t: "weiter" });
await bis(() => A.runde.n === 3 && A.runde.schritt === "laeuft", "Runde 3");
if (A.runde.art !== "plusminus") throw new Error(`Runde 3 ist nicht „Plus und Minus“`);
console.log(`R3 „${A.runde.titel}“`);

// Ein Minusfeld von Anna abwarten. Bei 40 % Minusanteil dauert das ein paar
// Quadrate – deshalb großzügig.
await bis(() => felderVon(A, A.you).some((f) => f.minus), "Minusfeld für Anna", 15000);
{
  const minus = felderVon(A, A.you).find((f) => f.minus);
  const vorher = punkteVon(A, A.you);

  // ── Der Kern der Probe ───────────────────────────────────────────────────
  // Ben und Cem hämmern gemeinsam auf Annas Minusfeld. Käme das durch, wäre
  // das Spiel nur noch ein Wettrennen darum, wer den anderen schneller ruiniert.
  for (let i = 0; i < 5; i++) {
    B.send({ t: "tipp", feld: minus.id });
    C.send({ t: "tipp", feld: minus.id });
  }
  await warte(350);
  if (punkteVon(A, A.you) !== vorher) {
    throw new Error("Fremde konnten Anna über ihr Minusfeld Punkte abziehen");
  }
  console.log(`ok  fünf fremde Tipps auf Annas Minusfeld (−${minus.wert}): Punktestand unverändert`);

  // Sie selbst darf – und zahlt dafür.
  A.send({ t: "tipp", feld: minus.id });
  await bis(() => punkteVon(A, A.you) === vorher - minus.wert, "Minus abgezogen");
  console.log(`ok  sie selbst darf hineintippen und verliert dabei ${minus.wert}`);
}

// Ein positives Quadrat bringt seinen Wert.
await bis(() => felderVon(A, A.you).some((f) => !f.minus), "Plusfeld für Anna", 15000);
{
  const plus = felderVon(A, A.you).find((f) => !f.minus);
  const vorher = punkteVon(A, A.you);
  A.send({ t: "tipp", feld: plus.id });
  await bis(() => punkteVon(A, A.you) === vorher + plus.wert, "Plus gutgeschrieben");
  console.log(`ok  positives Quadrat bringt genau seine ${plus.wert} Punkte`);
}

// Auch Minusfelder verschwinden von allein – sonst sitzt jemand irgendwann vor
// einem Feld, auf dem er nichts mehr tun kann, ohne zu verlieren. Hier wird
// bewusst *nicht* getippt: das Quadrat muss von der Uhr geräumt werden.
{
  await bis(() => felderVon(A, A.you).some((f) => f.minus), "noch ein Minusfeld", 15000);
  const liegenGelassen = felderVon(A, A.you).find((f) => f.minus);
  const standVorher = punkteVon(A, A.you);
  await bis(
    () => !felderVon(A, A.you).some((f) => f.id === liegenGelassen.id),
    "Minusfeld von selbst abgelaufen",
    8000,
  );
  if (punkteVon(A, A.you) !== standVorher) {
    throw new Error("Ein abgelaufenes Minusfeld hat Punkte gekostet");
  }
  console.log("ok  liegen gelassene Minusfelder gehen von selbst weg und kosten nichts");
}

// --- Ein Spieler geht mitten in der Runde -----------------------------------

C.send({ t: "leave" });
await bis(() => A.room.players.length === 2, "Cem ist raus");
await warte(300);
if (felderVon(A, C.you).length) {
  throw new Error("Cems Quadrate blockieren weiter Zellen");
}
console.log("ok  wer geht, lässt keine toten Quadrate stehen");

// --- Endstand ----------------------------------------------------------------

A.send({ t: "ende" });
await bis(() => A.final, "Endstand");
console.log(`\nEndstand nach ${A.final.runden} Runden:`);
for (const p of A.final.tabelle) {
  console.log(
    `  ${p.name.padEnd(6)} ${String(p.punkte).padStart(3)} Punkte, ` +
      `${p.treffer} getroffen, ${p.verpasst} liegen lassen`,
  );
}
if (A.final.runden !== 3) throw new Error("Es waren drei Runden");
if (A.final.tabelle.length !== 2) throw new Error("Der Endstand zählt jemanden mit, der weg ist");
for (let i = 1; i < A.final.tabelle.length; i++) {
  if (A.final.tabelle[i - 1].punkte < A.final.tabelle[i].punkte) {
    throw new Error("Der Endstand ist nicht absteigend sortiert");
  }
}
if (!A.final.tabelle.every((p) => p.farbe)) throw new Error("Im Endstand fehlt eine Farbe");
console.log("ok  Endstand vollständig, sortiert, mit Treffern und Verpassten");

A.send({ t: "again" });
await bis(() => A.room.phase === "lobby", "zurück im Warteraum");
if (A.room.players.some((p) => p.punkte !== 0)) throw new Error("Punkte nicht zurückgesetzt");
console.log("ok  Nochmal setzt alles zurück");

// --- Die Uhr: eine Runde muss auch ohne Zutun enden -------------------------
//
// Bis hierher wurde jede Runde vom Host abgekürzt – das ist der Ausnahmeweg.
// Der Normalfall ist, dass niemand etwas drückt und die Runde trotzdem
// weitergeht. Deshalb noch eine kurze Partie, in der nichts gedrückt wird.
// Kostet gut eine halbe Minute, prüft aber die beiden Zeitgeber, an denen
// sonst niemand merkt, wenn sie stehenbleiben.

A.send({ t: "settings", dauer: 20 });
await bis(() => A.room.settings.dauer === 20, "Rundendauer auf 20 s");
B.send({ t: "ready", value: true });
await bis(() => A.room.players.every((p) => p.ready || p.host), "Ben wieder bereit");

A.send({ t: "start" });
await bis(() => A.runde?.n === 1 && A.runde.schritt === "laeuft", "Runde 1 der Zeitprobe");
const geplant = A.runde.endet - A.runde.jetzt;
if (Math.abs(geplant - 20_000) > 500) {
  throw new Error("Die Runde ist nicht 20 s lang, sondern " + geplant + " ms");
}
console.log(`\nZeitprobe: Runde läuft ${Math.round(geplant / 1000)} s – jetzt wird nichts gedrückt`);

await bis(() => A.runde.schritt === "pause", "Runde endet von allein", 26_000);
console.log("ok  die Runde endet, ohne dass jemand einen Knopf drückt");

await bis(() => A.runde.n === 2 && A.runde.schritt === "laeuft", "Runde 2 startet von allein", 12_000);
console.log("ok  nach der Verschnaufpause geht es von allein weiter");
A.send({ t: "ende" });
await bis(() => A.room.phase === "final", "beendet");

if (alleC.some((c) => c.fehler.length)) {
  throw new Error("Fehlermeldungen: " + JSON.stringify(alleC.map((c) => c.fehler)));
}
console.log("\nALLES GRÜN");
Deno.exit(0);
