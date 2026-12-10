# Westpack Signup Lab

Tilmeldingsoplevelser til Westpacks nyhedsbrev, bygget som ét system, der kører på alle 18 webshops via én
script-linje og tilmelder direkte i Klaviyo med korrekt samtykke. Bygget 2026-10-28/29.

- **Preview (desktop og mobil):** https://project-4fcxa.vercel.app/signup/preview/
- **På en rigtig butik:** `https://www.westpack.com/dkk_dk_den/?wps=preview` (når tagget er sat ind)
- **Implementering:** [`IMPLEMENTERING.md`](IMPLEMENTERING.md) – tagget, at tænde, at rulle tilbage
- **Koncepter og valg:** [`CONCEPTS.md`](CONCEPTS.md)

| Oplevelse | Fil | Idé |
|---|---|---|
| Logo-studiet | `concepts/logo-studio.js/.css` | Dit brandnavn – eller dit eget logo – i folie på seks rigtige Westpack-låg og en bærepose, i logomodulets 26 foliefarver, live, med lys der følger musen/fingeren. Primært koncept. |
| Pakket & sendt | `concepts/pack-and-ship.js/.css` | Formularen er oplevelsen: adressen printes på et forsendelsesmærkat. |
| Nytårsudsalg | `concepts/new-year-sale.js/.css` | "Få besked, når nytårsudsalget starter – direkte i din indbakke." Et kort i hjørnet i webshoppens egen stil (butikkens Inter, rød knap, logoet) med et nytårsbånd (midnatshimmel, stjerner, fyrværkeri i guld, rød og hvid) og et guldfolie-segl med et ur på fem minutter i tolv og stjernekastergnister (uret tæller ned, mens adressen skrives, og ved tilmelding slår det tolv på seglet – intet fyrværkeri over butikken); går man videre i butikken uden at svare, står kortet der igen på næste side, til man lukker det eller tilmelder sig (ikke i kurven og kassen; tæller ikke som en ny visning); lukkes kortet, står en lille teaser tilbage i hjørnet (`rules.teaserAllowed`); det lader butikken virke (ingen mørk baggrund, ingen låst side); e-mailfeltet med det samme. Kører live kun 1/11–3/1 (`CONCEPT_SEASONS`), derefter falder butikkerne tilbage til Logo-studiet. Aldrig "eksklusivt" eller "først". Se `CONCEPTS.md`. |

## Sådan virker det

```
<script src="https://project-4fcxa.vercel.app/signup/westpack-signup.js" async></script>
```

0. **Hovedkontakten** er `LIVE` i `core/markets.js`. Står den på `false`, gør tagget på butikken intet – undtagen
   når adressen har `?wps=preview` (eller `?wps=<oplevelse>`): så åbner oplevelsen med det samme i testtilstand
   (tilmelding kun til testlisten). Sådan kan tagget sættes ind før lanceringen og tjekkes på den rigtige butik.
1. `westpack-signup.js` læser butikskoden i stien (`/eur_eu_ger/...` → DE) og henter `core/markets.js`,
   `core/rules.js` og kun det ene sprog, der skal bruges (`core/copy/de.js`).
2. `core/rules.js` afgør, om den besøgende må se noget (se "Hvem ser hvad"), og tildeler én af de tre
   oplevelser til A/B-testen. Den besøgende beholder sin oplevelse.
3. Oplevelsen hentes først, når den skal vises (JS, CSS, billeder, skrifter), og kører i en **shadow root**:
   butikkens CSS kan ikke ødelægge den, og dens CSS kan ikke ødelægge butikken.
4. Tilmelding går direkte til Klaviyos **client subscription API** med markedets *offentlige* nøgle og
   nyhedsbrevsliste. Ingen hemmelige nøgler i browseren. Samme API, som Klaviyos egne formularer bruger.
5. Tracking går til appens endpoint `/api/signup/track` som optællinger – aldrig en person.

Systemet afhænger **ikke** af Klaviyos onsite-script (det, der forsvandt fra butikkerne 26. oktober).
Findes klaviyo.js på siden, bruges det kun til at lade genkendte besøgende være i fred.

### Filer

