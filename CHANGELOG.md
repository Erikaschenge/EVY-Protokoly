# CHANGELOG

## v0.12.0-alpha.4
- **Sprievodka – kto čo potvrdzuje nastavuje admin pri používateľovi** (Používatelia → pri používateľovi
  „Sprievodka opravy – potvrdzuje“): podľa role (predvolené) alebo vlastné – 2300 / celá výroba, riadky všetkých
  skupín, PMR, ZSSK, 2600, KOO, iné útvary a externí, záznamy mimo aplikácie (OIK, FTgZ19…) a ďalšie označenia
  (napr. 1600, EAE). Riadky vlastnej skupiny potvrdzuje majster vždy. Predvolené: majster 2300; hlavný majster 2300,
  všetky skupiny, KOO, iné útvary, záznamy mimo aplikácie; PM PMR a ZSSK; kontrolór TK 2600; TPV len náhľad.
  Prehľad oprávnení rolí ukazuje aj predvolené oprávnenia sprievodky.
- **Pracovník sprievodku neotvára** (nové oprávnenie „Otvárať sprievodky opravy“: majster, hlavný majster, PM,
  kontrolór TK, TPV, admin) – tlačidlá sprievodiek sa mu v súprave nezobrazia, riadky skupiny potvrdzuje majster.
- Správa používateľov: zaškrtávacie polia skupín a Aktívny sú v jednom riadku s textom.

## v0.12.0-alpha.3
- **Vpisovacie riadky sprievodky**: pri riadku s údajom (napr. 71.1 / 124.1 „Predný č.“, „Zadný č.“) je v stĺpci
  Záznam pole na vpísanie – uloží sa po opustení poľa alebo Enter (kto a kedy vpísal je v bubline). Vpisuje ten, kto
  môže riadok potvrdiť; po kontrole už len hlavný majster a admin. Pri potvrdení bez vpísaného údaju sa aplikácia
  spýta. V tlači je údaj v stĺpci Záznam. Údaje vpísané vo v0.12.0-alpha.1/2 pri potvrdení sa zobrazia ďalej.
- Editor sprievodky: pri riadku zaškrtávacie pole **„vpisuje sa údaj“** (text v Zázname je názov údaju, napr.
  „Č. podvozku“); automaticky zapnuté pri zázname končiacom „č.“. Import: nový stĺpec **„Vpisuje sa“** (áno / nie /
  prázdne = automaticky). Predlohy sprievodiek 660 a predloha importu doplnené o tento stĺpec.

## v0.12.0-alpha.2
- **Editor sprievodky** (Sprievodky opráv → Upraviť / + Nová sprievodka / Duplikovať): hlavička (kód, názov, druh,
  verzia z dňa, stav, poznámky a legenda), kapitoly (číslo, názov, fáza, poradie, odstránenie) a riadky (číslo, činnosť,
  záznam, Vykonal, Kontroloval; vložiť pod, kopírovať, posunúť, odstrániť, poznámka). Štítky pod riadkom ukazujú, ako
  ho aplikácia chápe (protokol / mimo aplikácie / PP / podmienka / zádržný bod / povinná kontrola). Veľká sprievodka sa
  otvorí so zbalenými kapitolami.
- Nová sprievodka a kópia sú **návrh** – v súpravách sa zobrazí až po aktivácii (pri aktivácii sa kontroluje úplnosť).
- Po uložení upravenej sprievodky alebo nahradení importom aplikácia ponúkne **aktualizovať už začaté sprievodky**
  v súpravách: potvrdené riadky ostanú, doplnené riadky pribudnú. Nahradenie importom zachová stav šablóny.
- Zádržný bod sa určuje podľa textu „Zádržný bod…“ (nie podľa čísla x.99 – 72.99 „Poškodené diely…“ nie je zádržný bod)
  a počet nedokončených riadkov pred ním sa počíta len v jeho kapitole.

## v0.12.0-alpha.1
Postrehy po v0.11 (body 1–7) a nová sprievodka opravy (bod 8).

**Sprievodka opravy vozidla a jednotky (nové)**
- Správa protokolov → **Sprievodky opráv** (TPV): import sprievodky z Excelu (aj viac súborov naraz; rovnaký kód sa
  po potvrdení nahradí), náhľad, archivácia. Pri každej kapitole sa nastavuje **fáza** (Vstupné / Výstupné / bez) –
  predvolene podľa názvu kapitoly „VSTUP…/VÝSTUP…“.
