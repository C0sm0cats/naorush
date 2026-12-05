# Salles de NAO Rush

Une fiche par salle de chaque étape, écrite d’après les cartes (`src/data/levels/*.js`, salles de `ROOM_W` = 20 cases, noms tirés de `rooms`). Pour chaque salle : son **idée**, ce qu’elle **apprend** (un danger montré sans conséquence grave, ou une bulle d’aide `tips`), ce qu’elle **teste**, sa **surprise**, son **repos** et le **secret** de chaque héros quand il s’y trouve. Pour chaque étape : la courbe tension/repos, le moment mémorable, le gag propre et le temps le plus rapide.

- **Dangers par salle** : le décompte des dangers (fauteuils, tiroirs, sprinklers, imprimantes, vidéoprojecteurs, collègues, stagiaires, aspirateurs, visios, flaques, dalles et classeurs ; une suite de dalles ou de câbles compte pour un). Le vide d’une étape à ciel ouvert n’est pas compté. La moyenne d’une étape à boss s’arrête à une demi-salle avant l’arène.
- **Temps le plus rapide** : la table `REFERENCE` de `src/app/medals.js` (route du solveur ; pour une étape à boss, trajet + combat parfait + sortie). L’or est à 1,6 × ce temps, l’argent à 2,5 ×.
- **Secrets** : Kévin a une niche fermée par des cartons `A` (ses CR les cassent), Charline un rebord haut (double saut). Prouvés par `tests/level.test.js::hides a secret for each hero, on their own route`.
- ⚠️ **Manque** signale ce qui reste à corriger : salle sans idée, salle qui en répète une autre, mécanique testée avant d’avoir été montrée sans danger. Chaque manque est un point du backlog (préfixe NV).

Ordre d’apparition des dangers dans l’histoire (première salle) : câbles, collègue, aspirateur, monte-charge, flaque, sprinkler, stagiaire, dalle (parking) → fauteuil, tiroir, trappe cachée, dalle de plafond, imprimante, bonbonne (LCP7) → visio, nacelle au-dessus des câbles (T&S) → vidéoprojecteur, classeurs, coupure d’eau (COPIL) → nacelle au-dessus du vide (toit).

## 1. Parking B2 (`parking`)

Le tutoriel : chaque danger de base apparaît seul, avec sa bulle d’aide.

- **Courbe** (dangers par salle) : 0 · 2 · 1 · 1 · 2 · 1 · 1 · 2 · 3 · 1 · 1, moyenne 1,36. Montée douce, sommet aux Sprinklers, repos aux Ascenseurs. Un tutoriel qui pardonne (DF-17) : le bot maladroit y meurt 0,45 fois par partie (1,9 avant), chaque leçon gardée mais rencontrée plus doucement.
- **Moment mémorable** : la Gaine technique, deux monte-charges côte à côte, à contretemps, au-dessus d’une fosse de câbles.
- **Gag propre** : le Directeur de Projets a oublié son badge sur son bureau et entre avec un badge visiteur ; affiches « covoiturage » et « note de frais » au mur. ⚠️ Aucun gag de décor (le parking n’a pas d’objet-gag, `planJokes` ne couvre pas l’ambiance `dawn`).
- **Temps le plus rapide** : Kévin 44,2 s · Charline 39,7 s.

