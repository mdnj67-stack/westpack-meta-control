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

331 af 691 varianter (model × farve) vises på deres **eget** foto, fordelt på 29 af 32 familier (11/12/2026). Hver
variant er målt op på sit eget produktfoto, og hver måling er gennemgået af en anden agent på fuld størrelse: rigtig
farve og størrelse, nettet på trykfladen, og intet spor af demotrykket efter rensningen. 200 målinger blev smidt ud i
gennemgangen, mest fordi rensningen efterlod et spor. De kommer tilbage, når rensningen bliver skarpere.

Vælger kunden en variant uden eget foto, vises det nærmeste: samme farve i en anden størrelse, ellers samme størrelse
i en anden farve. Under navnet står der, hvad fotoet viser. Trykket, folien og målene følger altid den valgte vare.

Endnu uden foto: Copenhagen ECO, Paris og Baltimore. Få varianter har foto i Monaco ECO (3/31), Santorini ECO (3/18),
Luksusgaveæsken med magnetlukning (3/24), Melbourne ECO (1/15) og Rome ECO (4/19).

**Næste skridt:** en skarpere rensning, som er klar men ikke sat i drift. Den var bedre på 49 af 72 testfotos og ringere
på ingen, men 45 % langsommere. Derefter en ny gennemgang af de udsmidte varianter.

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
- Fotoene måles op med `tools/logo-studio/photo-kit.js`. Hver familie har sin egen fil i `tools/logo-studio/families/`
  med en status pr. variant: ok, tvivlsom eller sprunget over, med grunden. Kun ok kommer med på siden.
  - `gallery --family="Boston ECO"`: alle varianters fotos som kontaktark.
  - `transfer --family=...`: overfører referencefotoets hjørner til det tilsvarende foto af hver anden variant.
  - `grid --p=<foto>`: et net med 5 % mellem linjerne, til at aflæse hjørner med øjet.
  - `refine --file=...`: snapper aflæste hjørner til kanterne.
  - `qa --file=... --out=<mappe> [--full]`: renser og præger hvert foto med sidens egen kode, så det kan bedømmes.
  - `merge [--dry]`: samler familiefilerne i `data/photos.json`. Den afviser et foto, der ikke er variantens eget, og
    et trykfelt, der afviger fra logomodulet.
  - `LOGO_STUDIO_ENGINE=<fil>` får `qa` til at rense med en anden udgave af rensemotoren, så to udgaver kan sammenlignes.

Mappen indeholder stadig den første udgave af studiet i 3D (`scene.js`, `textures.js`, `vendor/`). Siden bruger den
ikke.
