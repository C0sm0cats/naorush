# NAO Rush : guide de style des décors

Tenu par le domaine Décors. Il dit, étape par étape, ce qui fait la couleur, la lumière et les silhouettes de chaque lieu, d’après le code (pas de mémoire) : champs `theme`, `mood` et `lighting` des étapes (`src/data/levels/*.js`), tables `FIXTURES`, `WALLS`, `SUN` et fonctions `buildOffice`, `furnish`, `buildBackdrop`, `silhouette` de `src/gfx/world-builder.js`, objets de `src/gfx/props.js`. Une valeur citée ici qui ne correspond plus au code est une erreur du guide : corriger le guide dans le même changement.

Captures de référence : début du tour 12, PC 1280×720, Kévin (`node scripts/captures.js`, une image par salle, nommée `<étape>-<salle>.jpg`).

## Règles communes

1. **Une étape = une heure et une lumière.** Le sous-titre de l’étape donne l’heure ; `lighting` (soleil, ciel, brouillard, fond) et `mood` (plafonniers, murs, sols, rangée du fond, vue par les fenêtres) la racontent. Les deux ne se contredisent jamais : pas de soleil couchant à 8 h 40, pas de ciel vu d’un sous-sol.
2. **Le héros se lit d’abord.** Kévin (blazer marine, jean, baskets blanches) et Charline (robe marine, veste bleue) sont sombres et froids : le fond derrière eux reste soit clair et chaud (bureaux, toit), soit sombre mais séparé par un liseré lumineux (néons, LED, rampe de la scène). Luminance moyenne mesurée sur les captures de début du tour 12 (bande centrale, niveaux de gris 0–255) : bureaux de jour 120 à 150, parking 73 à 89, T&S 53 à 79, séminaire 48 à 53. Les trois étapes sombres comptent sur le contraste local (bord lime des dalles, néons, spots) : tout ajout dans ces étapes garde un écart-type de la bande au-dessus de 30.
3. **Code couleur des dangers réservé.** Ambre / jaune (`PALETTE.hazard #ffcc33`, câbles `PALETTE.cable #ff7a2f`), rouge et blanc vif signalent ce qui blesse, tombe ou cède (câbles, dalles fragiles, sprinklers, alertes des boss). Le décor n’emploie ces couleurs qu’en petites surfaces mates et déjà codifiées (bandes de sécurité du parking, extincteurs, numéros de places), jamais sur une grande zone lumineuse près du chemin. Les couleurs de zone du parking (bleu, vert d’eau, violet, vert) les évitent exprès.
4. **Rien ne flotte.** Chaque objet de `decor` repose sur un sol (`tests/voxels.test.js::stands every decor prop on a floor, clear of the walls`) ; chaque dalle libre a son tablier et son nez lime (`gives every free-standing platform a deck…`) ; une affiche, un tableau blanc ou un bureau remplace la façade vitrée par un panneau plein (`onPanel`), jamais posé devant une vitre.
5. **Ombres de contact.** Les objets posés reçoivent l’ombre du soleil de `lighting.sunDir` (passe d’ombres du rendu) ; un objet sans ombre visible sur la capture est un défaut à signaler (DC-2).
6. **Premier plan contre décor.** Le décor vit entre `z = -3` (mur du fond) et `z = 1,4` ; le premier plan (`buildForeground`, `z ≥ 1,6`) est une silhouette par tranche de 12 tuiles, assombrie vers l’encre de l’ambiance (`#24304a`, `#2a2236` au séminaire, `#3a2a2e` au toit), toujours sous la ligne du sol (`keeps foreground silhouettes below the floor line`), jamais noire, au contour découpé (feuilles, cheveux, rayons).
7. **Inetum partout, sans forcer.** Lime `#c6f432` et rose `#ff4f9a` : nez des dalles, néons, bandeaux. Affiches, plaques, bureaux et tableaux blancs des quatre personnages gardés (garde-fou 3) ; aucune nouvelle image (garde-fou 4) : tout le décor est en voxels générés.
8. **Le praticable se distingue du fond (JN-3).** Ce sur quoi l’on marche ou s’agrippe est net, proche et bordé ; ce qui est loin est plus simple, plus terne et voilé. Trois leviers, du moins coûteux au plus coûteux : (a) perspective atmosphérique, par `lighting.fog` et `fogRange` : le plan de jeu (≈ 20 de la caméra) reste hors du brouillard (`fogRange[0]` ≥ 26), le fond y plonge, d’une couleur qui le sépare à la fois du praticable et du ciel ; (b) un fond plus sombre et moins saturé que le praticable, à valeurs proches entre elles ; (c) un liseré sur tout rebord praticable, du même code lime `#c6f432` que le nez des dalles des bureaux, avec une ombre sombre juste dessous. Vignette grise : le bord de chaque plateforme doit rester lisible contre ce qui est derrière.
9. **Sobriété du rendu.** Tout le décor fixe est fusionné en peu de maillages (mur, fond, premier plan) : un ajout passe par `Volume.box` dans un volume existant, pas par un nouvel appel de rendu ; dégradés en paliers pour que le mailleur glouton fusionne les faces ; budgets de sommets de `tests/voxels.test.js` verts.
10. **Entrée de salle dégagée (AV-5, AV-7).** Là où les captures et les audits posent le héros (le sol le plus proche du milieu de chaque salle, x = 20R + 10,2 quand il y en a un, comme le trouve `scripts/captures.js` ; salle du boss exclue), aucun accessoire haut (modèle de `src/gfx/props.js` d’au moins 1,2 tuile, la plus haute de ses variantes ; ni affiche, ni tableau, ni bureau, ni projecteur ou pont suspendus) n’a son emprise à moins de 1,5 tuile du centre du héros, à hauteur de son corps : un poteau, un parasol ou une borne ne sort jamais de sa tête ni de son torse (`tests/voxels.test.js::keeps tall props clear of the hero dropped in the middle of a room`). Les accessoires plus bas (CVC, panneau solaire, barrière) s’écartent aussi quand la capture les montre collés au héros, sans test. Un déplacement reste sur un sol plein (`'-'` n’en est pas un), hors d’un badge, d’un danger, d’une affiche et d’un autre accessoire.
11. **Guirlandes et enseignes (AV-1, AV-2).** La guirlande du toit (`furnish`, « festoon lights ») ne tend une portée que si aucune de ses colonnes ne passe devant une affiche (`onPanel`) ni au-dessus du food truck ; les tickets Swile se placent hors de l’enseigne « SWILE ACCEPTÉ » vue depuis le milieu de la salle (plus bas, ils passeraient devant « ACCEPTÉ »).