| # | Salle | Idée | Apprend | Teste | Surprise | Repos | Secret |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Entrée B2 | Les premiers pas entre les voitures | Saut sur le toit d’une voiture, accroche au mur de 3 cases (deux bulles) | Rien | — | Toute la salle, badge Chronotime dès x 5 | — |
| 1 | Allée des archives | Le premier collègue en call et la première fosse | CR : le collègue file en réunion ; câbles à nu (bulles) | Sauter la fosse de câbles, large d’une case (DF-17) | Deux secrets dans la même salle | Badge x 29, café | Kévin : niche derrière deux cartons (x 25). Charline : rebord au-dessus de la fosse (x 35, y 8) |
| 2 | Places visiteurs | Les voitures servent de marches | L’aspirateur fait tremplin (bulle) | Sauter de la voiture rouge à la camionnette, trois cases plus loin (JN-20 : tout appel entre x 44 et 45 passe) ; qui tombe atterrit sur le sol, une marche plus bas | Le tremplin mène aux tickets du haut | Entre les voitures | — |
| 3 | Monte-charge | Le premier ascenseur | Monter sur le monte-charge (bulle) | Rien de dangereux | Une flaque en haut du bloc (sol glissant, sans danger autour) | Toute la salle, badge x 72 en haut du bloc | — |
| 4 | Passerelle | Une passerelle à trous au-dessus d’une longue fosse de câbles | — | Collègue au départ, puis sauts de deux cases entre deux plates-formes de trois cases (DF-17) | — | Le bloc du départ, avant le collègue | — |
| 5 | Gaine technique | Deux monte-charges à contretemps, côte à côte | — | Passer de l’un à l’autre au-dessus des câbles quand ils se croisent (DF-17) ; la première accoste le bloc, la seconde arrive une case au-dessus du quai : droite tenue, on y descend (JN-19) | Les nacelles se croisent | Badge x 95, huit cases avant la fosse | — |
| 6 | Bornes de recharge | Monter sur le quai de recharge | — | Aspirateur enfermé : tremplin vers le bloc de 3 cases (ou accroche) | — | Avant le quai | — |
| 7 | Rampe d’accès | Une rampe en escalier, un stagiaire en haut | — | Stagiaire qui fonce, puis fosse de câbles | ⚠️ Premier stagiaire, sans bulle (elle n’arrive qu’en LCP7, salle 2) | — | — |
| 8 | Sprinklers | Un couloir de trois douches | Sprinkler : il goutte, puis il arrose (bulle) | Passer entre deux douches | Les tickets sont sous les sprinklers | Avant le premier | — |
| 9 | Places du personnel | Un stagiaire entre deux voitures | — | Sauter le stagiaire ou lui lancer un CR | — | Toits des voitures | — |
| 10 | Ascenseurs | Le badge visiteur au sommet d’un escalier | Dalle fragile : elle tremble, puis cède, chute courte (bulle) | — | La sortie est sur des dalles qui cèdent | Toute la salle | — |

## 2. Open space LCP7 (`lcp7`)

Le bureau : les pièges d’Open space (fauteuils, tiroirs, trappes, imprimantes) et l’affiche de Céline Dion.

- **Courbe** : 1 · 3 · 1 · 3 · 2 · 4 · 4 · 7 · 4 · 3 · 0 · 3, moyenne 2,92. Deux vagues (salles 1–3, puis 5–9) séparées par la salle de réunion, sommet au Couloir technique (DF-16), repos à la Cafétéria avant l’Espace Business.
- **Moment mémorable** : le Coin imprimantes, où les places pour le concert de Céline Dion attendent sur une étagère entre deux imprimantes (trophée « Pour Céline »).
- **Gag propre** : l’affiche du concert de Céline Dion et la réplique « Si c’est pour Céline Dion, on va faire le maximum ! » ; le tableau « Congés » du Directeur de Projets dans la première salle.
- **Temps le plus rapide** : Kévin 53,9 s · Charline 41,8 s.

