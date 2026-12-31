# BC Bus Departures

Les **prochains passages des bus** en temps réel et l’**état des lignes
rapides** près de chez vous, dans Gladys, pour les réseaux de bus de
Colombie-Britannique hors du Grand Vancouver : Victoria, Kelowna, Nanaimo,
Kamloops, la vallée du Fraser, l’Okanagan, les Kootenays, Whistler,
Squamish, Prince George et les autres (35 en tout).

**Source des données : BC Transit.** Intégration non officielle : elle n’est
ni affiliée à BC Transit, ni approuvée par BC Transit. BC Transit et son logo
sont des marques de commerce ou des marques officielles de BC Transit ;
l’intégration, ses appareils et ses widgets ne portent ni l’un ni l’autre
(les conditions d’utilisation des données ouvertes de BC Transit interdisent
l’usage de son nom de domaine, de ses marques de commerce et de ses marques
officielles).

Elle a été testée sur les flux réels du serveur de données ouvertes, jamais
dans une vraie maison : dites-nous sur le forum Gladys comment elle se
comporte chez vous.

Pour le Grand Vancouver (TransLink), installez plutôt l’intégration
TransLink.

## Démarrer en 3 étapes

Aucune connaissance technique n’est nécessaire, et aucun compte : il n’y a
**rien à créer, aucune clé**.

1. **Vérifiez l’adresse de votre maison dans Gladys** : _Paramètres →
   Maisons_. La maison doit avoir une position sur la carte. L’intégration
   s’en sert pour trouver les arrêts près de chez vous. La position reste
   dans votre Gladys.
2. **Installez l’intégration** depuis le catalogue des intégrations, et
   acceptez l’accès à la position de la maison. Ouvrez sa page de
   configuration et cliquez sur **Enregistrer**, sans rien remplir.
3. Ouvrez l’onglet **Découverte** de l’intégration. Les 3 arrêts les plus
   proches de chez vous y sont proposés, avec leur nom et la direction de
   leurs lignes, par exemple « Victoria – UVic Exch Bay D (4 → Downtown) »,
   ainsi que l’appareil **BC – Lignes rapides** quand votre réseau a une
   ligne rapide. Cliquez sur **Ajouter** sur chacun de ceux que vous voulez.

C’est tout. Vous avez maintenant les **prochains passages** à chaque arrêt.

Vous n’avez pas à choisir votre réseau : l’intégration le connaît d’après les
arrêts. Le champ **Réseaux** de la configuration ne sert qu’à limiter aux
réseaux cochés les arrêts près de chez vous, la recherche d’arrêts et les
lignes rapides (utile entre deux réseaux, près de Duncan ou dans la vallée
du Fraser).

Le message en haut de la page de configuration dit quoi faire ensuite. Par
exemple : « Prêt : 3 arrêts et les lignes à ajouter. Ouvrez l’onglet
Découverte… ».

Les noms des appareils commencent par le nom de leur réseau
(**Victoria –**, **Kelowna –**…) : on les retrouve facilement dans la liste
des appareils de Gladys. Vous pouvez les renommer librement dans Gladys.

### Afficher les passages sur le tableau de bord

1. Ouvrez le tableau de bord, puis cliquez sur **Modifier**.
2. Ajoutez un widget et choisissez **Passages des bus**.
3. Choisissez l’arrêt, puis enregistrez.

Le widget **État des lignes rapides** s’ajoute de la même façon.

Les passages suivis en temps réel sont en vert. Les horaires prévus portent
un **~** et sont en gris : « ~12 min » veut dire « prévu dans 12 minutes ».

## D’où viennent les passages

- **Bus** : les prévisions en temps réel du serveur de données ouvertes
  (GTFS-Realtime, HTTPS, ouvert, sans clé), un flux par réseau, lu une fois
  par minute pour tous vos arrêts de ce réseau à la fois. Le serveur les
  reconstruit environ toutes les 15 secondes ; l’intégration ne les lit pas
  plus souvent que toutes les 27 secondes. Un arrêt n’attend que les flux de
  ses propres réseaux.
- **Un réseau sans temps réel en ce moment** : quand le flux d’un réseau ne
  contient aucun bus (un petit réseau la nuit, ou un flux retiré),
  l’intégration n’affiche pas « aucun passage ». Pour les 21 réseaux que
  Transitous charge (Victoria, Nanaimo, Kamloops, la vallée du Fraser…), la
  grille horaire prend le relais pour les 12 heures à venir, chaque horaire
  marqué **~** (si le prochain bus est plus tardif, les passages sont
  inconnus) ; pour les
  autres (Kelowna, Kitimat-Stikine, Quesnel, Williams Lake, Revelstoke,
  Merritt, Mount Waddington, Salt Spring Island, Smithers, West Coast,
  Pemberton Valley, Clearwater, 100 Mile House, Ashcroft), les passages sont
  inconnus.
