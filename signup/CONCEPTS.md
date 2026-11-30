# Signup Lab – koncepter, vurdering og valg

Skrevet 2026-10-29. Ti grundlæggende forskellige interaktionsformer, vurderet efter briefens syv kriterier.
De tre valgte blev bygget færdigt (se `README.md`); Æske-match blev fjernet igen 2026-11-27 efter ønske, så
Logo-studiet og Pakket & sendt er tilbage.

## Det vi vidste på forhånd (Westpacks egne tal)

- Popups konverterer **0,2–0,9 %** af dem, der ser dem. "Always on sale"-flyouten 1,7–2,2 % (med tilbud).
- Den gamle **quiz-popup gav de bedste abonnenter** (9 % købte inden for et år mod 6 %; 11 % afmeldte inden for
  90 dage mod 18 %), men konverterede kun **0,46 %**.
- **The Insert** (æske, der åbnes i tre trin) viste prisen for et klik foran e-mailen: kun **4–7 %** trykkede
  "åbn æsken". Uden for Frankrig lå den på niveau med Kick-off (−1 %, interval −29 % til +37 %).

Konsekvensen for designet: **oplevelsen skal starte i første billede** (ingen "start"-knap), resultatet vises
**før** der bedes om noget, og e-mailen skal stå lige ved siden af toppen af nysgerrigheden. Vild interaktion,
der kommer foran værdien, giver færre tilmeldinger, ikke flere.

## De ti koncepter

| # | Koncept | Interaktion | Kort |
|---|---|---|---|
| 1 | **Logo-studiet** ("Folieprøven") | Skab | Skriv dit brandnavn, se det i guld/sølv/rosa/old rose/hvid/sort på et rigtigt Westpack-låg – live, lagt lige på låget i dets eget perspektiv. |
| 2 | **Æske-match** | Swipe | Tinder for emballage: seks rigtige æsker, hjerte eller nej tak, og ud kommer en emballageprofil i procent. |
| 3 | **Pakket & sendt** | Formularen *er* oplevelsen | Forsendelsesmærkatet på en rigtig postæske printer din adresse, mens du skriver; tilmelding = stempel, tape, afsendt. |
| 4 | Æsketypen | Quiz | Tre billedspørgsmål om dit brand, et lidt absurd personlighedsresultat med en rigtig æske. |
| 5 | Unboxing | Åbn | En æske, man selv løfter låget af med fingeren, og som afslører nyhedsbrevet. |
| 6 | Brand vibe check | Moodboard | Vælg tre billeder, der ligner dit brand; få emballage, der matcher. |
| 7 | Æsken der taler | Karakter | En smykkeæske, hvis låg bevæger sig som en mund, og som kommenterer, at den er en popup. |
| 8 | Gæt finishen | Visuel udfordring | Ekstreme nærbilleder af folie, velour og karton – gæt materialet, se hele æsken. |
| 9 | Live fra produktionen | Skrab/afslør | Visk "dug" af billeder og afslør rigtige kunders logo-æsker én efter én. |
| 10 | Smykkekast | Mini-spil | Fang faldende smykker i den rigtige æske på 20 sekunder; få en titel. |

## Vurdering (1–5, 5 er bedst)

| # | Koncept | Effekt på relevante tilmeldinger | Forstås hurtigt | Originalitet / wow | Relevans for B2B-kunder | Mobil | Gennemførlighed | Kan testes og optimeres | **Sum** |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Logo-studiet | 4 | 5 | 5 | 5 | 4 | 4 | 4 | **31** |
| 3 | Pakket & sendt | 4 | 5 | 4 | 3 | 5 | 5 | 5 | **31** |
| 2 | Æske-match | 3 | 5 | 4 | 4 | 5 | 4 | 5 | **30** |
| 4 | Æsketypen | 3 | 3 | 3 | 4 | 4 | 4 | 4 | 25 |
| 9 | Live fra produktionen | 3 | 4 | 4 | 4 | 4 | 3 | 3 | 25 |
| 6 | Brand vibe check | 3 | 3 | 3 | 4 | 3 | 4 | 4 | 24 |
| 7 | Æsken der taler | 2 | 4 | 4 | 2 | 4 | 4 | 3 | 23 |
| 5 | Unboxing | 2 | 4 | 3 | 3 | 4 | 4 | 3 | 23 |
| 8 | Gæt finishen | 2 | 3 | 4 | 3 | 4 | 4 | 3 | 23 |
| 10 | Smykkekast | 1 | 4 | 5 | 1 | 3 | 3 | 2 | 19 |

## Hvorfor de tre