| # | Salle | Idée | Apprend | Teste | Surprise | Repos | Secret |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Bureau du Directeur de Projets | Le bureau, le tableau blanc « Congés » | — | Un trou de 2 cases au-dessus des câbles | Une ramette en haut d’une étagère | Toute la salle avant le trou | — |
| 1 | Couloir des fauteuils | Le couloir où tout bouge seul | Trappe cachée qui tombe d’une case (sans danger) | Fauteuil qui charge, tiroir qui claque | ⚠️ Fauteuil et tiroir arrivent ensemble, sans bulle ni démonstration sans danger | — | — |
| 2 | Escalier de secours | Grimper des étagères en escalier | Stagiaire (bulle, juste avant le badge) | Tiroir dans le mur de l’escalier | — | Badge x 58 | — |
| 3 | Open space | La première dalle fragile au-dessus des câbles | — | Stagiaire qui fonce, cinq dalles au-dessus des câbles (mortel) | Un café et le secret au-dessus des dalles | — | Charline : étagère au-dessus des dalles (x 77, y 8) |
| 4 | Salle de réunion | Passer sur la table de réunion vitrée | — | Deux dalles de plafond qui tombent | Le badge est posé sur la table | Badge x 88 | — |
| 5 | Coin imprimantes | Trois imprimantes en rafale, le lecteur de badge | — | Feuilles en vol, fauteuil | Les places du concert de Céline Dion, au milieu des imprimantes | Après le lecteur | — |
| 6 | Plateau des stagiaires | Deux stagiaires et deux trappes | — | Stagiaires qui foncent, trappes (chute d’une case) | Les trappes posent le héros devant un stagiaire | — | — |
| 7 | Couloir technique | Trois douches au-dessus d’un sol qui cède | — | On ne peut pas attendre sous les sprinklers : la première paire de dalles tombe d’une marche, la seconde sur les câbles, sous l’étagère basse qui écrase les sauts (dalles mortelles vues à l’Open space, sprinklers au parking : DF-16), dalle de plafond | Le plafond tombe au bout | Badge x 139, au seuil du couloir | — |
| 8 | Cabines téléphoniques | Deux collègues en call autour de dalles au-dessus des câbles | — | CR, dalles mortelles | — | — | — |
| 9 | Archives | Deux étages : les étagères ou la niche | — | Stagiaire et classeurs en haut | Les classeurs tombent du plafond | Badge x 198 | Kévin : niche derrière les cartons (x 188) |
| 10 | Cafétéria | La pause : tickets, café, ramette | — | Rien | — | Toute la salle | — |
| 11 | Espace Business | Le bon de commande sur une étagère gardée | — | Une fosse de câbles de deux cases avant l’étagère (DF-17 : un cran de plus que le parking, la fosse qu’il apprend), bonbonne qui roule, collègue, porte ouverte par le lecteur | La bonbonne dévale quand on prend le bon | — | — |

## 3. Technologies & Services (`ts`)

La salle serveurs, de nuit : nacelles au-dessus des câbles, faux plancher piégé, puis Julien.

- **Courbe** : 0 · 3 · 3 · 4 · 6 · 6 · 4 · 3 · 2 · combat, moyenne 3,44. Montée jusqu’au double sommet Supervision–Faux plancher, redescente vers le sas, puis le duel.
- **Moment mémorable** : le duel avec Julien, Directeur Technologies & Services Pays de la Loire, dans son bureau.
- **Gag propre** : le mur de supervision PRIMO (objet-gag de l’ambiance `night`) ; « nos comptes rendus sont en haute disponibilité ».
- **Temps le plus rapide** : Kévin 114,1 s · Charline 107,5 s (trajet + combat parfait + sortie).