- **Directions et descriptions des arrêts** : Transitous, un service
  communautaire gratuit, interrogé environ une fois par jour et par arrêt (un
  redémarrage de l’intégration le réinterroge), pour les réseaux qu’il
  charge ; ailleurs les destinations viennent de la liste d’arrêts livrée
  avec l’intégration.
- **État des lignes rapides** : les alertes de service de chaque réseau
  utilisé, lues toutes les 2 minutes.

Quand le serveur répond par une erreur, est surchargé (HTTP 429, 5xx) ou ne
répond pas, l’intégration laisse ce flux tranquille une minute, puis 2, 4…
jusqu’à 6 heures, ou plus si le serveur le demande (`Retry-After`, plafonné à
6 heures). Chaque réseau a sa propre pause : Kelowna en échec n’arrête pas
Victoria. Cette pause survit à un redémarrage de l’intégration. Une lecture
ratée ne change rien aux appareils ; après environ 3 minutes (3 lectures
ratées de suite au moins), ils affichent 999 et une ligne vide (arrêts),
`Inconnu` (lignes rapides) et « Pas de données pour l’instant » dans le
résumé, et la ligne d’état de l’intégration dit quand aura lieu le prochain
essai, jusqu’à la prochaine bonne lecture. Les widgets et les actions de scène
le disent aussi. Une ligne perturbée ou rétablie entre-temps lance ses scènes,
une fois, à la première bonne lecture. Au-delà de 5 minutes, « Passage
imminent » n’annonce pas en retard les seuils franchis entre-temps.

La licence de BC Transit sur ses données est révocable : si un flux disparaît
(le serveur répond 404 ou 410), les appareils de ce réseau affichent les
passages inconnus après environ 3 minutes, pas d’anciennes valeurs. Un tel
flux (ou un flux qui répond par une page HTML) est demandé une fois par
intervalle de rafraîchissement, quel que soit le nombre d’arrêts du réseau.

## Suivre d’autres arrêts (travail, école…)

Pour un arrêt loin de chez vous :

1. En bas de la page de configuration, cliquez sur **Chercher un arrêt**.
   Tapez une rue, un terminus ou le numéro de l’arrêt, par exemple « Douglas
   Fort » ou « Orchard Park ».
2. La réponse liste les arrêts avec leur numéro, leur réseau et la direction
   de leurs lignes, par exemple
   `100032 — Victoria – Douglas St at Fort St (95 → Downtown, …)`.
3. Copiez le numéro (`100032`) dans **Arrêts**, enregistrez, puis ajoutez
   l’arrêt dans l’onglet **Découverte**.

Le numéro est celui à 6 positions inscrit sur le panneau de l’arrêt. Chaque
quai d’un terminus a son propre numéro (Legislature Exch est `100002`, son
quai A `102211`). Quand des réseaux sont cochés dans **Réseaux**, la
recherche ne regarde que ces réseaux ; un numéro d’arrêt complet est trouvé
dans tous les réseaux.

### Pour aller plus loin

Le champ **Arrêts** accepte plusieurs numéros séparés par des virgules, un
filtre de lignes après `@` et un nom après `:`.

| Saisie                     | Signification                            |
| -------------------------- | ---------------------------------------- |
| `100032`                   | toutes les lignes qui passent à l’arrêt  |
| `100032@95`                | la ligne 95 seulement                    |
| `100032@95\|70`            | les lignes 95 et 70                      |
| `100032@95:Bus du travail` | la ligne 95, affichée « Bus du travail » |
| `103079@97`                | la 97, à Orchard Park Exchange (Kelowna) |
| `100000`                   | UVic Exch Bay D (Université de Victoria) |

Les lignes s’écrivent comme sur les panneaux : `95`, `27X`, `1A`. Un zéro en
tête peut être tapé ou non.

## Ce que contient chaque appareil

**Arrêt :**

- **Prochain passage**, **Passage 2**… : les minutes d’attente. 999 veut dire
  qu’aucun passage n’arrive, ou pas de données pour l’instant.
- **Ligne du prochain passage**… : la ligne (« 95 », « 27X »).
- **Prochains passages** : un résumé, par exemple `95 3 min · 70 11 min`.

**BC – Lignes rapides :** pour chaque ligne rapide des réseaux utilisés
(Victoria 95, Kelowna 97, Nanaimo 1), un **état** (`Normal`, `Perturbé`,
`Avis` ou `Inconnu`) et le **message** de l’alerte. L’appareil ne montre que
les lignes de vos réseaux : ceux cochés dans **Réseaux**, sinon les réseaux
de vos arrêts. Une alerte sur toute la ligne avec un service interrompu,
réduit ou de gros retards est une perturbation ; toute autre annonce est un
avis. La plupart des alertes nomment un arrêt (arrêt fermé ou déplacé) : une
telle alerte sur un arrêt de la ligne s’affiche en **avis** de la ligne, pas
en perturbation. `Inconnu` : le flux d’alertes de ce réseau a plus de 10
minutes, ou n’a pas été lu depuis un moment.