- Detail súpravy: pri vozidle tlačidlo jeho sprievodky (podľa kódu, 660.8-000.S.01 → HV5), pri protokoloch celej
  jednotky sprievodky jednotky radu súpravy (660.J-000.S.01a vstupné, 660.J-000.S.97 výstupné).
- Riadok s kódom protokolu, ktorý je v aplikácii, ukazuje stav protokolu vozidla (nezačatý / rozpracovaný / na kontrole /
  uzatvorený / nie je pridaný) s odkazom na protokol. Párovanie: kód + vozidlo (pri jednotke celá súprava) + kategória
  protokolu podľa fázy kapitoly. Protokoly sa pridávajú ako doteraz cez kategórie.
- Ostatné riadky sa potvrdzujú v sprievodke tlačidlom **Vykonané** (meno, os. č., dátum): skupina zo stĺpca Vykonal,
  2300 / 23xx / všetky čaty = ktorýkoľvek majster, PMR = projektový manažér, 2600 = kontrolór TK, KOO a iné útvary
  (1600, EAE, revízny technik…) = hlavný majster. Záznam mimo aplikácie (formuláre OIK, FTgZ19, kód bez šablóny)
  môže potvrdiť aj hlavný majster. Pri „Predný č. / Zadný č.“ sa zapíše číslo.
- **Kontroloval**: povinná len 100 % kontrola (napr. zádržné body „100%, PMR“); kontrolu nesmie podpísať ten, kto
  činnosť vykonal. 5 % kontrola sa zatiaľ len zobrazuje.