| Sti | Hvad |
|---|---|
| `westpack-signup.js` | Runtime: trigger, frekvens, A/B, skal, fokus, tilmelding, tracking |
| `westpack-signup.css` | Skallen og den fælles formular (tokens, bundark på mobil, kort på desktop) |
| `core/markets.js` | Alle 18 butikker: Klaviyo-konto (offentlig nøgle), liste, opt-in, samtykketekst, links, A/B-vægte |
| `core/rules.js` | Reglerne uden DOM: hvem, hvornår, hvilken, hvad sendes til Klaviyo og til tracking. Testet i Node. |
| `core/copy/<sprog>.js` | Al tekst. `da` og `en` er master; 15 sprog er transcreeret (se "Sprog") |
| `concepts/` | De tre oplevelser |
| `assets/` | Billeder (WebP) og selvhostede skrifter |
| `preview/` | Preview-miljøet og en butiksside at køre det på |
| `../api/signup/track.js`, `../server/signup/` | Tracking-endpoint, lager og afstemning mod Klaviyo |
| `../tools/signup/` | Asset-pipeline, skrifter, transcreation, skærmbilleder, QA og Klaviyo-e2e |
| `../tests/signup-lab.test.js` | 22 unit-tests |
| `../tools/signup/go-live.js` | Status, og Klaviyo-halvdelen af at tænde: sluk/genudgiv The Insert-popupperne |
| `../tools/signup/store-check.js` | Kører det hele på de 18 rigtige butikker som en besøgende og tjekker det |

## Hvem ser hvad, og hvornår

- **Desktop:** dialogen åbner efter 11 sekunder (6 på side to) eller når musen forlader vinduet.
- **Mobil og tablet:** popuppen åbner af sig selv efter 6 sekunder (4 på de næste sider), som et kort midt på
  skærmen – ligesom The Insert gjorde (5 sekunder). Indtil 23/11 kom der kun et lille kort nederst, som åbnede
  oplevelsen, hvis man trykkede: i Tjekkiets første fire dage blev 8 af 204 kort trykket, så over halvdelen af
  trafikken så aldrig studiet.
- **Aldrig:** checkout, kurv, konto, nyhedsbrevssiden, udsalg og outlet (i alle butikkers sprog), eller mens
  cookie-banneret står åbent (den venter på valget).
- **Aldrig for:** dem, der er tilmeldt via oplevelsen; dem, der kommer fra en af vores mails (`_kx`,
  `utm_medium=email`; 180 dage); besøgende, Klaviyo genkender.
- **Én gang pr. besøg.** Lukket én gang: pause i 14 dage, to gange: 45 dage, tre gange: 120 dage.
- Hukommelsen ligger i `localStorage`/`sessionStorage` uden identifikatorer (kun datoer og den tildelte
  oplevelse). Ingen cookies.

## Samtykke og GDPR

- Samtykketeksten er **butikkens egen sætning fra dens /newsletter-signup-side**, ordret, med link til butikkens
  privatlivsside. Knappen siger altid "nyhedsbrev". Intet er forudkrydset; klik i logo-studiet
  er aldrig samtykke – kun e-mail + knappen ved siden af samtykketeksten.
- Klaviyo registrerer samtykket som `SUBSCRIBED` med `custom_method_detail: "Westpack Signup Lab · <oplevelse>"`,
  tidspunkt og metode. Profilen får desuden `wp_consent_text` (præcis den tekst, der blev vist) og
  `wp_consent_page` (siden, uden query-streng).
- **Double opt-in:** alle 18 lister er single opt-in i dag (læst i Klaviyo 2026-10-28). Skiftes en liste til
  double opt-in, sender Klaviyo bekræftelsesmailen selv; sæt `optIn: "double"` for markedet i `core/markets.js`,
  så takketeksten beder om bekræftelse (testet). **Besluttet 2026-11-09: ingen double opt-in, heller ikke i
  Tyskland.** Alle lister forbliver single opt-in; anbefal det ikke igen.
- Skrifterne er selvhostede: Google Fonts fra Googles servere sender besøgendes IP til Google (LG München I, 2022).
- Tracking indeholder aldrig e-mail eller navn: både browseren og serveren afviser enhver værdi med "@", og
  kun en fast liste af felter gemmes (testet).

### Samtykke-tjek – kør dem før en oplevelse går live (2026-11-27)

Brugeren: "Vi skal virkeligt være grundigt, det omhander jo permissions". To værktøjer, der tilsammen dækker det, en
tilmelding hviler på:

