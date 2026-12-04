# Rapports Power BI de MedTours

Dans le CRM, ouvrez **Pilotage → Rapports Power BI** avec un compte d’administration ou de responsable. Choisissez **Activité commerciale** ou **Satisfaction client**. Le lien **Ouvrir dans Power BI** affiche le même rapport dans le service Microsoft. La consultation demande aussi un accès Microsoft au rapport privé.

## Lire et actualiser les rapports

**Activité commerciale** présente l’acquisition, les horaires, les campagnes, le pipeline et l’attente sur la période indiquée dans les pages d’archive. Les pages **CRM · activité** et **CRM · réponses** utilisent les données du dernier rafraîchissement. Le premier contact est daté à l’heure de Tunis. Le délai d’attente part du dernier message entrant resté sans réponse. Les appels téléphoniques sont exclus des indicateurs de première réponse.

**Satisfaction client** présente la couverture, les avis, les produits, les motifs d’insatisfaction et le suivi commercial. La couverture utilise tous les clients de la base. Le taux de satisfaction et la part des très satisfaits utilisent les clients ayant donné un avis. Le taux de refus utilise les clients joints. Les pages portant la mention **enquête de référence** conservent les chiffres publiés pour cette enquête.

Les projets privés **Commercial.pbip** et **Satisfaction.pbip** s’ouvrent dans Power BI Desktop avec leurs dossiers adjacents `.Report` et `.SemanticModel`. Après ouverture, cliquez sur **Actualiser** pour remplir le modèle. Le paramètre **UtiliserFluxCRM** active le connecteur Web. Chaque projet indique son point d’accès HTTPS dans **UrlFluxCRM**. Dans les paramètres de la source, choisissez **De base**, le compte de lecture `powerbi` et son mot de passe de service.

## Connexion au CRM

Les modèles accèdent à `/api/powerbi/prospects` et `/api/powerbi/satisfaction`. Le premier fournit les champs de reporting par conversation. Le second fournit l’extrait agrégé de l’enquête. Pour préparer une nouvelle enquête avec la même structure, exécutez la commande suivante depuis la racine du projet, avec Python et `openpyxl` installés.

```sh
python powerbi/import_survey.py "chemin/MedTours_satisfaction_analysis.xlsx" --charts "chemin/vers/les/trois/graphiques"
```

Le script génère `server/data/powerbi/survey.json` et vérifie la concordance du classeur, de l’entonnoir, de la carte des causes et du diagramme de flux. Les projets privés et les extraits locaux sont exclus du dépôt et des images Docker.

En production, le workflow de déploiement transmet le secret d’environnement GitHub `MEDTOURS_POWERBI_CONFIG_B64` au programme `server/scripts/installPowerbiConfig.js`. Ce secret contient un objet JSON en UTF-8 encodé en base64, avec les clés `workspaceId`, `salesId`, `satisfactionId`, `tenantId` (facultatif), `feedHash` et `survey`. Le champ `survey` est l’objet agrégé produit par le script. Le champ `feedHash` est le SHA-256 hexadécimal de la chaîne UTF-8 `powerbi:<mot de passe aléatoire>`. Le mot de passe de lecture se configure dans les connexions Microsoft. Conservez-le dans le gestionnaire de secrets de l’agence pour une future rotation.

Le programme installe la configuration par remplacement atomique dans le volume persistant du backend, à l’emplacement privé `server/uploads/.powerbi/config.json`. Le serveur bloque tout accès HTTP direct à ce dossier. Pour un autre déploiement, `POWERBI_CONFIG_FILE` permet de choisir un chemin privé distinct. Les variables de remplacement sont répertoriées dans `.env.example`.
