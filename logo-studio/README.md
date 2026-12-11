# Logo studio

En side på webshoppen, hvor kunden vælger en smykkeæske, gaveæske eller bærepose, skriver sit navn eller lægger sit logo
ind og ser det i folie i 3D: drej, zoom, åbn æsken, skift kulisse (studie, marmor, hør, egetræ, skifer). Bestillingen sker
bagefter på varens egen side, i logomodulet.

## Det, kunden ser, kan produceres

Alle valg kommer fra logomodulet på varens egen produktside, det samme som bestillingen bruger:

- **Placeringer**: udenpå låget, indeni låget, for- og bagside, kun dem varen har.
- **Logostørrelse**: varens største logo (fx 70 × 70 mm på Boston ECO til halskæde, 40 × 40 mm på Torino ECO) og den mindste
  kliché (5 mm). Logoet kan ikke trækkes uden for trykfeltet.
- **Folier**: præcis de folier, varen kan få. Plast-, træ- og poseudgaverne har hver deres sæt.
- **Pris, mindste antal og produktionstid** med nyt logo.

Logoet vises, som en kliché kan trykke det: én farve og skarpe kanter. Tjekket siger, hvis logoet har flere farver,
farveovergange, streger under ca. 0,3 mm eller mellemrum under ca. 0,4 mm. Grænserne er almindelige retningslinjer for
foliepræg, ikke Westpacks egne, og siden siger det. Siden afviser aldrig et logo. Den gentager i stedet webshoppens eget
løfte: grafikerne tjekker hvert logo og retter det gratis, og kunden får en digital korrektur før produktion.

Et uploadet logo behandles på kundens egen enhed og sendes ingen steder.

## Hvad der er med

Alle 29 smykkeæskeserier, i alle størrelser og farver. Dertil luksusbæreposen med vævet hank og de to mest bestilte
gaveæsker, Monaco ECO og luksusgaveæsken med magnetlukning. "Mest bestilte" betyder webshopordrer de seneste 12 måneder.
Ialt 184 modeller og 691 farver.

Ikke med:
- storkøbsvarerne, som er de samme æsker en gang til;
- adventskalenderne;
- Baltimore Love, som er hjerteformet.

Hver serie er bygget i 3D ud fra varens mål. Der er syv konstruktioner: låg og bund, rund, hængslet, magnetlåg,
skuffe, bærepose og Monacos telt med satinbånd.

Farverne er aflæst fra varens eget produktfoto. Butikkens egne farvekoder passer ikke til æskerne: logomodulets
overfladefarve er valgt til forhåndsvisning af folie, og farveprøverne er fælles for alle varer i samme farve.
Hvide og meget lyse varer forsvinder i fotoets hvide baggrund. De får farven fra varebeskrivelsen.

## Sådan kommer siden på webshoppen

1. Opret en CMS-side i Magento med URL-nøglen **`logo-studio`**. Signup Lab viser sig ikke på den adresse.
2. Vælg layoutet "1 kolonne".
3. Indholdet er én HTML-kodeblok med denne linje:

```html
<div id="westpack-logo-studio"></div><script src="https://project-4fcxa.vercel.app/logo-studio/embed.js" async></script>
```

Siden henter alt andet selv. En ændring her slår igennem uden at røre Magento.

Den første version er dansk og bruger DK-butikkens priser og produktsider.

## Opdatering af varerne

Kør begge scripts, når sortimentet, logomodulet eller produktfotoene ændrer sig, og deploy derefter:

```
node tools/logo-studio/build-catalogue.js [--popularity=<fil.json>]
node tools/logo-studio/sample-colours.js
node --test tests/logo-studio.test.js
```

- **`build-catalogue.js`** læser butikken (ca. 10 minutter, to-tre kald ad gangen) og skriver `data/catalogue.json`.
  Uden `--popularity` står familierne i alfabetisk rækkefølge. Popularitetsfilen indeholder salgstal og ligger aldrig i
  repoet. Kataloget gemmer kun rækkefølgen.
- **`sample-colours.js`** aflæser farverne fra produktfotoene. Det skal bruge Playwright i `tmp/playwright-runner`.

Se forhåndsvisningen på https://project-4fcxa.vercel.app/logo-studio/.