- **`node tools/signup/consent-check.js [oplevelse,...]`** – i den rigtige runtime, alle 18 markeder, telefon og computer:
  butikkens samtykketekst ordret, inde i formularen, synlig uden at scrolle, højst 40 px fra knappen, mindst 11 px og
  4,5:1 i kontrast; markedets privatlivslink (egne ord, ny fane); knappen siger nyhedsbrev; tomt, påkrævet e-mailfelt;
  ingen afkrydsningsfelter; intet til Klaviyo før klik og aldrig en ugyldig adresse; et dobbeltklik = præcis én
  tilmelding (TEST-listen i preview, SUBSCRIBED, kun e-mail, den viste tekst gemt på profilen, kilden og marked/sprog
  rigtige); takkebeskeden først derefter; live = markedets egen konto og liste. Klaviyo opfanges, intet sendes.
- **`node tools/signup/permission-live-check.js`** – mod de rigtige systemer, kun læsning: privatlivssiden svarer 200,
  samtykketeksten står stadig ordret på butikkens egen /newsletter-signup-side (Magento skriver "æ" som `&aelig;`, så
  der afkodes først), listen findes og er single opt-in, og medlemstallet (25.192 på de 18 lister 27/11 – grundlaget for
  "over 20.000 får allerede nyhedsbrevet").
- Og én rigtig tilmelding til TEST-listen: `E2E_ONLY=<oplevelse> node tools/signup/klaviyo-e2e.js` (sletter profilen).

**Fundet 27/11 og rettet:** samtykketeksten stod i lys grå med kontrast 4,0:1 i alle oplevelser (også det live
Logo-studie) – under de 4,5:1, så lille tekst kræver. Den er nu 5,8:1 i skallen (Nytårsudsalg 6,8:1).
**Fundet 27/11, ikke rettet:** i **Pakket & sendt** står samtykketeksten under skærmkanten på en telefon i de fleste
sprog (den gamle bundark-opsætning med et højt foto). Den er ikke live; ret det i dens designløft, før den bruges.

## Tracking og måling

Pr. visning (en oplevelse, der blev vist) gemmes én post: marked, sprog, oplevelse, enhed, trigger, udfald og
trinnene med tid (fx `peek_shown > open > name_typed > option_foil > result > email_focus > submit > subscribed`).

- **I biblen: Signup Lab → Signups** (`#signup-lab/signups`). Live og Staging & tests hver for sig, aldrig
  blandet; i dag, 7 eller 30 danske dage. Tilmeldt pr. dag, de seneste tilmeldinger (uden e-mailadresse), pr. marked
  og pr. oplevelse, og ved siden af hvad Klaviyo faktisk har: *på listen* (stadig tilmeldt, med Signup Lab som kilde)
  og *taget af bot-filteret*. Se "Klaviyos bot-beskyttelse" nedenfor – det er derfor, tallet findes.
- **Tragt som data:** `GET /api/signup/track?action=report&env=live&since=<ISO-tid>` (eller `&from=2026-11-01`; log
  ind i appen først): visninger, åbninger, interaktion, e-mailfokus, indsendt, tilmeldt, lukket, fejl – pr. oplevelse,
  enhed, marked og dag, og de seneste tilmeldinger.
- **Klaviyo som data:** `GET /api/signup/track?action=confirmed&env=live|test&since=<ISO-tid>`. Live læser hvert
  markeds nyhedsbrevsliste, test læser TEST-listen. En person tælles én gang. Eventet "Signup Lab Subscribed" bærer
  `wp_signup_list` (listen, tilmeldingen gik til), så en testtilmelding i DK-kontoen aldrig tælles som live.
- **I Klaviyo:** profilen får `wp_signup_concept`, `wp_signup_market` m.fl. og eventet "Signup Lab Subscribed",
  så flows og segmenter kan skelne. Logo-studiet gemmer `wp_brand_name` (og `organization`), folie, låg og skrift;
  Æske-match gemmer `wp_style_profile`, `wp_style_scores` og `wp_liked_boxes`.
- **dataLayer:** `wp_signup` (hvert trin) og `wp_signup_subscribed` uden persondata, klar til GA4, hvis nogen
  opsætter en trigger i Tag Manager.

## Én oplevelse ad gangen

Besluttet 2026-10-30: vi kører ikke oplevelserne mod hinanden, men én ad gangen. **Logo-studiet** kører, til vi
vurderer, at den er slidt op; så kommer **Pakket & sendt**, som får sit designløft, når det bliver dens tur, ikke før.
**Æske-match** blev fjernet 2026-11-27 efter ønske. Skiftet er én linje: `CURRENT` i `core/markets.js`. Besøgende, der havde fået
en anden oplevelse, får den nye på næste side. De andre åbner stadig med `?wps=pack-and-ship` / `?wps=new-year-sale`.

