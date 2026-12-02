# Kundeundersøgelse – nye kunder, med og uden ordre nummer to (side i webshoppen)

Et kort spørgeskema til kunder, der har lavet deres første ordre i webshoppen, men ikke en ordre nummer to – og til ca.
200 nye kunder, der **har** bestilt igen (gruppen "genkoeb"). De to grupper får samme side, men spørgsmål 1 lyder
forskelligt (se "To varianter" nedenfor). Det ligger
på **sin egen side i webshoppen** (en CMS-side), ligesom undersøgelsen til de stoppede kunder
(`templates/customer-feedback-survey/`), og bruger samme maskineri: samme lager, samme rute og samme side i biblen.

**Tre spørgsmål med kundens egne ord og to valgfrie tryk til sidst.** Skrevne svar, fordi "det giver så ærlige og
komplette svar". Indholdet er ejerens endelige fra 2/12; de to første udgaver (svarmuligheder, så to skrevne spørgsmål)
blev afløst, før der var kommet rigtige svar.

1. **Hvad har holdt dig fra at bestille hos os igen?**
   Over feltet: "Har du købt et andet sted, har du stadig nok, eller var der noget, der ikke var godt nok? Sig det gerne lige ud."
2. **Hvad ville gøre det lettere for dig at bestille hos os igen?**
   Over feltet: "Med dine egne ord."
3. **Hvad bruger I emballagen til?**
   Over feltet: "Fortæl kort om jeres forretning."

## To varianter: Kom ikke igen og Kom igen

Man kan ikke spørge en kunde, der har bestilt igen, om de har haft brug for mere emballage. Derfor **bestemmer linket
varianten**, og kun spørgsmål 1 (spørgsmål og hjælpetekst) skifter:

| Variant | Link | Spørgsmål 1 | Over feltet |
| --- | --- | --- | --- |
| **Kom ikke igen** (gruppen "send") | `…#k=<kode>` | Hvad har holdt dig fra at bestille hos os igen? | Har du købt et andet sted, har du stadig nok, eller var der noget, der ikke var godt nok? Sig det gerne lige ud. |
| **Kom igen** (gruppen "genkoeb") | `…#k=<kode>&g=2` | Hvad fik dig til at bestille hos os igen? | Med dine egne ord. |

På engelsk: "What made you order from us again?" / "In your own words." Spørgsmål 2, 3 og de to tryk er ens. Svaret på
spørgsmål 1 gemmes i samme felt for begge varianter, med varianten ved siden af, så alle svar på spørgsmål 1 står i én
kolonne i biblen. Mangler `g`, eller står der noget andet end `g=2`, er det den første variant.

Under overlinjen **"Og helt kort"** kommer to valgfrie tryk, ét valg hver. Trykker man på det valgte igen, fjernes valget.

- **Hvor længe holder en bestilling typisk?** Under 3 mdr · 3-6 mdr · 6-12 mdr · Over et år
- **Hvordan finder du os, når du skal bestille igen?** Søger på Google · Går direkte til hjemmesiden · Via et link i en
  mail · Kontakter jer · Ved ikke

Hjælpeteksten står over feltet som vejledning. Der er bevidst **ingen eksempelsvar i felterne**, for folk skriver
eksemplet af i stedet for deres eget svar. Et svar skal have ord (mindst 3 bogstaver) i mindst ét af de tre felter;
de to tryk kan springes over.

**Siden er let:** ét hvidt kort med god luft, et lille rundt foto af en medarbejder øverst, tre store tekstfelter, der
vokser med svaret, og to kompakte rækker af valg til sidst.

**Svarene gemmes undervejs.** Når kunden forlader et felt eller trykker et valg, gemmes svaret et øjeblik efter (så
snart der står ord i et af felterne). "Send svar" sender det hele som færdigt. Går det ikke igennem, prøver siden én
gang til, før kunden får en fejlbesked, og svarene bliver stående. Bagefter vises takken.

**Siden fortæller ikke kunden, at vi ved, hvem de er.** Ingen hilsen med firmanavn og ingen navne i takken. Svaret
bliver stadig knyttet til kunden via koden i linket.

**Udseendet er butikkens eget**, som i den anden undersøgelse: temaets skrift Inter, Westpack-rød `#d10a11`, et hvidt
kort på sidens grå baggrund. Blokken skjuler Magentos egen sideoverskrift (Content Heading), holder Klaviyos
nyhedsbrev-popup væk fra siden og ophæver dens scroll-lås. Signup Lab kører heller ikke på siden.

**Sprog:** dansk i `dkk_dk_den`, engelsk i `gbp_uk_eng`, `usd_us_eng` og `eur_eu_eng`. `survey.html` vælger selv sproget
ud fra butikken i adressen, så **den samme kode sættes ind på alle fire sider**. `sprog/en.html` er den samme blok låst
til engelsk – brug den, hvis en side skal være engelsk uanset adressen. Den laves af `sprog.js`: ret altid i
`survey.html`, og kør `node templates/new-customer-survey/sprog.js` bagefter (en test fejler, hvis filen ikke passer).