## Scènes

**Déclencheurs :**

- **Passage imminent** : un passage passe sous 1, 2, 3, 5, 10 ou 15 minutes.
  Exemple : « quand le 95 est à 5 minutes, allumer la lumière de l’entrée ».
- **État d’une ligne modifié** : une ligne rapide est perturbée, revient à la
  normale ou reçoit un avis. Exemple : « si la Victoria 95 reçoit un avis,
  m’envoyer un message ».

**Actions :**

- **Lire les prochains passages** : par exemple un message chaque matin
  « Votre 95 passe dans {{minutes}} minutes ». Quand l’arrêt n’est plus
  desservi, ou que le service d’horaires ne le connaît pas, l’action réussit
  quand même : le **Tableau des passages** (`summary`) vaut « Arrêt plus
  desservi » ou « Horaire indisponible », et les nombres (`minutes`,
  `following_minutes`, `count`) sont **vides**. `count` vaut 0 seulement quand
  aucun passage n’est annoncé. Quand le serveur de données ne répond pas,
  l’action échoue et ne donne aucune valeur. Dans les deux cas, la condition
  « `count` = 0 » est fausse.
- **Lire l’état d’une ligne** : renvoie l’état, le message de l’alerte et
  `normal` (vrai ou faux).

## Dépannage

| Message ou symptôme                                                              | Que faire                                                                                                                                                                  |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| « indiquez l’adresse de votre maison »                                           | _Paramètres → Maisons_ : placez la maison sur la carte, puis enregistrez de nouveau la configuration.                                                                      |
| « Gladys n’a pas partagé la position de votre maison »                           | Réinstallez l’intégration et acceptez l’accès à la position, ou tapez des numéros d’arrêt.                                                                                 |
| Rien dans l’onglet Découverte                                                    | Lisez le message de la page de configuration : il dit ce qui manque.                                                                                                       |
| Aucun arrêt près de chez moi, la maison étant en Colombie-Britannique            | Décochez les **Réseaux** qui ne sont pas les vôtres (ou décochez-les tous).                                                                                                |
| « L’arrêt … n’est pas dans la liste des arrêts »                                 | Vérifiez le numéro du panneau. Un arrêt tout neuf arrive avec la version suivante de l’intégration.                                                                        |
| « Le serveur de données ouvertes a mal répondu ces derniers temps : … »          | Rien à faire : l’intégration réessaie d’elle-même à ce moment ; les appareils affichent 999 / `Inconnu`.                                                                   |
| « … : pas de service ou flux temps réel vide pour l’instant, passages inconnus » | Le réseau ne publie aucun bus en ce moment (la nuit), son flux a été retiré ou son en-tête a plus de 10 minutes : attendez la lecture suivante. Le statut reste connecté.  |
| Un arrêt reste à 999                                                             | Aucun passage à venir (la nuit), ou un filtre de lignes qui ne correspond à aucune ligne de l’arrêt.                                                                       |
| « Arrêt plus desservi »                                                          | Le réseau a supprimé, déplacé ou suspendu cet arrêt. Choisissez-en un autre avec « Chercher un arrêt » ; l'appareil remarche tout seul si l'arrêt est de nouveau desservi. |
| Pas d’appareil **BC – Lignes rapides**                                           | Vos réseaux n’ont pas de ligne rapide (seuls Victoria, Kelowna et Nanaimo en ont une).                                                                                     |

## Vie privée, données et licences

- La position de la maison ne sert qu’à chercher les arrêts proches, dans la
  liste d’arrêts livrée avec l’intégration : elle n’est envoyée nulle part.
- **Source des données : BC Transit.** Le GTFS statique (la liste des
  arrêts, mise à jour à chaque version), le temps réel et les alertes, sous
  les [conditions d’utilisation des données ouvertes de BC Transit](https://www.bctransit.com/open-data/terms-of-use/)
  (« BC Transit Open Data Terms of Use ») : une licence limitée et révocable
  d’utiliser, reproduire et redistribuer les données, BC Transit nommé comme
  source. Les données sont fournies « telles quelles » et « selon leur
  disponibilité », sans garantie de BC Transit. Flux :
  [données ouvertes de BC Transit](https://www.bctransit.com/open-data/).
- BC Transit et son logo sont des marques de commerce ou des marques
  officielles de BC Transit ; cette intégration est non officielle, ni
  affiliée à BC Transit, ni approuvée par BC Transit.
- Directions, descriptions des arrêts et grilles horaires :
  [Transitous](https://transitous.org/sources/), un service communautaire
  gratuit, à partir des données de BC Transit.
- Code de l’intégration : licence Apache 2.0.