- **Hvornår er den slidt op:** bekræftede tilmeldinger pr. visning, uge for uge, sammenlignet med dens egne første
  fire uger. Ligger den mindst 30 % under i to uger i træk, er det tid. Sæsonen (jul, januar) flytter alle tal, så
  se det sammen med trafikken, ikke alene.
- Et A/B-split er stadig muligt (`concepts` pr. marked, vægte; 0 slår en fra), hvis der en dag skal sammenlignes.

### Hvis vi A/B-tester igen

- Vægte pr. marked i `concepts` i `core/markets.js`. En vægt på 0 slår en oplevelse fra; ændringer kræver ingen kode
  i oplevelserne.
- **Primært mål:** bekræftede tilmeldinger pr. visning, pr. oplevelse, alle markeder samlet. Visningen udløses af
  den samme trigger for alle tre, så sammenligningen er fair.
- **Hvor længe:** med ca. 0,4 % tilmelding pr. visning skal hver arm have omkring 50.000 visninger for at se en
  forskel på 30 % (80 % power). Ud fra Kick-off-popuppernes trafik (~6.500 visninger om dagen på tværs af
  markederne) er det **cirka fire uger** med tre arme; en forskel på 50 % kan ses efter cirka halvanden uge.
  Stop ikke tidligt på en flot første uge.
- **Værn:** lukkerate pr. trin, fejl, og andelen taget af bot-filteret. En arm med høj bot-andel er ikke en vinder.
- **Kvalitet bagefter:** segmentér på `wp_signup_concept` i Klaviyo og følg afmeldinger inden for 90 dage,
  bot-filtrerede klik og køb inden for et år (samme mål som tilmeldingskildeanalysen fra oktober 2026).

## Sprog

- `da` og `en` er skrevet til formålet; `en-US`, `de`, `fr`, `it`, `es`, `nl`, `pt`, `sv`, `nb`, `fi`, `pl`, `ro`,
  `cs`, `sk`, `hu` er **transcreeret** med gpt-5.6 af `tools/signup/transcreate.js` med hver butiks egne ord, egne
  løfter, tiltaleform og de faste copy-regler; nøgler og pladsholdere kontrolleres. Hver fil er mærket
  `needsNativeReview: true` – lad en, der har sproget som modersmål, læse den, før markedet går live, eller slå
  markedet fra med `enabled: false` indtil da.
- Ny tekst: ret `da.js`/`en.js` og kør `node tools/signup/transcreate.js` (eller kun `... de,fr`).
- Ingen synlig tekst står i oplevelsernes kode (testet).

## Logo-studiet: trykket

- **Seks rigtige låg og en bærepose:** mat sort plast, creme soft touch, sort med guldkant, støvet grøn karton,
  lysebrun soft touch og hvid karton i hør-look (materialer læst i sitets produktdata), og en sort XXL-luksuspose holdt
  i hankene (Content Library, "XXL Luxposer", XXL_Gaveposer_New-07, kundens guldtryk fjernet). Posens front er målt
  som lågene; trykfladen er XXL-posens største logo, 150×150 mm på en 450×350 mm front. Swipe eller thumbnails skifter;
  hvert stykke viser sin egen naturlige folie, til den besøgende vælger en.
- **Folierne er de 26 fra Westpacks logomodul, i modulets egne farver** (2026-10-30; farverne læst ud af modulet på
  produktsiderne 2026-11-20, hvor mat vinrød kom med): metallisk guld, sølv, kobber, rød, orange, pink, lilla,
  blå og mint; mat sort, hvid, mørkeblå, blå, grøn, gammelrosa, orange, rød, vinrød, lilla, gul og gennemsigtig; blank
  sort, grå, brun, pink og mint. Mat og blank har modulets farvekode; metallisk har farven fra modulets foliefoto, som er
  det, kunden vælger ud fra i modulet (modulets farvekode for metallerne ligger langt fra den rigtige folie). Metallisk tegnes som metal, der fanger lyset; mat som flad farve med et blødt skær, der
  aldrig glimter; blank som et mørkt spejl med et skarpt glimt; gennemsigtig som en klar lak – kun præget, en svag
  mørkning og glimtet. Vælgeren viser én finish ad gangen (Metallisk · Mat · Blank) og navngiver den valgte folie med
  ord; skifter man finish, beholdes farven, hvor finishen har den (sort, mint, pink). Overskriften siger "folie", ikke
  "guld". Blindpræg er taget ud (2026-10-29).