Svarene kan læses i biblen under **Klaviyo email → Customer survey → New customers**: de skrevne svar først med
varianten i en kolonne ("Kom ikke igen" / "Kom igen"), derefter de to tryk som søjler (samlet, pr. variant, pr. spor og
pr. marked). Intet bliver skrevet til Klaviyo, Magento eller Navision.

## Personlige links

Der er to slags links, og gruppen på modtagerlisten bestemmer, hvilken kunden får:

- **Gruppen "send"** (ingen ordre nummer to): `https://www.westpack.com/dkk_dk_den/new-customer-survey-2026#k=abc12345`
- **Gruppen "genkoeb"** (har bestilt igen): `https://www.westpack.com/dkk_dk_den/new-customer-survey-2026#k=abc12345&g=2`

Koden står efter `#`, og `&g=2` efter koden. Biblen godtager kun `&g=2` på en kunde i gruppen "genkoeb", og en kunde i
"genkoeb" skal have det – ellers afviser biblen hele uploaden, så fejlen ses, før mailen går ud. Uden kode virker siden
også, men så er svaret anonymt. Modtagerlisten (uden e-mailadresser) lægges i biblen af det script, der bygger den;
grupperne "send" og "genkoeb" får mailen. Første runde (2/12 2026) har ingen kontrolgruppe: ejeren valgte at sende til alle. En liste med gruppen "kontrol" ville vise den på sin egen linje som ikke mailet. I biblen står svarprocenten for "send" og
"genkoeb" hver på sin linje.

## Sådan laver du siden

Én side pr. butik – **DK, UK, US og EU** – alle med **URL-nøglen `new-customer-survey-2026`**. Linkene i mailene går
dertil, så den skal være præcis sådan. Ændr den ikke, når mailene er sendt.

1. Gå til **Content → Elements → Pages** i admin, og tryk **Add New Page**.
2. Udfyld felterne:
   - **Enable Page:** Yes
   - **Page Title:** ses kun i browserfanen, fx "Vi vil gerne høre fra dig" (DK) / "We'd love to hear from you".
     Lad **Content Heading** være tom.
   - Under **Search Engine Optimization:** URL Key `new-customer-survey-2026`. Har I feltet **Meta Robots**, så vælg
     `NOINDEX,NOFOLLOW`.
   - Under **Page in Websites:** butikkens eget store view.
   - Under **Design:** Layout **1 column**.
   - Siden skal **ikke** i menuen eller footeren.
3. Indhold: åbn **Page Builder**, træk ét element af typen **HTML Code** ind, tøm feltet (**Ctrl+A**, **Delete**) og
   sæt **hele** indholdet af `survey.html` ind. Tilføj ikke andre elementer. Brug **ikke** den almindelige teksteditor
   (WYSIWYG), for den fjerner `<script>` og `<style>`.
4. Gem, og **flush cachen** (System → Cache Management → Flush Magento Cache).
5. Test med `#k=test`, så svaret gemmes som en test:
   - `https://www.westpack.com/dkk_dk_den/new-customer-survey-2026#k=test` – dansk tekst
   - `https://www.westpack.com/gbp_uk_eng/new-customer-survey-2026#k=test` – engelsk tekst
   - `https://www.westpack.com/usd_us_eng/new-customer-survey-2026#k=test` og
     `https://www.westpack.com/eur_eu_eng/new-customer-survey-2026#k=test` – engelsk tekst
   - `https://www.westpack.com/dkk_dk_den/new-customer-survey-2026#k=test&g=2` – varianten "Kom igen": spørgsmål 1 er
     "Hvad fik dig til at bestille hos os igen?"

   I biblen ses testsvar med "Show test answers", men de tæller ikke med. Er et testsvar gemt som rigtigt, så tryk
   **Mark as test** ud for det.

Får du **"Please remove invalid characters"**, er der kommet tegn med i feltet, som databasen ikke kan gemme. Tøm
feltet helt, og sæt filen ind igen.

## Godt at vide

- **En kunde tæller én gang.** Ét besøg er ét svar, uanset hvor mange gange det er gemt undervejs. En kunde med
  personligt link tæller én gang, også på tværs af besøg og enheder, og det nyeste svar gælder.
- **Genindlæser kunden siden**, står svarene der stadig; efter "Send svar" ses takken.
- **Tastatur:** Ctrl+Enter (Cmd+Enter på Mac) i et felt sender svarene.
- **Beskyttelse mod spam:** et skjult felt, som kun robotter udfylder, og et svar sendt hurtigere end 1,2 sekunder
  efter, at siden blev åbnet, bliver ignoreret.
- **Tekst:** al tekst ligger i `STR` i blokkens script (dansk og engelsk), og de to tryks valg i `QS`. Ændres et
  spørgsmål, skal `server/survey/new-customer-survey.js` følge med; en test fejler, hvis de ikke passer sammen.
- **Kode:** `api/survey.js` med `survey=new-customer-2026` (gemmer og læser), `server/survey/new-customer-survey.js`
  (regler), `server/survey/survey-store.js` (lager), `src/customer-survey.js` (siden i biblen) og
  `tests/new-customer-survey.test.js`.
