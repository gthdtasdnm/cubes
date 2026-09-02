// Türkisch und Englisch für cubes.
//
// Deutsch steht im HTML und – wo Text erst im Code entsteht – als drittes
// Argument bei `t()` bzw. als `text` in den Servermeldungen. Hier liegen nur
// die beiden anderen Fassungen darüber.
//
// Die Schlüssel sind beim Umstellen maschinell vergeben worden und tragen
// deshalb die ersten Wörter des deutschen Satzes im Namen – so findet man die
// Stelle im Markup wieder.
//
// Warteraum, Raumliste und Endstand stehen nicht hier, sondern in
// `schale-texte.js`: die sind in mehreren Spielen gleich und werden von
// `verteilen.mjs` mitgeführt.

import { SCHALE_WOERTER } from "./schale-texte.js";

const EIGEN = {
  tr: {
    "cubes.antippenwasd1": "Sana ait olana dokun",
    "cubes.rundedauert2": "Tur süresi",
    "cubes.s3": "20 sn",
    "cubes.s4": "40 sn",
    "cubes.s5": "60 sn",
    "cubes.rundedauert6": "Tur süresi",
    "cubes.s7": "20 sn",
    "cubes.s8": "40 sn",
    "cubes.s9": "60 sn",
    "cubes.durchgnge10": "Tur sayısı",
    "cubes.runden11": "3 tur",
    "cubes.runden12": "6 tur",
    "cubes.losgehts13": "Başlıyoruz",
    "cubes.runde14": "Tur",
    "cubes.rundevorbei15": "Tur bitti",
    "cubes.jederbekommt16": "<b>Herkes bir renk alır</b> ve aynı ızgarayı görür. Yalnızca <b>kendi</b> karelerine dokunabilirsin – yabancılar soluktur ve tepki vermez.",
    "cubes.dasrasterist17": "<b>Izgara her zaman doludur.</b> Her boşluk anında dolar ve yarısı başkalarınındır. Asıl iş aramaktır.",
    "cubes.rundeantippe18": "<b>1. tur – Dokunma:</b> kendi karelerin belirir ve kendiliğinden kaybolur. Zamanında dokunan puanı alır.",
    "cubes.rundemehrfac19": "<b>2. tur – Çoklu:</b> aynısı, ama her kare iki ile dört dokunuş ister. Sayı içinde yazar. Puan ancak sonuncusunda gelir – yarısı silinmiş kare saymaz.",
    "cubes.rundeplusund20": "<b>3. tur – Artı ve eksi:</b> artık içlerinde sayılar var, eksiler de dahil. Artılara dokun, eksileri bırak: kendiliğinden kaybolurlar.",
    "cubes.dienegativen21": "<b>Eksiler artılara benzer</b> – yalnızca sayı ele verir. Turun esprisi de bu: telaşta yanlış kareye basılır.",
    "cubes.keinesorgeni22": "<b>Merak etme:</b> kimse senin eksi karene basamaz. Buna sunucu karar verir, başkalarının nezaketi değil.",
    "cubes.derbalkenunt23": "<b>Her karenin altındaki çubuk</b> onun daha ne kadar duracağını gösterir.",
    "cubes.amendezhlend24": "<b>Sonunda</b> bütün turların puanları toplanır.",
    "cubes.weg": "yok",
    "cubes.startet": "başlatıyor",
    "cubes.bereit": "✓ hazır",
    "cubes.zuZweit": "İki kişiyle başlar – tek başına alanın rakibi olmaz.",
    "cubes.warten": "Diğerleri bekleniyor …",
    "cubes.dochNicht": "Yine de hazır değilim",
    "cubes.weiter": "Devam",
    "cubes.letzteVorbei": "Son tur bitti",
    "cubes.rundeVorbei": "{n}. tur bitti",
    "cubes.gleichEndstand": "Birazdan sonuçlar gelir.",
    "cubes.gleichWeiter": "Birazdan devam.",
    "cubes.rundenGespielt": "{n} tur oynandı",
    "cubes.punkte": "puan",
    "cubes.zurueckWarteraum": "Bekleme odasına dönüş – orada tur süresini değiştirebilirsiniz.",
  },

  en: {
    "cubes.antippenwasd1": "Tap what is yours",
    "cubes.rundedauert2": "Round lasts",
    "cubes.s3": "20 s",
    "cubes.s4": "40 s",
    "cubes.s5": "60 s",
    "cubes.rundedauert6": "Round lasts",
    "cubes.s7": "20 s",
    "cubes.s8": "40 s",
    "cubes.s9": "60 s",
    "cubes.durchgnge10": "Rounds",
    "cubes.runden11": "3 rounds",
    "cubes.runden12": "6 rounds",
    "cubes.losgehts13": "Here we go",
    "cubes.runde14": "Round",
    "cubes.rundevorbei15": "Round over",
    "cubes.jederbekommt16": "<b>Everyone gets a colour</b> and sees the same grid. You may only tap <b>your own</b> squares – the others are pale and do not react.",
    "cubes.dasrasterist17": "<b>The grid is always full.</b> Every gap is filled again at once, and half of it belongs to the others. The searching is the real job.",
    "cubes.rundeantippe18": "<b>Round 1 – Tap:</b> your squares appear and disappear again by themselves. Hit them in time and the point is yours.",
    "cubes.rundemehrfac19": "<b>Round 2 – Multiple:</b> the same, but every square needs two to four hits. The number is written in it. Points only come with the last one – a half-cleared square counts for nothing.",
    "cubes.rundeplusund20": "<b>Round 3 – Plus and minus:</b> now there are numbers in them, negative ones too. Tap the positive, leave the negative: they disappear by themselves.",
    "cubes.dienegativen21": "<b>The negative ones look like the positive ones</b> – only the number gives them away. That is the joke of the round: in the heat of it you grab the wrong one.",
    "cubes.keinesorgeni22": "<b>No worries:</b> nobody can tap your minus square for you. The server decides that, not the politeness of the others.",
    "cubes.derbalkenunt23": "<b>The bar</b> under each square shows how long it stays.",
    "cubes.amendezhlend24": "<b>At the end</b> the points from all rounds are added up.",
    "cubes.weg": "away",
    "cubes.startet": "starts",
    "cubes.bereit": "✓ ready",
    "cubes.zuZweit": "It starts with two – on your own the grid has no opponent.",
    "cubes.warten": "Waiting for the others …",
    "cubes.dochNicht": "Not ready after all",
    "cubes.weiter": "Next",
    "cubes.letzteVorbei": "Last round over",
    "cubes.rundeVorbei": "Round {n} over",
    "cubes.gleichEndstand": "The final score is coming up.",
    "cubes.gleichWeiter": "Carrying on in a moment.",
    "cubes.rundenGespielt": "{n} rounds played",
    "cubes.punkte": "points",
    "cubes.zurueckWarteraum": "Back to the waiting room – you can change the round length there.",
  },
};

export const WOERTER = {
  tr: { ...SCHALE_WOERTER.tr, ...EIGEN.tr },
  en: { ...SCHALE_WOERTER.en, ...EIGEN.en },
};