| # | Salle | Idée | Apprend | Teste | Surprise | Repos | Secret |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Accueil T&S | La nacelle qui monte au badge | Nacelle (bulle), sans danger dessous | Rien | Le badge est en haut d’un bloc, derrière un muret qui arrête la course | Toute la salle | — |
| 1 | Fosse à câbles | Traverser la fosse en nacelle | Ne pas traîner sur les dalles (bulle) | Deux nacelles à contretemps et un îlot de dalles au-dessus des câbles (la seconde accoste le bloc d’arrivée, au-dessus d’un puits d’une marche sans câbles), dalle de plafond sur ce bloc | L’îlot cède sous les pieds | Le plot fixe au bout de l’îlot (deux cases, la seconde nacelle y accoste au ras en bas de course), où l’attendre | — |
| 2 | Baies serveurs | Dessus ou dessous des baies | — | Deux sprinklers sur le dessus | Café dans la niche | Badge x 59 | Kévin : niche fermée par des cartons sous les baies (x 53) |
| 3 | Allée froide | Sauter de baie en baie | — | Fosses de câbles sous deux sprinklers | — | Sur les baies | — |
| 4 | Supervision | La salle de supervision, la plus chargée | — | Collègue, tiroir, sprinkler, trappe cachée au-dessus des câbles | ⚠️ Première visio du jeu, au milieu de six dangers, sans bulle ni démonstration | — | Charline : sur la passerelle de supervision (x 90, y 8) |
| 5 | Faux plancher | Le sol ment | — | Deux rangées de trappes cachées au-dessus des câbles, sprinkler, dalle de plafond | Les trappes ne se voient pas | Badge x 102 | — |
| 6 | Salle des onduleurs | Les tiroirs au bord des fosses | — | Le tiroir repousse vers une fosse de câbles, deux cases plus loin (×2) | — | Entre les deux fosses | — |
| 7 | Salle de refroidissement | Le grand bloc de baies sous deux douches | — | Sprinklers sur le bloc, fosse de câbles profonde | — | Ramette au début | — |
| 8 | Sas de sécurité | Le lecteur de badge sous une dalle de plafond | — | Dalle de plafond, stagiaire dans le sas | La porte s’ouvre sur l’arène | Badge x 163, café | — |
| 9 | Bureau de Julien | Le duel | Lecture des attaques télégraphiées | Combat de boss | La grille se ferme | Après la signature | — |

⚠️ Manque : l’Allée froide (3) et la Salle de refroidissement (7) reprennent la même idée (baies + sprinklers + fosses de câbles).

## 4. Comité de pilotage (`copil`)

Le siège régional : visios, vidéoprojecteurs et la vanne qui coupe les sprinklers.

- **Courbe** : 1 · 5 · 3 · 7 · 1 · 1 · 2 · 0 · 6 · 7 · 2, moyenne 3,18. Deux sommets (Grande salle, puis Reprographie–Archives) séparés par une longue respiration (Amphi, Régie, Espace café VIP).
- **Moment mémorable** : la Grande salle du COPIL, une table de 14 cases balayée par deux vidéoprojecteurs.
- **Gag propre** : la feuille de route en post-it et le coin café (objets-gags de l’ambiance `corporate`) ; le CR validé attend pile sous un sprinkler.
- **Temps le plus rapide** : Kévin 50,7 s · Charline 43,4 s.

| # | Salle | Idée | Apprend | Teste | Surprise | Repos | Secret |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Salle Erdre | Monter sur la table de réunion | L’aspirateur sert de tremplin (rappel) : enfermé entre la table et une console vitrée basse (une case, elle ne cache pas le héros), il mène aux tickets du haut | Rien | Les tickets au-dessus de la console | Toute la salle | — |
| 1 | Couloir des visios | Un couloir d’appels | — | Collègue, visio, tiroir en bas, deux sprinklers en haut | — | — | Charline : sur la mezzanine (x 32, y 8) |
| 2 | Salle de crise | Deux stagiaires et une visio en hauteur | — | Stagiaires qui foncent, invitations d’en haut | — | Mezzanine du haut | — |
| 3 | Grande salle du COPIL | La table balayée par les slides | Vidéoprojecteur (bulle) | Deux vidéoprojecteurs, stagiaire sur la table, dalles de plafond, trappe au-dessus des câbles | La trappe au bout de la table | Badge x 61 | — |
| 4 | Amphi des KPI | Les gradins sous un vidéoprojecteur | — | Slides en cloche dans l’escalier | — | Haut des gradins | — |
| 5 | Régie | La vanne qui coupe tous les sprinklers | La vanne (bulle) | Sprinkler au-dessus de la vanne | Toute l’étape s’arrête d’arroser | Badge x 117 | Kévin : niche sous la régie (x 111), avec un café |
| 6 | Ascenseur de direction | Deux nacelles et une visio entre elles | — | Nacelles au-dessus des câbles, une case de vide à chaque passage (la première monte d’un puits sans câbles, avec une case de sol à sa droite ; la seconde descend dans un puits d’une marche), invitations sur la plate-forme | — | — | — |
| 7 | Espace café VIP | La pause café | — | Rien | — | Toute la salle, badge x 141, café | — |
| 8 | Reprographie | La salle des copies | — | Trois sprinklers, fauteuil, imprimante, fosse de câbles de trois cases (Kévin la passe en courant, jamais à l’arrêt ; Charline au double saut : DF-16) | Les ramettes font un mur | — | — |
| 9 | Archives de direction | Le sol ment, le plafond aussi | — | Classeurs qui tombent, deux rangées de trappes au-dessus des câbles | — | — | — |
| 10 | Escalier du toit | Le CR validé sous un sprinkler et un vidéoprojecteur | — | Sprinkler et slides sur l’objet clé | La nacelle remonte vers le CR | — | — |