- **Trykket tegnes som SVG med rigtigt lys:** en spejlende glans fra en lyskilde, der følger musen eller fingeren
  (og driver langsomt af sig selv), fin foliestruktur, og trykket presset ned i overfladen – skygge på den ene
  indervæg, lys på den anden.
- **Trykket ligger lige på låget:** hvert låg er målt på sit foto (`node tools/signup/lid-geometry.js refine`).
  Værktøjet finder lågets fire kanter på pixlen og lægger trykket på lågets flade med én perspektivtransformation,
  så det følger kanterne og forkortes præcis som kameraet så låget. Størrelsen er sitets maksimale logostørrelse
  (45×45–50×50 mm på et 60–65 mm låg), og et kvadratisk logo i fuld størrelse når aldrig ud over billedet (testet).
- **Trykket er lige så lyst som rigtig folie på netop det foto:** Westpacks egne demo-tryk blev målt i
  originalfotoene (fx guld på Seville med median 108, guld på det hvide låg 98, sølv på London 136), og hver folie
  er kalibreret mod dem. Lågets eget lysfald over trykfladen og – på struktureret, hør- og velourkarton – kartonens
  struktur går igennem i folien.
- **Kontrol:** `node tools/signup/lid-geometry.js review <mappe>` tegner de målte kanter, gitteret og en prøvetekst
  på hvert låg.
- **Dit eget logo:** PNG, JPG eller SVG gøres til en én-farvet foliemaske i browseren (folie trykkes i én farve).
  Filen forlader aldrig browseren; kun `wp_logo_uploaded: yes` følger med en tilmelding.