## Les étapes

### 0 · Parking B2 (`parking`, `mood: 'dawn'`)

- **Capture** : `00-parking-01-entree-b2.jpg` (entrée et rampe), `00-parking-10-places-du-personnel.jpg`.
- **Heure** : lundi, 8 h 40, deux niveaux sous la rue. Aucun ciel : la seule lumière du jour est celle qui descend la rampe d’accès de la salle d’entrée.
- **Palette** : béton `#6b717c` à `#7b818c`, asphalte `#3b3f47` à taches d’huile `#25282d`, lignes de places `#e9e6dc`, bandes de sécurité `#f2c230` / `#1c1c1c`, bandeau de zone (bleu `#2f6fd6`, vert d’eau `#16a08a`, violet `#7b52d6`, vert `#3f9e4d`, une couleur par salle), néons lime `#c6f432` et rose `#ff4f9a`, gaine `#a3a9b2` et colonne sprinkler `#d23a3a` au plafond.
- **Lumière** : `sunColor [0.45, 0.66, 0.85]` froid, presque vertical (`sunDir [0.1, -0.9, 0.4]`), brouillard bleu nuit `[0.04, 0.07, 0.11]` de 26 à 80, fond sans vue (`buildBackdrop` rend `null`). Plafonniers `#dff6ff` (rayon 7,5), lumières de couleur des néons tous les 6 tuiles, lueur tiède `[0.7, 0.62, 0.48]` en haut de la rampe.
- **Matières** : béton mat brut, asphalte, peinture au sol, voitures laquées (`carBlue`, `carRed`, `carWhite`), bornes de recharge, cartons d’archives.
- **Silhouettes clés** : voitures-plateformes, piliers « B2 » (`pillarSign`), barrières levantes, rampe en coupe derrière une poutre de gabarit zébrée, lettre de zone (A à K) dans un disque au-dessus du bandeau, sur un pan de mur dégagé de la salle, ascenseurs et « SORTIE » vert au bout.
- **Premier plan** : potelet jaune et noir, capot de voiture phare allumé.
- **Reconnaissable** : le seul lieu gris-bleu sans fenêtre, aux bandes jaunes et noires ; le bandeau qui change de couleur et la grande lettre disent dans quelle salle on est.
- **Choix tranché (H-5, tour 12)** : la salle d’entrée montrait une baie vitrée sur un coucher de soleil, incohérente à 8 h 40 au deuxième sous-sol. Elle devient la trémie d’accès vue en coupe : rampe qui monte sous sa dalle éclairée de tubes, jour pâle seulement en haut, sans soleil.