⚠️ Manque : les Archives de direction (9) reprennent le Faux plancher de T&S (trappes cachées au-dessus des câbles) avec les classeurs des Archives de LCP7 ; aucune idée propre.

## 5. Power UP Tour (`rooftop`)

La finale de l’histoire, à ciel ouvert : trous dans la toiture, nacelles au-dessus du vide, puis Rodolphe à l’Espace VIP. Chaque salle combine un danger connu avec le vide (DF-1, PE-2).

- **Courbe** : 1 · 2 · 3 · 3 · 3 · 7 · 4 · 4 · 4 · 2 · 2 · combat, moyenne 3,18 (2,00 avant la refonte de décembre 2026). Montée par paliers jusqu’au Toit végétalisé, trois salles soutenues, l’Héliport, puis le repos de la Terrasse VIP avant le duel.
- **Moment mémorable** : la traversée du grand vide en nacelles à contretemps (Terrasse haute → Allée des parasols), puis l’Héliport.
- **Gag propre** : le food truck garé au bord du toit (objet-gag de l’ambiance `dusk`), la flaque de champagne de la Terrasse VIP, et « buffet pour tout le monde ! ».
- **Temps le plus rapide** : Kévin 122,8 s · Charline 112,4 s (trajet + combat parfait + sortie).
- **Combinaisons propres au toit** : tranchée de câbles entre deux clims (2), trappe cachée au pied d’une clim (2), îlot qui cède sous l’arrosage (6), câbles puis passerelle fragile sous un fauteuil (7), deux îlots fragiles sous les invitations (8), passerelle fragile puis réception devant une case de câbles (9), flaque de champagne devant un invité au téléphone (10).
- **Arrivées sûres** : au moins une seconde de course libre après chaque badge (`tests/level.test.js::leaves a second of free running after every badge`) ; aucun câble là où une nacelle arrive en haut (`::never lands a hero stepping off a lift top onto a danger`, toutes les étapes) ; câbles, clim, puits sous la première nacelle et sprinklers du jardin : `::the rooftop’s void and cables (DF-14)`.
- **Une glissade coûte une marche** (DF-14, tour 15) : dans les trois salles du pic, la trappe cachée de la Toiture technique, le dessous des deux dernières nacelles de l’Allée des parasols et les deux îlots des Panneaux solaires tombent sur une marche (`::… lands a hero on a step, alive (DF-14)`) ; aux Panneaux solaires, une case de toit sépare les câbles de la clim, comme à la Sortie de secours.