- **PP a podmienené riadky** ([#], [?]): majster skupiny rozhodne **Vykonať / Nevykonáva sa** (dôvod nepovinný);
  nevykonávaný riadok je prečiarknutý.
- Zádržné body sú zvýraznené s počtom nedokončených riadkov pred nimi. Filter „Len nedokončené“ a „Len čo môžem
  potvrdiť ja“, prehľad hotových riadkov po kapitolách.
- **Tlač** v rozložení Wordu (hlavička vozidla/jednotky, Vykonal a Kontroloval s dátumom, os. č. a menom).
- Prvé potvrdenie založí sprievodku s kópiou šablóny – neskoršie zmeny šablóny už vyplnenú sprievodku nemenia.
- Firestore: nové kolekcie `travelerTemplates` a `trainsets/{id}/travelers` (pravidlá v `firestore.rules`).

**Verzie šablón protokolov (postreh 1)**
- Uloženie zmeny **aktívneho** protokolu vytvorí novú verziu 1, 2, 3… (z „1.0“ bude 2), povinná poznámka k zmene,
  dátum účinnosti = deň uloženia. Pole Verzia sa ručne nemení. Návrh sa ukladá bez zvýšenia verzie.
- Rozpracované a uzatvorené protokoly ostávajú na svojej verzii. Pri uložení TPV jedným potvrdením prepne
  **nezačaté** protokoly v súpravách na novú verziu (pridelenie, čísla a výberová kontrola ostanú; v histórii
  protokolu „Prechod na novú verziu šablóny“).
- Editor: **História verzií** (kto, kedy, verzia, poznámka, obdobie platnosti), náhľad starej verzie a **Obnoviť**
  (načíta obsah do editora, uložením vznikne nová verzia). Firestore: `templates/{id}/versions`.

**Ďalšie postrehy**
- Tlač: okraje 15 mm vľavo a vpravo, tabuľky nikdy nepresiahnu šírku strany (2).
- Uzatvorený vstupný protokol: „Protokol potvrdil majster (…)“ namiesto kontrolóra TK (3).
- Administrátor nemá Moje úlohy ani počítadlo v hlavičke (4).
- Upraviť zákazku: karta vozidla len „HV5 • Hnací vozeň“ + výrobné číslo, UIC, č. hlásenia, č. protokolu;
  pri ručnom vozidle Označenie a Druh; upozornenie pri odstránení vozidla v potvrdení (5).
- Majster môže odstrániť **nezačaté** protokoly svojej skupiny, aj hromadne („Odstrániť vybrané (n)“ vedľa
  „Prideliť vybrané“); začaté, uzatvorené a protokoly iných skupín sa preskočia (6).
- Viacriadkový text v bunkách tabuliek a v názvoch bodov (ako vo Worde) – v editore pole s viacerými riadkami (7).

## v0.11.0-alpha.3
- **Vozidlá a jednotky (číselník, PM a admin)**: nová stránka v menu. Typy vozidiel (typové označenie výrobcu, druh,
  nepovinná predpona kódu protokolov, napr. 660.8 = HV5) a jednotky (rad, názov, zloženie a poradie vozidiel;
  samostatné vozidlo = jednotka s jedným vozidlom). Predvolene 660 (HV5, VV5, VV6, HV6) a 661 (HV5, VV5, HV6).
- Rozpoznanie vozidla z kódu protokolu, záložky v Správe protokolov, výber vozidla v editore šablóny a ciele ručných
  balíkov sa riadia číselníkom. Protokol sa ponúka súprave, ktorá má jeho vozidlo (HV5 v 660 aj 661).
- **Nová zákazka (PM)**: „Jednotka (rad)“ z číselníka predvyplní vozidlá; vozidlo sa dá odobrať a pridať z číselníka.
  Zrušené „Automaticky pridať protokoly kategórií“ a „Ručný balík“ – protokoly pridávajú majstri v detaile súpravy.
- Detail súpravy: „+ Pridať vozidlo“ ponúka typy z číselníka (alebo ručné vyplnenie).

## v0.11.0-alpha.2
- **Správa protokolov – hromadné úpravy vo všetkých stavoch**: zaškrtávanie protokolov aj v Aktívnych a Archíve,
  „Vybrať všetky zobrazené“ (podľa záložky, kategórie a hľadania) a tlačidlá **Odstrániť vybrané**,
  **Archivovať vybrané** (Aktívne), **Vrátiť medzi návrhy** (Archív), **Aktivovať vybrané** (Návrhy).
  Odstránenie sa pýta raz so zoznamom; protokoly už pridané do súprav ostanú (majú vlastnú kópiu šablóny).

## v0.11.0-alpha.1
Zapracované pripomienky z testovania (jedna ucelená verzia).

**Pracovné skupiny po bodoch (namiesto kódov profesií)**
- Každý bod protokolu patrí pracovnej skupine – predvolene hlavnej, v editore ho možno prepnúť na ďalšiu skupinu
  z hlavičky (pole „Skupina“ pri bode, „Skupina bodov kapitoly“ pre celú kapitolu, pri tabuľke pre všetky riadky aj po riadkoch).
  Import: nový stĺpec „Skupina bodu“. Kódy profesií boli úplne odstránené (používatelia, editor, import).
- Pracovník vypĺňa len body svojej skupiny; body inej skupiny vidí sivé a needitovateľné (dajú sa skryť).
  Hlavný majster a administrátor môžu opraviť body ktorejkoľvek skupiny.
- **Pridelenie po skupinách**: majster prideľuje za svoju skupinu; pracovník sa pridelí len k protokolom, kde má jeho
  skupina body (hromadné pridelenie už nepriradí zámočníka k protokolu bez zámočníckych bodov). Dialóg ukazuje
  „2309: Novák · 2321: chýba“. Majster skupiny, ktorej chýba pracovník, má úlohu „Nepridelené“.
- Pracovník v súprave vidí a vypĺňa len protokoly, ktoré mu boli pridelené.

**Potvrdzovanie vstupných protokolov majstrom**
- Kategória má nastavenie „Schvaľuje: kontrolór TK / majster (bez TK)“ – mení ho len administrátor, názvy kategórií
  ďalej spravuje TPV. Kategórie začínajúce „Vstup…“ majú predvolene majstra.
- Protokol takejto kategórie ide po odovzdaní majstrovi skupiny (úloha „Potvrdiť vyplnené protokoly“), nie TK;
  nemá výberovú kontrolu TK. V tlači „Protokol potvrdil (majster)“.

**Číslo protokolu a hlásenia pri vozidle**
- Zadáva ich PM/admin pri založení alebo úprave súpravy, pre každé vozidlo zvlášť (hlásenie povinné, číslo protokolu
  nepovinné). Protokoly vozidla ich preberú; zmena pri vozidle sa prenesie do neuzatvorených protokolov.
  Majster pri pridelení už nič nevypĺňa; číslo protokolu už nie je podmienkou uzatvorenia.

**Výberová kontrola TK**
- Potvrdiť ju môže len kontrolór TK (nie majster).
- Príznak „výberová kontrola TK“ je viditeľný už v zozname protokolov súpravy a v dialógu pridelenia.

**Ďalšie**
- Jedna možnosť: možnosti možno označiť ako NOK („Znamená NOK“ v editore, stĺpec „NOK možnosti“ v importe) –
  napr. „Nevyhovel“ sa vyhodnotí ako NOK. Pri vstupných protokoloch uzatvoreniu nebráni.
- Tlač: dlhá tabuľka sa už nepresúva celá na ďalšiu stranu; menšie písmo v tele protokolu (hlavička bez zmeny);
  stĺpce, ktoré sa pri danom type bodu nevypĺňajú (predpis, nameraná hodnota pri OK/NOK, výsledok pri texte), sa netlačia.
- Moje úlohy: vyhľadávanie (napr. číslo nálepky chyby, kód protokolu) a zbaliteľné sekcie s počtami.
- Správa protokolov: prepínač Aktívne / Návrhy / Archív; v Návrhoch hromadná aktivácia vybraných; po importe
  sa zobrazia Návrhy.
- Po odhlásení sa ďalší používateľ vždy dostane na úvodnú stránku (nie na stránku predchádzajúceho).
- Rad 661 dostáva rovnaké protokoly 660.x ako 660 (vozidlá sú totožné); nová súprava 661 je bez VV6.
- Reporty: filter „Kategória protokolov“ pre Excel (napr. len vstupné kontroly ako podklad pre zákazníka).

## v0.10.0-alpha.7
- **Pripravenosť – súhrn podľa vozidla**: pri každom vozidle (a celej jednotke) počet nezačatých, rozpracovaných,
  na kontrole TK, na zopakovanie a uzatvorených protokolov – v Pripravenosti aj v paneli detailu súpravy.
- Zoznam „Čo bráni odovzdaniu“ je zbalený (otvorený len pri najviac 5 položkách; v Pripravenosti vždy zbalený)
  a zoskupený podľa vozidla – vozidlá v detaile súpravy už netreba hľadať scrollovaním.
- Karty vozidiel v detaile súpravy majú rovnaký súhrn stavov protokolov.

## v0.10.0-alpha.6
- Pridelenie: rovnaké číslo protokolu pri viacerých protokoloch je povolené (pre jednu jednotku sa opakuje).
  Tlačidlo „Doplniť čísla z prvého riadku do prázdnych“ doplní číslo protokolu aj hlásenia.

## v0.10.0-alpha.5
- **Automatické balíky**: Správa protokolov má záložky jednotka · vozidlo (napr. „660 · HV5“) vytvorené automaticky
  podľa kódu protokolu – nový import sa zaradí sám. Ručné balíky ostávajú (oddelené, „+ Ručný balík“).
  Filtre Jednotka/Vozidlo zrušené (nahradili ich záložky), ostáva filter kategórie a hľadanie.
- **Nová súprava**: „Automaticky pridať protokoly kategórií“ – zaškrtnuté kategórie vytvoria všetky aktívne protokoly
  pre rad súpravy a jej vozidlá (podľa kódu); zobrazí sa počet. Ručný balík je voliteľný navyše.
- **Detail súpravy**: tlačidlo „Pridať všetky protokoly kategórie …“ – doplní chýbajúce protokoly ku všetkým vozidlám.
- Oprava: majster mohol do súpravy pridať protokol inej pracovnej skupiny. Ponúkajú sa len šablóny jeho skupín
  (aj pri hromadnom pridaní a opakovanej skúške).

## v0.10.0-alpha.4
- **Jednotka a vozidlo z kódu protokolu**: 660.x / 661.x = jednotka, číslica za bodkou = vozidlo
  (.0 = HV6, .1 = VV5, .2 = VV6, .8 = HV5). Import aj editor nastavia vozidlo automaticky (pri nezhode s „Rad vozidla“ upozornenie).
- Správa protokolov: filtre **Jednotka → Vozidlo → Kategória**, zoznam zoskupený „Jednotka 660 › HV6“.
- Súprava radu 660 neponúka protokoly 661 a naopak.

## v0.10.0-alpha.3
- **Hromadný import protokolov**: v „Importovať z Excelu“ možno označiť viac súborov naraz. Každý sa importuje ako návrh,
  chybný súbor nezastaví ostatné; na konci súhrn (importované / nepodarilo sa / upozornenia). Pri už existujúcom kóde sa
  aplikácia spýta raz pre celý import (importovať ako nový návrh alebo preskočiť).

## v0.10.0-alpha.2
- Report NOK (stav riešenia vstup → výstup) rozpozná aj kategórie s dlhším názvom, napr. „Vstupné vizuálne kontroly“
  a „Výstupné vizuálne kontroly jednotky“ (podľa začiatku názvu Vstup… / Výstup…).

## v0.10.0-alpha.1
- **Kategórie protokolov** (Vstupný, Výstupný, Oprava…; spravuje TPV/admin v Správe protokolov → „Spravovať kategórie“).
  Šablóna môže patriť do viacerých kategórií (editor, import stĺpec „Kategória“). V Správe protokolov filter podľa kategórie a hľadanie.
- **Pridanie protokolu**: predmet → kategória → šablóna. Šablóna, ktorá je už k vozidlu v danej kategórii pridelená,
  sa v ponuke nezobrazí (kontrola aj na serveri, aj pri balíku). Protokoly vozidla sú zoskupené podľa kategórie.
- **Opakovaná skúška**: pri uzatvorenom protokole s NOK tlačidlo „Opakovať skúšku“ – nový protokol prepojený s pôvodným.
  Kategória s príznakom „NOK neprípustný“ (predvolene Výstupný): protokol s NOK bráni odovzdaniu súpravy, kým sa skúška nezopakuje.
- **Prideľovanie protokolov** (majster, hl. majster, admin): pracovník(ci) + číslo protokolu + číslo hlásenia (bez nich sa
  prideliť nedá); aj hromadne (zaškrtnúť protokoly → „Prideliť vybrané“). Pracovník čísla nemení. Úlohy: „Moje pridelené
  protokoly“, majster „Prideliť protokoly pracovníkom“.
- **Viac profesií v protokole**: pri bode sa ukladá meno a os. č. toho, kto ho vyplnil (zobrazené pri bode, v tlači stĺpec
  Os. č.). „Skúšku vykonal a vyhodnotil“ uvádza všetkých, čo vypĺňali. Kód profesie pri kapitole (editor) / bode (import
  „Profesia“) a pri používateľovi – pracovník vidí prednostne svoje body (prepínač „Zobraziť všetky body“).
- Šablóna môže mať **ďalšie pracovné skupiny** – protokol vidia majstri všetkých skupín.

## v0.9.0-alpha.7
- **Evidenčná tabuľka**: tabuľka, v ktorej sa niečo vypĺňa (výrobné číslo, dátum, os. č.), ale nič sa nevyhodnocuje,
  nemá stĺpec Výsledok (ani v tlači). Vypĺňané stĺpce sú pri povinných riadkoch povinné (označené *).
  Pri vyhodnocovanej tabuľke ostáva textový stĺpec nepovinnou poznámkou.
- Nový druh stĺpca **Dátum** (výber z kalendára, v tlači d. m. rrrr); v importe „Dátum“.

## v0.9.0-alpha.6
- Tabuľka nemusí mať stĺpec OK/NOK. Stačí ľubovoľný vypĺňaný stĺpec (číslo, 0/1, text) a tabuľka bez
  vypĺňaných stĺpcov sa uloží ako **informačná tabuľka** (napr. nastavovacie hodnoty) – nič nevyžaduje,
  zobrazí sa pri vypĺňaní aj v tlači.
- Editor: pri stĺpcoch tabuľky je vidieť ich druh (pevný, číslo, OK/NOK…).

## v0.9.0-alpha.5
- Oprava: kontrolný bod TK v **riadku tabuľky** sa dal označiť (import), ale kontrolór ho nemal ako potvrdiť,
  takže protokol nešlo schváliť. Riadok teraz zobrazuje „Kontrolný bod TK“ s tlačidlom **Potvrdiť vykonanie**;
  potvrdenie je aj v tlači. V editore tabuľky pribudol stĺpec **TK** na označenie riadku.
- Textový stĺpec tabuľky (poznámka) je nepovinný – riadok je úplný aj bez neho.

## v0.9.0-alpha.4
- Kontrola TK: v protokole odovzdanom na kontrolu sa zobrazí zoznam **nepotvrdených kontrolných bodov TK**
  a **nezhôd NOK**; kliknutím sa otvorí príslušná kapitola a bod sa zvýrazní. V zozname kapitol je počet
  nepotvrdených bodov („TK 2“).

## v0.9.0-alpha.3
- Editor šablóny je členený na **kapitoly**: kapitolu pridáte, premenujete, posuniete alebo odstránite;
  body, informačné bloky a tabuľky pridávate priamo do kapitoly (nový bod sa už nepridáva na koniec protokolu).
- Tabuľka sa v editore upravuje ako celok: nadpis, stĺpce, spoločné nastavenia riadkov a riadky v mriežke
  (pevné hodnoty, piktogram, posun a odstránenie riadku); tabuľka sa posúva a presúva medzi kapitolami celá.
- Obrázky kapitoly sú priamo v kapitole. Pole „Kapitola“ pri bode odpadlo – bod patrí do kapitoly, v ktorej je; do inej ho presuniete voľbou „Presunúť do kapitoly…“ vedľa šípok.
- Šablóna si pamätá poradie kapitol aj prázdne kapitoly.

## v0.9.0-alpha.2
- Tlač: tabuľky a bloky sa nedelia cez stranu, pokyny zostávajú pri svojej tabuľke.
- Editor šablóny: tlačidlo **Náhľad protokolu** – vyskúšanie vypĺňania (nič sa neukladá) a náhľad tlače
  z aktuálneho, aj neuloženého stavu šablóny.

## v0.9.0-alpha.1
### Nové prvky protokolov
- **Informačný blok** – pokyny a upozornenia (odrážky, tučné písmo) v protokole aj v tlači.
- **Tabuľkový bod** – šablóna definuje tabuľky so stĺpcami (pevný text, obrázok/piktogram, číslo s jednotkou
  a pravidlom, OK/NOK, stav 0/1 s významom, text); každý riadok je kontrolný bod. Na tablete tabuľka, na mobile
  karta po riadkoch, v tlači tabuľka s rovnakými stĺpcami.
- **Podpisy podľa vzoru protokolov:** Skúšku vykonal a vyhodnotil (s pracovnou skupinou) / Skúšku kontroloval /
  Doklad kontroloval – meno, osobné číslo, dátum, podpis.
- **Výberová kontrola:** v šablóne sa zadá percento (napr. 5 %). Protokol sa pri vytvorení náhodne vyberie, pracovník
  vidí upozornenie, majster alebo kontrolór potvrdí kontrolu počas skúšky; bez nej nemožno protokol odovzdať.
  Majstri a kontroróri ju vidia v Mojich úlohách.
- **Osobné číslo** používateľa (správa používateľov, Nastavenia, hľadanie pri prihlásení, tlač).
- Tlač: rad vozidla z vozidla protokolu, celkové vyhodnotenie, sekcie ako nadpisy.

### Import
- Nová predloha: hárky Pokyny, Polia, Tabuľky; všetky typy polí a pravidlá v rozbaľovacích zoznamoch;
  nové stĺpce Pracovná skupina, Schválenie TK, Výberová kontrola %, Kontrolný bod TK, Tabuľka, Pevné hodnoty,
  Číslo bodu, Textový predpis, Stav 0/1 (význam a očakávaný stav) a technické údaje.
- Vzorom predlohy je protokol 660.8-808.P.01 Stierače, ostrekovače a ohrev čelného skla.

## v0.8.0-alpha.1
### Účet a PIN
- Nová prihlasovacia obrazovka: naposledy prihlásení na zariadení, hľadanie podľa mena alebo skupiny, výber podľa funkcie a pracovnej skupiny; potvrdenie „Prihlásiť sa / Nie som to ja“.
- Pri prvom prihlásení používateľa bez PIN-u aplikácia ponúkne jeho nastavenie (dá sa preskočiť, ponúkne sa len raz).
- Nová stránka Nastavenia (kliknutím na svoje meno v hlavičke): nastavenie, zmena a zrušenie vlastného PIN-u.

### Oprávnenia
- Stránka Používatelia je členená podľa roly (pracovníci a majstri ďalej podľa pracovných skupín) alebo podľa pracovnej skupiny; hľadanie, skrytie neaktívnych, „+ Pridať sem“ predvyplní rolu a skupinu.
- Administrátor môže používateľa natrvalo odstrániť (nie seba ani posledného administrátora); meno zostáva v histórii.
- Zakladanie, úprava a mazanie zákaziek a súprav patrí projektovému manažérovi a administrátorovi (pracovník TPV ich už nespravuje).

### Kontrolór TK
- Nová rola Kontrolór TK: nahlasuje chyby, potvrdzuje ich odstránenie alebo ich vracia na opravu, schvaľuje protokoly.
- Majster už chyby nepotvrdzuje – ostáva mu prideľovanie a úprava údajov.
- Stavy „Overené“ a „Uzatvorené“ sú zlúčené: potvrdením kontrolóra sa chyba uzatvorí.
  Staré chyby v stave „Overené“ sa zobrazujú ako uzatvorené.

### Schvaľovanie protokolov
- V šablóne sa nastavuje: bez schválenia / kontrolór schvaľuje celý protokol / kontrolné body TK.
- Pracovník odovzdá protokol na kontrolu; kontrolór ho schváli (uzatvorí) alebo vráti s poznámkou.
- Kontrolné body TK potvrdzuje kontrolór jednotlivo; zmena odpovede potvrdenie zruší.
- Tlač: riadok „Skontroloval TK“ a označenie potvrdených kontrolných bodov.

### Pracovné skupiny
- Administrátor spravuje skupiny a priraďuje do nich používateľov (stránka Používatelia).
- Šablóna a chyba môžu mať skupinu. Pracovník a majster vidia svoju skupinu, hlavný majster,
  kontrolór, TPV a PM všetky. Používateľ bez skupiny vidí všetko.
- Opravu chyby možno prideliť členom skupiny chyby.

### Moje úlohy a pripravenosť
- Stránka Moje úlohy s počítadlom v hlavičke (opraviť, doplniť vrátené, prideliť, potvrdiť, schváliť).
- Pripravenosť súprav na odovzdanie (hlavný majster, PM): neuzatvorené protokoly a otvorené chyby
  s kritickou/vysokou závažnosťou bránia odovzdaniu; ostatné chyby sú upozornenie.

### Reporty a šablóny
- Export nezhôd za vozidlo alebo celú súpravu, s odkazmi na fotky a so stavom riešenia podľa výstupného protokolu.
- V reporte chýb stĺpec „Potvrdil TK“.
- Šablóna eviduje, kto a kedy ju naposledy upravil.

## v0.7.0-alpha.1
### Používatelia a roly
- Prihlásenie výberom mena zo zoznamu (voliteľne s PIN-om); pri prvom spustení sa vytvorí administrátor.
- Roly: pracovník, majster, hlavný majster, projektový manažér, pracovník TPV, administrátor.
  Matica oprávnení je v `src/lib/permissions.ts` a prehľadne na stránke Používatelia.
- Stránka Používatelia (administrátor): pridanie, zmena roly, deaktivácia, PIN.
- Menu, tlačidlá a stránky sa zobrazujú podľa oprávnení; bez oprávnenia sa protokol dá len prezerať.
- Pilot: oprávnenia kontroluje aplikácia, nie server.

### Evidencia chýb
- Úprava údajov chyby (nálepka, súprava, vozidlo, miesto, kategória, závažnosť, popis) so záznamom zmien v histórii.
- Prideľovanie opravy konkrétnemu pracovníkovi, zmena pridelenia, filter „Len pridelené mne“.
- Technické posúdenie a navrhované riešenie (pracovník TPV).
- Kontrola „overuje iný pracovník“ podľa používateľa, nie podľa mena.

### Reporty
- Stránka Reporty s filtrom súpravy, obdobia a stavu.
- Excel chybovosti: súhrn podľa stavu, závažnosti, kategórie a súpravy + detail chýb s dátumami a dobou otvorenia.
- Excel protokolov: prehľad protokolov + zoznam všetkých nezhôd (NOK) s predpisom a nameranou hodnotou.

## v0.6.0-alpha.4
Opravy z revízie kódu. Prihlásenie (anonymné) a model oprávnení zostávajú bez zmeny.

### Ukladanie a dáta
- Protokoly sú v podkolekcii `trainsets/{id}/protocols`; súprava drží len prehľad `protocolIndex`.
  Odstraňuje riziko limitu 1 MiB a prepisovania práce kolegov na inej časti súpravy.
- Odpovede sa ukladajú po jednotlivých poliach (nie celý dokument) a textové polia s oneskorením,
  nie pri každom stlačení klávesu. Neuložená zmena sa uloží aj pri opustení poľa či stránky.
- Fotografie v protokoloch sa už neodosielajú opakovane pri každom uložení; zmenšujú sa v zariadení
  a idú cez offline frontu rovnako ako v evidencii chýb.
- Zapnutá offline cache Firestore; indikátor v hlavičke ukazuje Ukladám / Uložené / Offline / Chyba.
- Chyby čítania aj zápisu sa vždy zobrazia; neexistujúci záznam zobrazí hlásenie namiesto nekonečného načítavania.
- Mazanie súpravy, vozidla, protokolu, chyby a fotografie maže aj súbory v Storage.
  Mazanie súpravy odstráni aj jej evidované chyby (s potvrdením a rekapituláciou).
- Automatický prevod súprav zo staršieho formátu.

### Protokoly a šablóny
- Import z Excelu podporuje oficiálnu predlohu (hárok „Polia“) aj starší formát; chyby hlási s číslom riadka.
- Typ Defektoskopia (NDT) sa dá vyplniť po kusoch (metóda + výsledok); ukážková NDT šablóna sa dá uzatvoriť.
- Opakované body (počet opakovaní) sa rozbalia na samostatné polia.
- Editor šablón: všetky typy polí, tolerancia (cieľ, −/+), rozsah, hranice, možnosti výberu,
  metódy NDT, stav 0/1, povinnosť, N/A, pomocný text, číslo bodu, validácia pred uložením.
- Neúplné pravidlo sa nevyhodnotí ako NOK; porovnanie desatinných čísel je tolerantné na zaokrúhlenie.
- Každý protokol má kópiu šablóny – úprava alebo zmazanie šablóny nemení existujúce protokoly.
- Uzatvorený protokol je zamknutý; opätovné otvorenie vyžaduje dôvod a zapíše sa do histórie.
- Meradlá: zadávanie v protokole, kontrola pri režime „Povinné“, tlač v protokole.
- Prázdny text sa nepočíta ako vyplnený bod; povinné fotografie sa kontrolujú aj pri nepovinných bodoch s NOK.
- Tlač: nameraná hodnota s jednotkou, predpis, výsledok, meradlá, kto vyplnil/uzatvoril, dátum,
  miesto na podpis, fotodokumentácia, číslovanie strán.
- Úprava zákazky pracuje s konceptom – „Zrušiť úpravy“ zmeny naozaj zahodí.

### Evidencia chýb
- Číslo TK-RR-NNNN sa prideľuje pri uložení atomicky (transakcia nad počítadlom) – bez duplicít.
- Fotografie sa dajú odstrániť; nevznikajú duplicitné ani stratené fotografie.
- Meno pracovníka (zadané v hlavičke, uložené v zariadení) sa zapisuje do histórie;
  odstránenie nemôže overiť ten istý pracovník, ktorý ho vykonal.

### Technické
- Kód rozdelený do `pages/`, `components/`, `lib/`; odstránený mŕtvy kód a cyklický import.
- Pevné verzie závislostí (namiesto `latest`), `xlsx` 0.20.3 z oficiálneho zdroja SheetJS (oprava zraniteľností).
- `npm run build` spúšťa typovú kontrolu; pridané unit testy (Vitest) a Prettier; CI spúšťa kontrolu aj testy.
- Ovládanie: zvýraznený zvolený stav OK/NOK, viditeľný fokus, `alt` texty, desatinná čiarka pri meraniach.