### 1 · Open space LCP7 (`office`, `mood: 'morning'`)

- **Capture** : `01-lcp7-01-bureau-du-directeur-de-projets.jpg`, `01-lcp7-04-open-space.jpg`.
- **Heure** : lundi, 8 h 47, soleil bas du matin.
- **Palette** : plâtre `#c9c0b2`, plinthe `#a89e8f`, panneaux `#d9d1c3`, piliers `#bdb4a6`, moquette `#3e5170`, meneaux `#2b3446`, plafond `#f2efe8`, bois `#b9875a`.
- **Lumière** : soleil doré `sunColor [2, 1.55, 1.05]` venant de droite (`sunDir [0.6, -0.42, 0.68]`), ciel bleu clair, brouillard `[0.76, 0.86, 0.98]` ; taches de soleil `#fff1c4` (force 0,22) qui traversent la moquette en biais, plafonniers `#fff6d8`.
- **Matières** : moquette, plâtre, verre et reflets `#eaf6ff`, bois des bureaux, plastique des écrans.
- **Silhouettes clés** : bureaux et tableaux blancs des personnages, cabines téléphoniques, imprimantes, fontaines à eau ; derrière la vitre, le parc d’affaires de La Chapelle-sur-Erdre (pelouse rayée, arbres ronds, bâtiments blancs bas).
- **Premier plan** : plantes en pot ou dos de fauteuils de bureau.
- **Reconnaissable** : le plus clair et le plus chaud des bureaux, verdure dehors, affiches Céline Dion et LCP7.

### 2 · Technologies & Services (`datacenter`, `mood: 'night'`)

- **Capture** : `02-ts-01-accueil-t-s.jpg`, `02-ts-04-allee-froide.jpg`.
- **Heure** : mardi, 14 h 03, mais aucune fenêtre : salle machine éclairée en froid (le mur du fond montre des baies derrière la vitre, pas le dehors).
- **Palette** : murs `#4a5568`, plinthe `#2d3646`, piliers `#bdb4a6`, faux plancher en damier `#a3acb7` / `#8d96a2` et grilles d’allée froide `#5e6774` / `#b8c1cc`, bandeau lime `#c6f432` à lettres « T&S » marine `#1f2a44`, LED vertes `#46ff9b`, bleues `#58d5ff`, ambre `#ffb347`.
- **Lumière** : `sunColor [0.65, 0.85, 1.2]` bleuté, brouillard `[0.05, 0.1, 0.18]` de 36 à 95, fond bleu nuit, plafonniers `#bfe9ff` ; ligne de LED bleue `#3fa9ff` au ras du sol.
- **Matières** : tôle des baies, dalles techniques, câbles gainés de couleur, verre noir.
- **Silhouettes clés** : baies serveurs (`rack`), climatiseurs, mur d’écrans, chemin de câbles au plafond.
- **Premier plan** : faisceau de câbles colorés en arche sur une goulotte, LED verte.
- **Reconnaissable** : le seul décor noir et lime, criblé de LED.

### 3 · Comité de pilotage (`office`, `mood: 'corporate'`)