| # | Salle | Idée | Apprend | Teste | Surprise | Repos | Secret |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Cage d’escalier | Descendre la cage d’escalier jusqu’au toit | Le palier du bas cède, chute d’une case : sur le toit, les dalles sont fragiles ; la marche qui le prolonge est à sa hauteur (GP-5, tour 15 : plus de saut de huit cases vers une marche hors cadre) | Rien | — | Toute la salle | — |
| 1 | Sortie de secours | Le premier trou dans la toiture | Le vide renvoie au badge (bulle) | Câbles devant un bloc de clim, une case de toit entre les deux (un saut trop court qui cogne la clim retombe sur le toit, pas dans les câbles), fauteuil au bord du trou | — | Badge x 20, au pied de la cage : sept cases de course libre avant les câbles | Charline : café et secret sur une clim en hauteur (x 39, y 8) |
| 2 | Toiture technique | Des clims comme pierres de gué | La nacelle (bulle) | Trappe cachée après le fauteuil, au pied de la première clim (elle tombe d’une marche : x 43–44), clim de trois cases, tranchée de câbles (x 48–49), puis le vide avant le badge | La nacelle dépose sur un palier, une marche sous la terrasse (x 58–59) | Badge x 54 | — |
| 3 | Terrasse haute | La terrasse, puis les nacelles au-dessus du grand vide | Les nacelles à contretemps (bulle) | Collègue et visio sur la terrasse, trois nacelles (la première accoste au ras du toit, au-dessus d’un puits d’une marche : la rater coûte un saut, pas une vie) | Le grand vide de 12 cases | Le sol avant les nacelles | Kévin : niche sous la terrasse, derrière les cartons, sous un sprinkler (x 65) |
| 4 | Allée des parasols | L’arrivée des nacelles | — | Puits d’une marche sous la nacelle du milieu (x 81–82 : du côté d’où l’on tombe, trop loin de la nacelle suivante pour servir de raccourci) et sous la dernière, qui accoste le rebord du badge (x 87–88 : un saut vers ce rebord), trappe cachée au-dessus du vide, fauteuil, flaque devant la visio | La trappe est juste après le badge | Badge x 92 | — |
| 5 | Toit végétalisé | Le jardin arrosé : dessus ou dessous la pergola | — | Visio, stagiaire au bord d’un trou, trois sprinklers (au-dessus du toit, à deux cases des trous : aucun n’arrose un bord de réception), îlot de trois cases, dalles, fauteuil | Deux routes | — | — |
| 6 | Château d’eau | Un îlot entre deux trous sous l’arrosage | — | L’îlot cède au milieu, deux sprinklers, fauteuil en haut | On ne peut pas attendre sur l’îlot | Badge x 117, sous le bout de la pergola : une seconde de course avant le premier trou | — |
| 7 | Antenne relais | Une passerelle fragile au-dessus du vide | — | Câbles, passerelle, fauteuil qui charge, visio au bout | Le fauteuil fait céder la passerelle | — | — |
| 8 | Panneaux solaires | Deux îlots fragiles entre les trous | — | Câbles devant la clim (une case de toit entre les deux), îlots qui cèdent (chacun sur une marche, le vide entre eux), invitations de la visio | La réception cède aussi | — | — |
| 9 | Héliport | La nacelle vers l’héliport ; elle monte entre le toit et un rebord d’une case dont la rubalise se voit au départ (GP-5, tour 15 : un saut de son pied vers le pilier x 194 tombait sans bord balisé dans le cadre) | — | Passerelle fragile, réception sur le toit puis une case de câbles (tour 15 : deux cases attrapaient le saut ordinaire) | On se pose sur l’hélipad | En haut de la nacelle | — |
| 10 | Terrasse VIP | Le cocktail avant la scène | — | Flaque de champagne, invité VIP au téléphone (collègue : CR ou double saut) | On glisse vers l’invité | Café, ramette, badge x 217 | — |
| 11 | Espace VIP | Le duel avec Rodolphe, Directeur Région Ouest | Lecture des attaques télégraphiées | Combat de boss | La grille se ferme | Après la signature | — |

## 6. Bonus : Intercontrat (`intercontrat`)

Le plateau de l’intercontrat : étagères à escalader, ascenseurs et tickets partout.

