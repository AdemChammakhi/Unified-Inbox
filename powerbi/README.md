# Rapports de l’agence MedTours

Dans le CRM, ouvrez **Rapports de l’agence**. Tout membre de l’équipe connecté au CRM peut consulter les indicateurs de l’agence avec sa session habituelle. Les responsables et les administrateurs disposent aussi de la répartition nominative des portefeuilles. Chaque commercial retrouve les rendez-vous de son propre agenda.

Le bouton **Tableau de bord** ouvre quatre pages. **Accueil** regroupe les cartes avec courbes de tendance, les taux, les canaux, les campagnes et l’entonnoir. **Prospects** détaille les étapes, les statuts et le temps mesuré. **Appels** analyse le journal de téléphonie. **Agents** rassemble les répartitions et le tableau de synthèse. Un commercial y retrouve son propre portefeuille. Les responsables et les administrateurs voient l’équipe. Le lecteur Power BI privé ouvre la page choisie dans le CRM.

Les dates sont exprimées à Tunis. Pour les dossiers, la sélection porte sur la date de création. Un appel est compté à sa date d’appel et une durée à la sortie de l’étape. Le taux de gain rapporte les qualifications du groupe « Gagné » à l’ensemble des dossiers sélectionnés. Un appel entrant sans réponse ou occupé est manqué. Le taux de non-réponse compte le statut « Sans réponse » sur tous les appels. Les saisies manuelles sans chronométrage sont exclues de la moyenne. L’historique antérieur enregistre seulement la qualification. Les intervalles clos qui ne peuvent pas être rattachés à une étape unique figurent sous « Étape historique indéterminée ». Les changements d’étape des dossiers avec un contact identifié conservent désormais leurs bornes exactes.

- **Commercial** affiche les premiers contacts, les canaux, les étapes, les campagnes et, selon votre rôle, la charge de l’équipe. Les filtres portent sur la date du premier contact à Tunis et le canal.
- **Opérations** regroupe les conversations en attente, les délais de réponse et les rendez-vous.
- **Satisfaction client** présente les résultats de l’enquête, les produits, les motifs et le suivi après appel.
- **Archives** reprend l’export commercial sur la période indiquée dans la vue.

Les vues issues de l’activité du CRM sont relues chaque minute lorsque la page est ouverte. En tant que responsable ou administrateur, choisissez **Version Power BI** pour ouvrir le rapport Microsoft privé. Ce lecteur utilise le compte Microsoft auquel l’accès au rapport a été accordé. **Revenir au rapport CRM** retrouve les indicateurs dans la session du CRM.

## Lire et actualiser les rapports

**Activité commerciale** présente l’acquisition, les horaires, les campagnes, le pipeline et l’attente sur la période indiquée dans les pages d’archive. Les pages **CRM · activité** et **CRM · réponses** utilisent les données du dernier rafraîchissement. Le premier contact est daté à l’heure de Tunis. Le délai d’attente part du dernier message entrant resté sans réponse. Les appels téléphoniques sont exclus des indicateurs de première réponse.

**Satisfaction client** utilise l’enquête téléphonique AGILISS importée depuis le classeur `MedTours_satisfaction_analysis.xlsx`. Les feuilles **By agent** et **KPIs** permettent de vérifier les effectifs. Le taux de satisfaction divise la somme des avis « Très satisfait » et « Satisfait » par le nombre d’avis exprimés, qui inclut aussi les avis « Insatisfait ». La couverture divise le nombre de clients joints par la taille de la base. Le taux de refus divise les refus par les clients joints. Une nouvelle enquête importée met à jour ces résultats. Les pages Power BI portant la mention **enquête de référence** conservent les chiffres publiés pour cette enquête.

Les projets privés **Commercial.pbip** et **Satisfaction.pbip** s’ouvrent dans Power BI Desktop avec leurs dossiers adjacents `.Report` et `.SemanticModel`. Après ouverture, cliquez sur **Actualiser** pour remplir le modèle. Le paramètre **UtiliserFluxCRM** active le connecteur Web. Chaque projet indique son point d’accès HTTPS dans **UrlFluxCRM**. Dans les paramètres de la source, choisissez **De base**, le compte de lecture `powerbi` et son mot de passe de service.

## Export CSV des indicateurs

Dans Power BI, **Exporter en CSV** ouvre un tableau commun aux pages du rapport. Choisissez la rubrique, les indicateurs, le détail et, pour l’activité commerciale, la période. Dans le menu **…** du tableau **Données à exporter**, choisissez **Exporter les données**, **Données résumées** et le format **CSV**. La colonne **Unité** distingue les effectifs, pourcentages, heures et secondes.

Dans Medbox, le bouton **Exporter en CSV** télécharge les indicateurs du rapport. La commande de personnalisation à sa droite permet de choisir les rubriques, les indicateurs, les dates, le séparateur et les points des mini-courbes. **Enregistrer mes choix** mémorise aussi le nom du fichier et le libellé du bouton pour ce compte dans ce navigateur. L’enquête AGILISS couvre l’intégralité de l’extrait importé. Les durées indisponibles donnent une cellule vide.

## Connexion au CRM

Les modèles accèdent à `/api/powerbi/prospects` et `/api/powerbi/satisfaction`. Le premier fournit les champs de reporting par conversation. Le second fournit l’extrait agrégé de l’enquête. Pour préparer une nouvelle enquête avec la même structure, exécutez la commande suivante depuis la racine du projet, avec Python et `openpyxl` installés.

```sh
python powerbi/import_survey.py "chemin/MedTours_satisfaction_analysis.xlsx" --charts "chemin/vers/les/trois/graphiques"
```

Le script génère `server/data/powerbi/survey.json` et vérifie la concordance du classeur, de l’entonnoir, de la carte des causes et du diagramme de flux. Les projets privés et les extraits locaux sont exclus du dépôt et des images Docker.

En production, le workflow de déploiement transmet le secret d’environnement GitHub `MEDTOURS_POWERBI_CONFIG_B64` au programme `server/scripts/installPowerbiConfig.js`. Ce secret contient un objet JSON en UTF-8 encodé en base64, avec les clés `workspaceId`, `salesId`, `satisfactionId`, `tenantId` (facultatif), `feedHash` et `survey`. Le champ `survey` est l’objet agrégé produit par le script. Le champ `feedHash` est le SHA-256 hexadécimal de la chaîne UTF-8 `powerbi:<mot de passe aléatoire>`. Le mot de passe de lecture se configure dans les connexions Microsoft. Conservez-le dans le gestionnaire de secrets de l’agence pour une future rotation.

La clé facultative `commercialHistory` reçoit les agrégats de l’export commercial de référence pour la rubrique **Archives**. Le programme installe la configuration par remplacement atomique dans le volume persistant du backend, à l’emplacement privé `server/uploads/.powerbi/config.json`. Le serveur bloque tout accès HTTP direct à ce dossier. Pour un autre déploiement, `POWERBI_CONFIG_FILE` permet de choisir un chemin privé distinct. Les variables de remplacement sont répertoriées dans `.env.example`.