- **Capture** : `03-copil-01-salle-erdre.jpg`, `03-copil-04-grande-salle-du-copil.jpg`.
- **Heure** : mercredi, 10 h 00, lumière blanche de bureau haut de gamme.
- **Palette** : murs `#dcdad4`, plinthe gris bleu `#7d8796`, panneaux `#eeece6`, piliers `#c9c7c1`, moquette en dalles alternées `#46597b` / `#3e5170` à joints `#36445f`, crédences noyer `#5a3c28`, tapis rouge des grandes salles.
- **Lumière** : soleil presque blanc `sunColor [1.85, 1.8, 1.65]`, brouillard clair `[0.86, 0.89, 0.93]`, taches de soleil `#f6fbff` faibles (0,16), plafonniers `#f4f8ff`.
- **Matières** : verre et métal brossé, bois sombre, moquette en dalles.
- **Silhouettes clés** : longues tables du COPIL, murs d’écrans, projecteur, enseigne « COPIL » ; dehors, tours de verre du centre de Nantes.
- **Premier plan** : plantes ou fauteuils.
- **Reconnaissable** : blanc et bleu froid, tours en verre derrière, tapis rouge et graphiques au mur.

### 4 · Power UP Tour (`rooftop`, `mood: 'dusk'`)

- **Capture** : `04-rooftop-01-cage-d-escalier.jpg`, `04-rooftop-04-terrasse-haute.jpg`.
- **Heure** : mercredi, 18 h 30, coucher de soleil sur Nantes.
- **Palette** : gravier `#7d7a75` à galets `#b3ada2`, couvertines `#d8d2c6` / `#aaa396` à bande lime `#c6f432`, murs `#cfc6b6`, ciel du fond `#1f2461`→ rose `#e0736b` → orangé `#ffb861` (`backdrop` top / mid / bottom), mur de la scène du boss marine `#1f2a44`.
- **Lumière** : soleil rasant orange `sunColor [2.3, 1.35, 0.62]` venant de gauche (`sunDir [-0.72, -0.22, 0.66]`), brouillard prune `[0.12, 0.07, 0.13]` de 26 à 66 (perspective atmosphérique, voir plus bas), plafonniers et lampadaires `#ffd27a`.
- **Matières** : gravier, béton, acier brossé, toile des parasols, panneaux solaires.
- **Silhouettes clés** : château d’eau, antennes, parasols, lampadaires, héliport, panneaux solaires, toits voisins en zinc et tuile.
- **Premier plan** : garde-corps d’acier qui accroche le couchant, olivier en pot.
- **Praticable contre fond (JN-3, tour 12)** : au joueur naïf, les tours du fond et les blocs où l’on saute avaient le même style et la même lumière. Désormais : chaque dessus de bloc praticable (`roofTop` dans `buildOffice` : gravier, couvertine `#d8d2c6`, ombre de larmier `ROOF_DRIP #3a2a2e` sous la couvertine, **bande de sécurité lime** `#c6f432` sur l’arête avant), le couvercle des groupes de climatisation (`H`) et la plinthe des passerelles d’acier (lime au lieu de l’ambre du T&S) portent ce liseré (`tests/voxels.test.js::edges every standable rooftop block…`) ; les toits voisins de `buildBackdrop` passent en tons d’ombre mauve et vieux rose (`#9a8790`, `#a07f7a`, `#8f8790`, `#9c8a86`, rangée lointaine `#7e6f82`…), plus sombres que la couvertine éclairée ; le brouillard prune `fog [0.12, 0.07, 0.13]` de 26 à 66 (au lieu d’orangé de 40 à 140) laisse le plan de jeu net, voile à peine les toits voisins et fond la ville au loin (`buildSkyline`, 45 à 65 de la caméra) en silhouettes prune sur le ciel orange, sans toucher au ciel ni au soleil.
- **Reconnaissable** : le seul ciel à l’air libre, rose et orange, le soleil dans le cadre.

### 5 · Bonus : Intercontrat (`office`, `mood: 'idle'`)