- **Courbe** : 1 · 2 · 2 · 5 · 1 · 2 · 3 · 2 · 1 · 2 · 1 · 1, moyenne 1,92. ⚠️ Plate après le Plateau des consultants : aucune alternance nette tension/repos.
- **Moment mémorable** : l’Escalier des étagères, trois ascenseurs vers le café tout en haut.
- **Gag propre** : « des étagères à escalader… on appelle ça de la montée en compétences ». ⚠️ Aucun objet-gag de décor (`planJokes` ne couvre pas l’ambiance `idle`).
- **Temps le plus rapide** : Kévin 54,8 s · Charline 40,2 s.

| # | Salle | Idée | Apprend | Teste | Surprise | Repos | Secret |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Accueil | L’arrivée sur le plateau | — | Aspirateur | Tickets sur l’étagère du haut | Toute la salle | — |
| 1 | La fosse | Deux ascenseurs au-dessus des câbles | — | Tiroir au bord, fosse, ascenseurs de hauteurs différentes (le premier accoste au ras du bord) | — | — | — |
| 2 | Coin formation | Douze tickets et un sprinkler | — | Fauteuil, sprinkler | — | Badge x 48 | Charline : rebord haut (x 45, y 8) |
| 3 | Plateau des consultants | Deux ponts de dalles au-dessus des câbles | — | Dalles mortelles, fauteuil | — | Badge x 78 | — |
| 4 | L’escalier des étagères | Monter par trois ascenseurs | — | Ascenseurs au-dessus des câbles (le premier accoste au ras du plateau, au-dessus d’un puits d’une marche ; un autre puits au pied du bloc d’arrivée) | Café au sommet | Le sommet | — |
| 5 | Salle des entretiens | Deux visios entre les box d’entretien | — | Invitations à sauter | — | Sur les box | — |
| 6 | Salle e-learning | Deux fauteuils entre les postes | — | Fauteuils, sprinkler | — | — | — |
| 7 | Bibliothèque | Dessus ou dessous des étagères | — | Sprinkler, stagiaire | — | Sur les étagères | Kévin : niche derrière les cartons (x 145) |
| 8 | Mur des CV | Grimper le mur des CV jusqu’au badge | — | Tiroir dans le mur | — | Badge x 178 | — |
| 9 | Salle du courrier | Deux aspirateurs, piles de courrier | — | Tremplins vers les piles | — | Sur les piles | — |
| 10 | Ascenseur panoramique | Deux ascenseurs à contretemps au-dessus des câbles | — | Passer d’un ascenseur à l’autre (une marche de sol avant le bloc d’arrivée : un saut trop court ne tue pas) | — | — | — |
| 11 | Départ en mission | L’ordre de mission sur une étagère | — | Imprimante | — | — | — |

## 7. Bonus : Salle de pause (`pause`)

Un aller-retour : le badge de la cafét’ est au fond, la sortie au milieu, et les bonbonnes dévalent au retour.

- **Courbe** : 1 · 2 · 2 · 2 · 4 · 0 · 2 · 3, moyenne 2,00 ; puis tout le retour avec les bonbonnes aux trousses.
- **Moment mémorable** : la course du retour, les bonbonnes d’eau derrière soi.
- **Gag propre** : « Les bonbonnes, pour le service technique » ; la file du micro-ondes.
- **Temps le plus rapide** : Kévin 54,3 s · Charline 49,4 s.

| # | Salle | Idée | Apprend | Teste | Surprise | Repos | Secret |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Porte de la cafét’ | Une petite fosse et un placard | — | Fosse de câbles | Café dans le placard | Départ | Kévin : placard fermé par un carton (x 11), avec un café |
| 1 | Coin café | Collègue et stagiaire au comptoir | — | CR, stagiaire | — | Étagère du haut | — |
| 2 | Tisanerie | Deux fauteuils | — | Fauteuils | — | Étagère du haut | — |
| 3 | File du micro-ondes | Deux collègues en file, la sortie au passage | — | CR | La sortie est ici, fermée tant qu’on n’a pas le badge | Étagère du haut | — |
| 4 | Baby-foot | Les tables de baby-foot | — | Stagiaire, visio, trappe au-dessus des câbles | — | Badge x 81 | Charline : au-dessus du baby-foot (x 86, y 8) |
| 5 | Distributeurs | Les piliers des distributeurs | — | Rien | — | Toute la salle | — |
| 6 | Coin sieste | Aspirateur et poufs | Trappe cachée (chute d’une case) | Aspirateur | — | Badge x 127 | — |
| 7 | Fond de la salle | Le badge cafét’, puis la course | Bonbonnes (bulle : file à gauche) | Bonbonnes qui roulent, fauteuil | Le niveau se rejoue à l’envers | — | — |