**1 Logo-studiet – det primære koncept.** Logotryk er kerneforretningen, og intet er mere relevant for et
smykkebrand end at se sit eget navn i guld på en rigtig æske. Det forstås på et sekund ("Skriv dit brandnavn"),
resultatet er personligt og vises uden e-mail, og navnet gemmes som `organization` på profilen, så den, der
tilmelder sig, er en kvalificeret B2B-kontakt. Lågene er Westpacks egne nærbilleder med demo-trykket fjernet, og
finishes er præcis dem, logotryk-siden lister. Risiko: to handlinger før e-mail (skriv, "Det ser godt ud").
Den er holdt så lille som muligt.

**3 Pakket & sendt – det radikale alternativ.** Briefens eget spørgsmål: konverterer en kort, stærk oplevelse
bedre end interaktion først? Her er intet trin før e-mailfeltet; selve tilmeldingen er belønningen (stempel,
tape, poststempel med dagens dato). Den tester hypotesen "friktion koster mere end wow tjener" direkte. Mindst
relevant som indhold, men den mest ærlige test af formen.

**2 Æske-match – det tredje, reelt forskellige (fjernet 2026-11-27).** Swipe er den mest mobil-native interaktion, der findes,
viser seks rigtige æsker (aktiv brug af biblioteket) og giver en profil, der gemmes på profilen
(`wp_style_profile`, `wp_liked_boxes`) til senere, relevante mails. Den ligger tættest på quizzen, som gav de
bedste abonnenter, men med ét tryk pr. kort i stedet for spørgsmål.

**Fravalgt:** Æsketypen (4) overlapper W44-mailen "Æsketype-testen" og quizzen, der konverterede 0,46 %.
Unboxing (5) er i praksis The Insert, og den er målt. Vibe check (6) er et langsommere Æske-match. Æsken der
taler (7) og Gæt finishen (8) har humor, men ingen værdi for den besøgende. "Live fra produktionen" (9) er
stærkt bevis, men ikke personligt – det er i stedet blevet bevis-striben i Logo-studiet. Smykkekast (10) har
størst wow og mindst relevans: et spil, der lærer folk at fange smykker, sælger ikke emballage.

## Anbefaling

- **Mest kommercielt:** Logo-studiet. Det sælger kerneydelsen og kvalificerer kontakten.
- **Størst wow:** Logo-studiet – dit eget navn i folie på et rigtigt låg er det, folk vil vise kollegaen.
- **Test først:** alle tre samtidigt, ligeligt fordelt (det er standardopsætningen). Hvis trafikken er for lille
  til tre arme, så Logo-studiet mod Pakket & sendt: de to står for de to modsatte hypoteser (personlig skabelse
  mod nul friktion), og svaret fortæller, hvilken vej næste koncept skal gå.
- Forvent ærligt, at Pakket & sendt giver flest tilmeldinger pr. visning og Logo-studiet de mest relevante. Det
  er derfor, målingen også følger kvaliteten (se README, "A/B-test").

## Nytårsudsalg (2026-11-27)

Brugerens idé: "Tilmeld dig og få besked når nytårsudsalget starter direkte i din indbakke ... sådan 10. dec agtigt, når
vi lige er totalt ovre det her bf" – som en selvstændig oplevelse ("en specifik og separat"). Kode:
`concepts/new-year-sale.js/.css`, preview: "New Year sale" i Lab'ens Preview eller `?wps=new-year-sale` på en butik.

- **Ét løfte, sagt ligeud:** "Få besked, når nytårsudsalget starter – direkte i din indbakke." Første billede er
  overskriften, e-mailfeltet, knappen og butikkens egen samtykketekst – intet før e-mailen. Knappen siger stadig
  "Tilmeld nyhedsbrevet": det er nyhedsbrevet, de siger ja til.
