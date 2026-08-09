// Die drei Rundenarten von Cubes – und nur sie. Was ein Quadrat wert ist und
// wie oft man draufdrücken muss, steht ausschließlich hier; server.js kennt
// die Zahlen nicht, sondern fragt `neuesFeld()`. Derselbe Schnitt wie bei
// Mäxchen, wo die Wertetabelle allein in `wuerfel.js` liegt: eine Regel, ein
// Ort.
//
// Der Client bekommt `titel` und `kurz` fertig geliefert und hat keine eigene
// Kopie dieser Liste.

/**
 * Spielerfarben. Der Server schickt den Farbwert selbst mit, damit der Client
 * diese Liste nicht noch einmal führt – sonst zeigt nach einer Änderung hier
 * das eine Gerät Pink und das andere Türkis für dieselbe Person.
 */
export const FARBEN = [
  "#ff2e88", // Pink
  "#35e6ff", // Türkis
  "#52ffa8", // Grün
  "#ffd447", // Gelb
  "#a06bff", // Violett
  "#ff8a3d", // Orange
];

/**
 * Die drei Runden in ihrer festen Reihenfolge. Sie bauen aufeinander auf:
 * erst Tempo, dann Ausdauer, dann Vorsicht.
 *
 * `lebenMs` ist die einzige Stellschraube fürs Tempo. Das Raster ist immer
 * voll, jede frei werdende Zelle wird sofort neu besetzt – wie schnell es
 * wimmelt, ergibt sich also aus 25 Zellen geteilt durch die Lebensdauer. Kurz
 * heißt hektisch, lang heißt bedächtig. Eine Spawn-Rate gibt es nicht mehr.
 */
export const ARTEN = [
  {
    key: "antippen",
    titel: "Antippen",
    kurz: "Triff deine eigenen Quadrate, bevor sie wieder verschwinden.",
    lebenMs: 2200,
    minusAnteil: 0,
  },
  {
    key: "mehrfach",
    titel: "Mehrfach",
    kurz: "Jedes Quadrat braucht zwei bis vier Treffer. Punkte gibt es erst beim letzten.",
    // Länger sichtbar als in Runde 1: vier Treffer in 2,2 Sekunden wären
    // niemandes Können, sondern nur eine Frage der Fingerdicke.
    lebenMs: 4200,
    minusAnteil: 0,
  },
  {
    key: "plusminus",
    titel: "Plus und Minus",
    kurz: "Nur die positiven antippen. Die negativen sehen genauso aus – erst die Zahl verrät sie.",
    lebenMs: 3000,
    // Knapp unter der Hälfte: bei mehr als der Hälfte lohnt sich Nichtstun,
    // und ein Spiel, in dem Nichtstun die beste Antwort ist, ist keins.
    minusAnteil: 0.4,
  },
];

export const artFuer = (key) => ARTEN.find((a) => a.key === key) ?? ARTEN[0];

const zufall = (n) => Math.floor(Math.random() * n);

/**
 * Würfelt ein neues Quadrat für diese Rundenart aus.
 *
 * @param {typeof ARTEN[number]} art
 * @returns {{ bedarf: number, wert: number, minus: boolean }}
 *   `bedarf` = nötige Treffer, `wert` = Punkte beim letzten Treffer,
 *   `minus` = zieht ab statt zu geben.
 */
export function neuesFeld(art) {
  switch (art.key) {
    case "mehrfach": {
      // Punkte = Anzahl der nötigen Treffer. Damit ist ein Vierer genauso viel
      // wert wie zweimal ein Zweier – wer ihn aber nicht zu Ende bringt,
      // bekommt gar nichts. Genau darin liegt die Entscheidung.
      const bedarf = 2 + zufall(3);
      return { bedarf, wert: bedarf, minus: false };
    }
    case "plusminus": {
      return {
        bedarf: 1,
        wert: 1 + zufall(3),
        minus: Math.random() < art.minusAnteil,
      };
    }
    default:
      return { bedarf: 1, wert: 1, minus: false };
  }
}