## 8. Bonus : Séminaire annuel (`seminaire`)

Le centre des congrès : gradins, scène, régie et cocktail.

- **Courbe** : 1 · 3 · 2 · 8 · 3 · 4 · 3 · 6 · 4 · 3 · 1 · 2 · 4, moyenne 3,38. ⚠️ Pic à 8 sous le vidéoprojecteur, plus du double de la moyenne.
- **Moment mémorable** : la sortie en haut des gradins de la photo de groupe.
- **Gag propre** : le photomaton (objet-gag de l’ambiance `event`) ; « les petits-fours n’attendront pas le prochain COPIL ».
- **Temps le plus rapide** : Kévin 51,9 s · Charline 46,8 s.

| # | Salle | Idée | Apprend | Teste | Surprise | Repos | Secret |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0 | Accueil des participants | Le comptoir d’accueil | — | Aspirateur | — | Toute la salle | — |
| 1 | Plénière | Les gradins de la plénière | — | Stagiaire sur les gradins, dalles au-dessus des câbles | Café en haut | — | — |
| 2 | Passerelle lumière | Trois petites passerelles au-dessus des câbles | — | Sauts, dalle de plafond | — | Badge x 41 | — |
| 3 | Sous le vidéoprojecteur | La scène de la keynote | — | Vidéoprojecteur, stagiaire, visio, deux sprinklers, dalle de plafond, trappe | — | Badge x 63 | — |
| 4 | Coulisses | La vanne des coulisses | Vanne (rappel) | Fauteuil, tiroir, sprinkler | — | Badge x 90 | Charline : rebord des coulisses (x 86, y 8) |
| 5 | Loges | Deux stagiaires entre les trappes | — | Trappes cachées (chute d’une case), stagiaires qui foncent | — | Étagères des loges | — |
| 6 | Scène | Trois nacelles au-dessus des câbles, un vidéoprojecteur | — | Trois nacelles côte à côte à contretemps, qui accostent les deux quais (sous la première et la dernière, un puits d’une marche : les câbles restent sous celle du milieu) ; slides, dalle de plafond au-dessus du quai | — | Le quai avant les nacelles | — |
| 7 | Régie son | Deux ponts de dalles sous le plafond qui tombe | — | Dalles mortelles, dalles de plafond | — | — | — |
| 8 | Cocktail | Le badge séminaire au bar | — | Imprimante, visio, deux sprinklers | Le badge est sous un sprinkler | Nacelle | Kévin : niche du bar (x 172), avec un café |
| 9 | Ateliers | Tables d’atelier et deux vidéoprojecteurs | — | Slides en cloche, sprinkler | — | — | — |
| 10 | Buffet | Le buffet | — | Collègue | Café sur le buffet | Toute la salle | — |
| 11 | Vestiaire | Collègue et visio | — | CR, invitations d’en haut | — | Badge x 235 | — |
| 12 | Photo de groupe | Les gradins de la photo, la sortie au sommet | — | Stagiaire, collègue, dalles de plafond | La sortie est en haut des gradins | — | — |

⚠️ Manques : les Loges (5) et la Régie son (7) reprennent les trappes ou dalles au-dessus des câbles des Archives de direction (COPIL) et du Faux plancher (T&S) ; la Scène (6) reprend les nacelles à contretemps du parking (Gaine technique) et du toit.