- Efter tilmeldingen: "Vi skriver, når nytårsudsalget starter." Kortet går selv efter syv sekunder.
- **Aldrig "eksklusivt", "først", "før alle andre", "VIP" eller "early access"** (brugeren: "vi ikke siger eksklusivt
  nytår på email for det er det ikke"). Udsalget ligger i butikken for alle; mailen siger bare, hvornår det starter. En
  test fejler, hvis et af de 17 sprog siger det.
- **Den kan ikke stå forkert:** live kører den kun 1. november – 3. januar (`CONCEPT_SEASONS` i `core/rules.js`). Står
  Control stadig på den 4. januar, viser butikkerne Logo-studiet af sig selv, for "når det starter" er ikke sandt, når
  det er startet. Preview viser den alle dage.
- **Et kort, ikke en dialog** (30/11, brugeren: "den her pop up virker meget stor, kunne man gøre den lidt mindre, mere
  kreativ så den er knapt så intrusive"). Den store dialog med mørk baggrund (27/11) blev erstattet af et kort i hjørnet
  på en computer (384 px, 12–16 % af skærmen) og nederst på en telefon. **Butikken virker imens**: ingen mørk overflade,
  siden låses ikke, og kortet tager ikke fokus (butikkens søgefelt beholder det) – skallens ikke-modale kort
  (`modal: false` i oplevelsens definition; Logo-studiet og Pakket & sendt er stadig dialoger). Kortet ligger under
  butikkens cookie-knap (Cookie Informations #Coi-Renew, z-index maks.) og løfter sig fri af den, så samtykkevalget altid
  kan ses og nås; chat-boblen (z-index 5000) ligger under kortet, mens det er fremme – at løfte et telefonkort over den
  satte det midt på skærmen.
- **On brand** (30/11, brugeren: "kan vi visuelt gøre det mere on brand"): Westpacks egen webshop, aflæst på den live
  butik – hvidt kort, Inter, næsten sorte fede overskrifter med stram spatiering, butikkens rød #D10A11 (mørkere #C30910)
  til den tynde streg langs toppen (som den røde streg øverst på westpack.com) og knappen, felter med kant #E0E0E0 og 6 px
  hjørner, butikkens eget logo (`assets/brand/westpack-logo.svg`, hentet fra butikken) og dens grønne #449A0F ("✓ Klar
  til at bestille online") til takken. Ét objekt gør det til nytår: et segl i rød folie – brandets rød, logomodulets
  metalliske rød – med det kommende år (november–december: næste år), der "stemples" ned på kortet, når det kommer, og
  glimter af og til, med lidt konfetti ved siden af. Ved tilmelding vender seglet sig, og lidt konfetti falder over kortet.
  På computer står "Westpacks nyhedsbrev" over overskriften; på telefon siger knappen og samtykketeksten det. Telefonens
  konfetti står stille; ved "reduceret bevægelse" står alt. (Samme dag først i Lab'ens creme/grøn – den blev skiftet ud.)
- **Samme skrift som butikken** (30/11, brugeren: "Vi skal sikre os at vi bruge samme skriftype"): butikkens Inter er en
  variabel skrift i vægtene 400–700 (aldrig 800). På butikken bruger kortet butikkens eget "Inter"; Lab'ens Preview og
  alle andre sider bruger de samme filer, hentet fra westpack.com og selv-hostet som "WPS Inter" (`tools/signup/fetch-fonts.js
  --inter`, byte for byte som butikkens).
- **Mere spræld** (30/11, brugeren: "den blender nærmest ind med sitet ... lidt mere spræld, men fint med logo"): et
  festligt bånd i butikkens rød øverst med logoet uændret på en hvid fane, guld- og hvid konfetti, små glimt og et lysskær,
  der glider over; seglet i guldfolie stemplet ned over båndets kant med et pop af konfetti, når det lander; en guldkant
  mellem bånd og hvidt; knappen glimter af og til. Overskriften bryder uden om seglet (målt i alle 17 sprog: ingen tekst
  på seglet). Telefonen beholder båndet og poppet, ikke det, der bevæger sig hele tiden.
- **Nytårsstemning** (30/11, brugeren: "kan vi give den lidt mere nytårs vibe"): båndet er nu nytårsnat i stedet for
  rødt – en midnatshimmel med stjerner, varmet nedefra af butikkens rød, og fyrværkeri i guld, rød og hvid (en raket
  stiger, et gnistrende bundt springer ud, glimmer efter). Logoet står uændret på sin hvide fane; seglet i guldfolie har
  fået stjernekastergnister, der drejer langsomt rundt om det. Nytår, ikke jul: ingen grantræer, sne eller nisser.
  Telefonen får én runde fyrværkeri, når kortet kommer, og så står himlen stille; ved "reduceret bevægelse" står
  udspringene stille, halvt tændt, uden raketter. Stadig ingen tekst på seglet i alle 17 sprog.
- **Et ur, ikke et årstal** (30/11, brugeren: "et badge kunne være fint, men at der står 2027 syntes jeg er skod"):
  seglet er et ur præget i guldfolien, der står på fem minutter i tolv – nytårsnattens sidste minutter og kortets løfte
  (du får besked, når det starter) uden et ord, der skal oversættes. En stjerne står, hvor tolv ville stå. På computer
  tikker en sekundviser i butikkens rød; ved tilmelding går viserne til tolv, sekundviseren træder til side, og seglet
  slår (et lille pulsslag med et blus af gnisterne) i stedet for at vende sig. Det ældre punkt ovenfor om "det kommende
  år" gælder ikke længere.
- **Teaseren i hjørnet** (30/11, brugeren: "en teaser som ligger dernede i hjørnet hvis man lukker pop-uppen"): lukkes
  kortet uden svar, bliver en lille midnatsfane med seglet og én linje (`peek` i teksterne) stående nederst til venstre,
  hvor kortet var – ét tryk åbner kortet igen med hele samtykketeksten. En lukning betyder "ikke nu"; kortet selv holder
  sig væk i sin pause (14/45/120 dage), og teaseren er vejen ind imens, uden at kortet kommer af sig selv. Reglerne
  (`rules.teaserAllowed`, kun for oplevelserne i `TEASER_CONCEPTS` – i dag kun Nytårsudsalg): den hører til den seneste
  lukning og står på de næste sider, så længe pausen løber; dens × fjerner den, til kortet er vist og lukket igen; aldrig
  efter en tilmelding, for en der kom fra en mail eller er kendt af Klaviyo, og aldrig i kurv/checkout. Den løfter sig fri
  af cookie-knappen og er smal nok til at lade chat-boblen til højre være. Tælles én gang pr. besøg (ikke pr. sidevisning);
  i biblen tælles den for sig – den er ikke en ny "Shown", og tilmeldinger gennem den står under "Signed up".
  Prøvet på DE computer, DK iPhone og en 360 px Android: kort → luk → teaser; næste side: teaser, intet kort; tryk → kortet;
  luk → teaser igen; × → væk; næste side: ingenting.
  **Ét lille kort, ikke to** (30/11, brugeren med teaseren og Lab'ens gamle grønne telefonkort side om side: "Kan de
  ikke være ens"): for en oplevelse med en teaser er det lille kort altid teaseren – `showPeek` viser den, og Preview
  tilbyder ikke "Phone card first" for den. Det grønne kort vises ikke på butikkerne længere (telefoner får selve
  oplevelsen efter 6 s siden 23/11); Preview siger det nu om de andre oplevelser.
- **Uret tæller ned, og det slår tolv over butikken** (30/11, brugeren: "kan vi gøre noget sygt"). Mens adressen skrives,
  fyldes en ring af guldlys om seglet med uret for hvert bogstav, og minutviseren tikker et helt minut ad gangen fra fem
  i tolv; er adressen hel, står den på et minut i tolv, og ringen er lukket og gløder. (Først flyttede viseren sig en
  grad pr. bogstav, og brugeren så intet: "Der sker ikke noget med uret når jeg skriver". En bevægelse skal kunne ses i
  Lab'ens 66 %.) Selve
  tilmeldingen slår tolv: viserne går op, og – kun når Klaviyo har taget imod – falder natten over butikken i et par
  sekunder, en raket stiger fra seglet, springer ud, og gnisterne flyver ud og lægger sig som butikkens eget logo (mærket
  i butikkens rød, navnet i hvidguld), står og falder som glimmer, før lyset kommer tilbage (~3,9 s, `finale()`). Det
  ligger under kortet og over butikken med `pointer-events: none`, så intet på siden er i vejen, og fjerner sig selv; ved
  "reduceret bevægelse" sker kun viserne. Logoet er butikkens egne stier fra `assets/brand/westpack-logo.svg`, kopieret
  ind i koden, fordi et lærred ikke må aflæse et billede fra et andet domæne (en test holder dem ens). Målt: 60 billeder
  i sekundet på computer og telefon; en telefon på en fjerdedel af CPU'en holder medianen med enkelte tunge billeder.
  Kortets egen konfetti ved tilmelding er taget ud – det her erstatter den. Playwrights skærmbilleder viser natten
  lysere, end den er; mål pixlen (hvid side under natten: ca. 72,73,83).
- **Cookie-knappen kan komme efter kortet** (DE, computer, 30/11): kortet lå over Cookie Informations knap én gang ud af
  fem, fordi knappen dukkede op, efter kortet havde målt. Kortet måler nu igen hvert sekund, mens det er fremme, og
  løfter sig fri inden for et sekund (prøvet ved at tage knappen ud og sætte den ind igen).
- Målt på de rigtige butikker 30/11: computer 384 px bred (14–17 % af skærmen), telefon 49–58 % af højden uden mørk
  baggrund; intet overlap med cookie-knappen.
- Teksterne er gpt-5.6's, ingen modersmålslæsning endnu.