- **Capture** : `05-intercontrat-01-accueil.jpg`, `05-intercontrat-04-plateau-des-consultants.jpg`.
- **Heure** : jeudi, 9 h 30, matin calme, plateau à moitié vide.
- **Palette** : murs sable `#cdbf9f`, plinthe `#998b6e`, panneaux `#ddd1b5`, piliers `#b9ab8c`, moquette en damier sauge `#6b7a72` / `#5d6b66` (taches de café `#58564a`), reflets `#fff0d6`.
- **Lumière** : soleil chaud `sunColor [2, 1.4, 0.85]` de gauche, brouillard ambré `[0.95, 0.74, 0.5]`, taches de soleil `#ffe9b8` (0,24, les plus fortes), plafonniers `#f6f4ec`.
- **Matières** : moquette usée, bois clair, étagères de livres, tableaux de CV.
- **Silhouettes clés** : mur des CV, boîtes aux lettres, porte-manteau, escalier d’étagères, ascenseur panoramique ; dehors, un chantier (grue jaune, échafaudage, filets verts).
- **Premier plan** : plantes ou fauteuils.
- **Reconnaissable** : beige et sauge, grue jaune dehors, bureaux vides.

### 6 · Bonus : Salle de pause (`office`, `mood: 'lounge'`)

- **Capture** : `06-pause-01-porte-de-la-cafet.jpg`, `06-pause-04-file-du-micro-ondes.jpg`.
- **Heure** : vendredi, 10 h 30, pause café.
- **Palette** : murs crème `#eadac2`, plinthe terracotta `#c4704e`, panneaux `#f3e8d6`, piliers `#d8c4a6`, parquet de chêne `#b9875a` / `#a8774c` / `#c49466` à joints `#7a5236`.
- **Lumière** : `sunColor [1.75, 1.6, 1.3]`, brouillard crème `[0.95, 0.9, 0.84]`, suspensions chaudes `#ffdca0` (rayon 5,5) à abat-jour, lumière la plus dorée des bureaux.
- **Matières** : parquet, bois, terre cuite, tissu des poufs.
- **Silhouettes clés** : baby-foot, distributeurs, micro-ondes, poufs, tables de bistrot, suspensions ; dehors, la cour intérieure (maisons de ville, toits en zinc, pergola).
- **Premier plan** : plantes en pot terracotta.
- **Reconnaissable** : le seul parquet, terracotta et crème, toits de zinc dehors.

### 7 · Bonus : Séminaire annuel (`office`, `mood: 'event'`)

- **Capture** : `07-seminaire-01-accueil-des-participants.jpg`, `07-seminaire-02-pleniere.jpg`.
- **Heure** : vendredi, 18 h 00, soirée au centre des congrès.
- **Palette** : murs prune `#4e4060`, plinthe `#2e2540`, panneaux `#625278`, piliers `#443857`, moquette bleue à motif or `#e8b84a` et rose `#b04a86`, reflets lilas `#c9a8ff`.
- **Lumière** : `sunColor [0.45, 0.42, 0.7]` violet faible, brouillard nuit `[0.06, 0.05, 0.14]`, fond nuit à horizon rose `[0.3, 0.14, 0.26]` ; spots ambrés `#ffcf8a` (rayon 7), projecteurs et poursuites.
- **Matières** : velours des rideaux, structure alu des ponts, moquette de salon.
- **Silhouettes clés** : pont de scène (`truss`), enceintes, spots, porte-manteaux du vestiaire, buffet ; dehors, le canal la nuit et la halle de verre ambrée.
- **Premier plan** : public de dos, un téléphone levé qui filme.
- **Reconnaissable** : le seul violet, la nuit, spots et public.

## Vérifier un changement

- Planche avant/après des salles touchées, même cadrage (`scripts/captures.js --devices=pc --stages=<i> --skip=screens,bosses` sur un build de dev statique de chaque version), jugée « plus beau / égal / moins beau » avec la raison.
- Vignette grise : la planche réduite en niveaux de gris doit encore montrer le héros et les dangers.
- `tests/voxels.test.js` (budgets, rien qui flotte, premier plan sous le sol) et `tests/softlock.test.js` si une case pleine change.