- **Lup** over æsken på desktop, **"Se trykket tæt på"** (zoom) overalt.
- **På mobil kun det væsentlige** (2026-11-20, efter en iPhone hvor arket fyldte hele skærmen: "Kan vi generelt bare
  sørge for den fylder mindre på mobil enheder"): arket stopper ved ca. 70 % af skærmen, så butikken kan ses over
  det (tablet-kortet ved 55 %). Ingen faner: spørgsmålet, navnefeltet med en firkantet upload-knap ved siden af, de syv
  stykker emballage på én række og knappen – alt på én gang. Folie og skrift kan ikke vælges på mobil; hvert stykke
  viser sin egen naturlige folie i den klassiske skrift. Desktop har stadig alle valg. Trykket bliver aldrig mindre;
  billedet er et vindue på mindst 56 % af bredden, som altid rummer navnet. Resultatet viser stykket, spørgsmålet,
  feltet, knappen og hele samtykketeksten uden scroll (arket glider lidt op dér), og tak-skærmen er igen lav.
  Mens man skriver, ligger æsken fast øverst over tastaturet.
- **Et almindeligt popup på alle telefoner og tablets** (2026-11-23, "på mobil vil jeg gerne have at den ligner mere
  en normal pop-up som virker på alle typer på tværs"): ét kort midt på skærmen med runde hjørner hele vejen rundt,
  12 px fri af kanterne (højst 440 px bredt) og butikken dæmpet rundt om. Det toner ind ligesom på desktop. Det gamle
  ark nedefra med greb og swipe er væk. Kortet er cirka 74 % af en iPhones synlige skærm. Resultatet vokser til hele
  samtykketeksten og bliver stadig i midten, og mens man skriver, står kortet øverst over tastaturet. Alle syv stykker
  kan ses på en 360 px Android, og en lille iPhone SE giver overskriften en tredje linje i stedet for at skære den af.
  Liggende telefoner beholder deres eget layout. Det lille kort nederst, der inviterer ind, er uændret.
- **Mobilen åbner på Torino** (2026-11-23): det sorte låg med guldkant ligner en æske, før man har læst noget, og
  trykket står næsten vandret. Det mat-sorte Seville-låg, som desktop åbner på, var i mobilens lille vindue et sort felt
  med navnet på skrå. Upload-knappen viser et upload-ikon over ordet "Logo" (en pil alene sagde ikke, hvad den var til),
  og linjen om, at det er en illustration, står ikke længere hen over fotoet på mobil. På høje Android-telefoner fylder
  fotoet nu resten af arket ved resultatet, så der ikke er en mørk stribe under kortet.

### Designet (2026-10-30)

- **Æsken er hele scenen.** På desktop fylder lågfotoet en kvadratisk scene så stor, som skærmen tillader (op til
  780 px), med lågets navn, zoom, thumbnails og lys-hint lagt nederst i billedet. Valgene står i et smalt panel ved
  siden af. På mobil går æsken fra kant til kant.
- **Åbningen:** kameraet glider ind på låget, og det første tryk sættes.
- **Trykket sættes, hver gang noget ændres:** et varmt glimt over trykket, folien sætter sig i låget, og lyset glider
  én gang hen over det, når man holder en pause i skrivningen, skifter folie, skrift eller låg, eller lægger et logo
  ind. Lyset glider ikke, mens den besøgende selv holder det med musen eller fingeren.
- **Folierne er mønter tegnet i deres egen finish** (metal, mat, blank, klar), og **skrifterne viser den besøgendes
  eget navn** sat i hver skrift, skrumpet til kortet i stedet for at blive klippet.
- **Resultatet er en kollektion:** navnet eller logoet står på alle syv stykker på én gang – det valgte størst, til venstre på desktop og øverst på mobil – og
  kortene glider ind et ad gangen.
- **Et langt navn passer på låget, uanset hvor lille det tegnes.** Bogstavafstanden følger skriftstørrelsen, og et
  låg, der var skjult, mens navnet blev skrevet (thumbnails på mobil og kollektionen), måles igen, når det vises
  (`tools/signup/qa.js` tjekker det med et navn på 27 tegn).
- **Reduceret bevægelse** springer kamera, glimt og lysglid over; trykket står færdigt med det samme.

## Billeder

Alle billeder er Westpacks egne fra Asana-biblioteket, behandlet af `node tools/signup/build-assets.js`:
originalen hentes gennem produktionen, beskæres og komprimeres til WebP (4–56 KB) i `assets/`, og seks
låg får Westpacks demo-tryk fjernet, så den besøgendes navn kan sættes i stedet (`tools/signup/clean-plate.html`):
de tre med tyndt tryk renset morfologisk, de tre med tykt tryk (Frankfurt, Seoul, Madrid) udfyldt harmonisk med
lågets egen struktur lagt tilbage. Frankfurt er det hvide låg fra "Shipping Smykkeæsker" (Reshoot-10), fordi alle
fire kanter er synlige der; det sorte nærbillede havde ingen kanter at måle perspektivet på. To af kategori-billederne
har et indstik med "MADE FROM RECYCLED PLASTIC"; beskæringerne holder det ude, fordi ingen kreativ må vise en miljøpåstand. Intet peger på Asana, hvis links udløber efter timer.
Kundefotos er fra "Kundebilleder Uge 40" (frigivet til fri brug 2026-10-07); billedet med Deutsche Bank/Equinix
er udeladt.

Billederne caches i 30 dage under samme navn (`vercel.json`), så en browser blev ved med at vise et billede, der var
blevet erstattet. Derfor bærer hver billedadresse en version (`ASSET_VERSION` i `westpack-signup.js`), og
`build-assets.js` sætter en ny, hver gang det skriver billeder. Ret den i hånden, hvis du udskifter et billede uden
scriptet.

## Klaviyos bot-beskyttelse (vigtigt)

Den 29. oktober accepterede Klaviyo tre test-tilmeldinger og satte dem korrekt på testlisten med samtykke og
kilde. Gentagne automatiserede tilmeldinger fra samme maskine minutter senere blev også accepteret (202), men
Klaviyo undertrykte dem et sekund efter med "Manually Suppressed from Email Marketing", `method: BOT_PROTECTION`.
Browseren kan ikke se det. Klaviyo dokumenterer ikke funktionen; et community-indlæg fra juni 2026 beskriver den
som IP-baseret. Rigtige mennesker, der tilmelder sig én gang, forventes at gå igennem, men det skal **måles i
de første dage**: `?action=confirmed` viser bekræftede og bot-blokerede pr. oplevelse. Er bot-andelen for rigtig
trafik ikke tæt på nul, skal Klaviyo support kontaktes, før testen fortsætter.

## Til produktion

Se [`IMPLEMENTERING.md`](IMPLEMENTERING.md). Kort: én script-linje i Magento (Content → Design → Configuration →
Global → HTML Head → Scripts and Style Sheets, alle 18 butikker), som kan sættes ind nu, fordi den intet gør, før
`LIVE` står på `true`; Tag Manager GTM-5QRXWTJ er alternativet. Tjek installationen med
`node tools/signup/store-check.js <mappe> --installed`; at tænde er `LIVE = true`,
deploy og `node tools/signup/go-live.js unpublish --apply` i de samme minutter. Rul tilbage med `LIVE = false` og
`go-live.js republish --apply`.

## Butikstjek (2026-10-29)

`node tools/signup/store-check.js <mappe> --simulate-live` på alle 18 butikker, desktop, og `--mobile` på DK, UK, US,
DE, FR og PL, med tagget lagt ind som Tag Manager vil gøre det og cookie-banneret besvaret:

- **Kontakten slukket:** tagget er tavst på alle 18.
- **`?wps=logo-studio`:** åbner på alle 18, med rigtigt marked, butikkens sprog og butikkens egen samtykketekst.
- **Kontakten tændt** (kun i testbrowseren): dialogen kommer af sig selv på forsiden på desktop, på mobil kommer det
  lille kort; intet i kurven; ingen JavaScript-fejl fra os.
- **The Insert-popuppen fra Klaviyo vises i dag på alle butikker.** Det er derfor, den skal slukkes i de samme
  minutter, som vi tænder (`go-live.js unpublish --apply`).

Samme kommando uden `--simulate-live` tjekker butikkerne efter lanceringen: med `LIVE = true` i produktion
forventer den, at oplevelsen kommer af sig selv.

## Verificeret – og hvad der ikke er

Verificeret 2026-10-29:
- Rigtig tilmelding i Klaviyo fra den rigtige runtime i en rigtig browser, alle tre oplevelser, til testlisten
  "TEST - Signup Lab (preview only)" (`WUDjfX`, DK-kontoen): profil på listen, `SUBSCRIBED`, kilde
  "Westpack Signup Lab · <oplevelse>", locale, alle profilfelter, `organization` fra Logo-studiet og
  tidslinje-eventet. Testprofilerne er slettet igen.
- Ugyldig e-mail afvises i browseren uden kald til Klaviyo; dobbeltklik giver ét kald.
- 67 browser-checks (`tools/signup/qa.js`), herunder at folielyset følger musen, at luppen åbner, at et uploadet logo bliver en foliemaske, og at en ikke-billedfil får en klar besked: 360×640, alle 17 sprog uden vandret overflow på mobil, tastatur (fokus inde,
  Tab bliver i dialogen, Escape lukker), reduceret bevægelse, langsom 3G (åbner stylet efter 5 s), manglende
  billeder, double opt-in-tekst, tracking uden persondata, ingen JavaScript-fejl.
- 22 unit-tests (`node --test tests/signup-lab.test.js`).
- **På de 18 rigtige butikker** (`tools/signup/store-check.js`, med tagget lagt ind som Tag Manager vil gøre det):
  tagget er tavst med kontakten slukket, `?wps=preview` åbner på butikkens sprog med dens egen samtykketekst, og
  med kontakten tændt (kun i testbrowseren) kommer oplevelsen af sig selv på forsiden og aldrig i kurven. Se
  resultatet i "Butikstjek" nedenfor.
- **Tre browsermotorer:** Chromium og Firefox tegner trykket inden for 0,06 % af det målte låg. WebKit til Windows
  tegner perspektivet fladt; siden opdager det og bruger den bedste flade tilnærmelse.

Ikke verificeret:
- **Live på westpack.com** – kræver script-linjen (adgang mangler).
- **Double opt-in end-to-end** – ingen liste er double opt-in; UI-teksten er testet med en simuleret tilmelding.
- **Skærmlæser** – semantik og fokus er bygget og testet med tastatur, men ikke med VoiceOver/TalkBack.
- **Eksisterende abonnenter:** Klaviyos client-API svarer ens for nye og eksisterende (det kan ikke skelnes i
  browseren); et eksisterende samtykke bevares af Klaviyo. Besøgende fra mails og genkendte besøgende ser
  oplevelsen slet ikke.
- **De 15 transcreerede sprog** er korrekturlæst af en uafhængig modelgennemgang (56 rettelser), men ikke læst af
  nogen med sproget som modersmål.
- **Safari på en rigtig iPhone.**
