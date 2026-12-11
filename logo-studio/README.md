# Logo studio

En side på webshoppen, hvor kunden vælger en smykkeæske, gaveæske eller bærepose og skriver sit navn eller lægger sit
logo ind. Navnet eller logoet bliver præget i folie direkte på butikkens eget produktfoto af varen. Westpacks demotryk
er fjernet fra fotoet, og kundens tryk ligger i lågets perspektiv og lys. Kunden ser stemplet blive presset ned, kan
skifte folie og kan se sit logo på hele kollektionen på én gang. Bestillingen sker bagefter på varens egen side, i
logomodulet.

## Det, kunden ser, kan produceres

Alle valg kommer fra logomodulet på varens egen produktside, det samme som bestillingen bruger:

- **Placeringer**: udenpå låget, indeni låget, for- og bagside, kun dem varen har.
- **Logostørrelse**: varens største logo (fx 70 × 70 mm på Boston ECO til halskæde) og den mindste kliché (5 mm).
  Logoet kan ikke trækkes uden for trykfeltet.
- **Folier**: præcis de folier, varen kan få.
- **Pris, mindste antal og produktionstid** med nyt logo.

Logoet vises, som en kliché kan trykke det: én farve og skarpe kanter. Et uploadet logo bliver tjekket for flere
farver, farveovergange og meget tynde streger og mellemrum. Grænserne er almindelige retningslinjer for foliepræg,
ikke Westpacks egne. Et navn, der skrives i studiet, bliver ikke tjekket, fordi det sættes i studiets egne skrifttyper.
Siden afviser aldrig et logo. Den gentager i stedet webshoppens eget løfte: grafikerne tjekker hvert logo og retter det
gratis, og kunden får en digital korrektur før produktion.

Et uploadet logo behandles på kundens egen enhed og sendes ingen steder.

## Sådan bliver det til på fotoet

1. **Lågets flade er målt op** på et studiefoto af hver serie (`data/photos.json`). Hjørnerne er angivet groft og
   derefter snappet til de rigtige kanter, og trykfeltet kontrolleres mod demotrykket.
2. **Demotrykket fjernes i browseren.** De pixels, der afviger fra lågets egen farve, bliver fyldt op fra den
   omgivende flade, og fladens egen tekstur lægges tilbage ovenpå.
3. **Folien kalibreres mod demotrykket.** Demotrykket er rigtig folie i præcis det lys, så kundens folie bliver lige så
   lys som det.
4. **Kundens tryk lægges på** med én perspektivtransformation og lag:
   - folien;
   - fladens eget lys og struktur;
   - et lysglimt, der følger musen;
   - en præget kant.

Fotoet hentes gennem `/api/logo-studio/photo`, fordi butikkens billed-CDN ikke tillader, at en side læser pixels fra
dets billeder (ingen CORS). Ruten henter kun produktfotos fra `westpack.b-cdn.net/media/catalog/product/`.

## Hvad der er med nu

23 familier har et opmålt foto: 20 smykkeæskeserier, luksusbæreposen, Monaco ECO og luksusgaveæsken med
magnetlukning. Disse er ikke med endnu:
- velouræskerne Sofia, Bombay, Baltimore og Montreal, der trykkes indeni låget;
- de runde Melbourne og Paris;
- Copenhagen og Copenhagen Open.

Hver familie har i dag ét foto, i den farve og størrelse fotoet viser. Vælger kunden en anden farve eller størrelse,
står der under navnet, hvad fotoet viser. Trykket, folien og målene følger altid den valgte vare.

**Næste skridt:** Westpack fotograferer hver serie fra samme vinkel. Derfor kan lågets hjørner overføres fra
referencefotoet til fotoene af de andre farver og størrelser, så kunden ser præcis den valgte farve.

## Sådan kommer siden på webshoppen

1. Opret en CMS-side i Magento med URL-nøglen **`logo-studio`**. Signup Lab viser sig ikke på den adresse.
2. Vælg layoutet "1 kolonne".
3. Indholdet er én HTML-kodeblok med denne linje:

```html
<div id="westpack-logo-studio"></div><script src="https://project-4fcxa.vercel.app/logo-studio/embed.js" async></script>
```

Forhåndsvisning: https://project-4fcxa.vercel.app/logo-studio

## Opdatering af varerne

```
node tools/logo-studio/build-catalogue.js [--popularity=<fil.json>]
node tools/logo-studio/sample-colours.js
node --test tests/logo-studio.test.js
```

- `build-catalogue.js` læser butikken og logomodulet (ca. 10 minutter).
- `sample-colours.js` aflæser varernes farver fra produktfotoene (farveprikkerne).
- `node tools/logo-studio/measure-photos.js --review=<mappe>` måler fotoene op igen ud fra de grove hjørner i
  `tools/logo-studio/photo-corners.json`. Gennemsynsbillederne viser lågets net og det gule maks-felt, som skal ligge
  over demotrykket. Et nyt foto af en serie får nye grove hjørner, aflæst på et net med 5 % mellem linjerne.

Mappen indeholder stadig den første udgave af studiet i 3D (`scene.js`, `textures.js`, `vendor/`). Siden bruger den
ikke.
