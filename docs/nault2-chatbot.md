# Nault PWA — Assistant local, texte et voix

**Statut** — Proposition technique pour la PWA. Aucun changement de comportement dans cette PR. Les seuils ci-dessous sont des hypothèses à valider sur appareils réels.

## Parcours utilisateur

Un bouton d’aide ouvre immédiatement les scénarios en français ou en anglais, même hors ligne après installation de la PWA. Les réglages proposent Automatique, Scénarios uniquement et Désactivé. En mode automatique, un appareil admissible peut interpréter une question libre sur place. Aucune API distante de conversation, de transcription ou de synthèse vocale n’est autorisée.

| Demande | Réponse du guide |
| --- | --- |
| « Je change de téléphone » | Demander si la personne dispose encore de l’ancien appareil ou possède déjà une sauvegarde. |
| « Je veux exporter mon portefeuille » | Expliquer la confidentialité du fichier et du QR, guider vers la gestion du portefeuille, puis suspendre l’aide avant déverrouillage ou affichage de données sensibles. |
| « Je veux restaurer une sauvegarde » | Faire choisir le type de sauvegarde par bouton. Prévenir du risque de remplacement du portefeuille actuel. Fermer l’aide avant toute saisie ou lecture de QR dans Nault. |
| « Je veux récupérer mes Nano » | Proposer les choix Recevoir et Restaurer sans présumer de l’opération. |

Afficher en permanence « Ne dictez et ne saisissez ici aucun mot de récupération, mot de passe ou clé privée ». Aucun dépôt de fichier, capture, lecture du presse-papiers ou accès caméra dans l’aide. L’utilisateur effectue chaque opération dans Nault. Le guide ne confirme jamais qu’une sauvegarde est valide.

## Intégration Angular et séparation des droits

1. Dans [le composant racine](../src/app/app.component.html), ajouter un lanceur léger accessible au clavier. Charger le panneau à la demande. Utiliser Transloco pour les libellés, restaurer le focus à la fermeture et annoncer les changements d’état au lecteur d’écran.
2. Conserver dans Nault un catalogue versionné de scénarios avec identifiant, étapes, clés de traduction, cibles autorisées et conditions d’arrêt. Les deux modes utilisent le même catalogue. Seul l’hôte peut mettre en évidence une cible prédéfinie, après action explicite. Aucun clic, sélecteur libre, HTML généré, lien arbitraire ou commande du modèle.
3. Isoler la saisie et le calcul sur une origine dédiée sans cookies ni stockage partagé avec le portefeuille. Intégrer le panneau dans une iframe restreinte. Si une origine stable est nécessaire pour le stockage ou le micro, réserver cette permission à cette origine distincte et interdire navigation de premier niveau, fenêtres et formulaires. Ne jamais combiner scripts et conservation d’origine sur une iframe de même origine que Nault. Prévoir les scénarios dans l’hôte si le panneau isolé est indisponible.
4. Établir un canal par session après vérification de l’origine exacte et de la fenêtre source. Valider chaque message par schéma fermé, taille, session et état. L’hôte transmet uniquement langue et contexte énuméré. Le panneau renvoie un identifiant autorisé ou une demande de clarification. Rejeter les réponses tardives. Aucun accès aux services Angular du portefeuille.
5. Les [routes](../src/app/app-routing.module.ts) servent uniquement à dériver un contexte local. [L’import](../src/app/components/import-wallet/import-wallet.component.ts) lit fragment et paramètres. Ne transmettre ni journaliser URL, fragment, paramètres ou DOM. Utiliser une politique de référent `no-referrer`. Dans [la gestion du portefeuille](../src/app/components/manage-wallet/manage-wallet.component.html), tenir compte des changements internes comme `showQRExport`. Un changement de route seul ne suffit pas.

Avant une vue sensible, arrêter capture, lecture et calcul, invalider la session et retirer le panneau. Appliquer aussi cette règle au verrouillage et au passage en arrière-plan. En cas de doute, garder l’aide fermée. Ne jamais retarder le verrouillage. Aucun redémarrage automatique du micro.

## Sélection du moteur

À la première ouverture, laisser les scénarios utilisables pendant les vérifications. Aucun test matériel au démarrage du portefeuille.

| Étape | Critère et décision |
| --- | --- |
| Présélection | Vérifier le contexte sécurisé, les API disponibles et les limites de l’adaptateur. La RAM déclarée et le nombre de cœurs sont des indices facultatifs. Ne pas déduire la présence d’un Neural Engine du nom de l’appareil. |
| Essai court | Tester une petite charge représentative avec données synthétiques dans un worker. Privilégier WebNN avec NPU si exploitable, puis WebGPU, puis WASM SIMD sur CPU suffisamment performant. Vérifier la prise en charge effective des opérateurs. |
| Installation | Après réussite, indiquer la taille et obtenir l’accord avant téléchargement. Vérifier le quota disponible avec marge. En cas de refus, de manque de place ou d’absence de réseau sans modèle installé, conserver les scénarios. |
| Qualification | Sur le moteur réel, mesurer séparément l’initialisation et dix requêtes de référence après échauffement. Cible initiale de 900 ms au maximum pour neuf requêtes sur dix, avec résultat correct sur les cas de contrôle. Interrompre en cas d’erreur ou de dépassement du délai global proposé de 30 s hors téléchargement. |
| Exploitation | En cas de perte GPU, erreur mémoire, worker bloqué ou réponse dépassant 3 s, libérer les ressources et revenir aux boutons. Éviter les tentatives en boucle. Proposer un nouveau test manuel. |

Ne conserver que le verdict local associé aux versions du moteur et du modèle. Requalifier après changement de version ou échec. Aucun profil matériel transmis. Une mesure fiable de la mémoire libre ou de l’âge du matériel n’est pas universellement disponible sur le Web.

### Compréhension du langage

Évaluer en premier Multilingual E5 Small quantifié via Transformers.js et ONNX Runtime Web. Vérifier licence, taille, compatibilité et qualité avant adoption. Pré-calculer les vecteurs des exemples du catalogue avec la même version, les préfixes E5 adaptés et la même normalisation. Comparer localement par similarité cosinus.

Calibrer par langue un seuil minimal et un écart minimal entre les deux meilleures intentions sur un corpus distinct des exemples. Si l’un des critères échoue, demander une précision par boutons. Mesurer en particulier les confusions entre import et export. Aucune génération libre d’instructions financières.

## Bouton microphone et réponses vocales

La voix est facultative et qualifiée séparément. Si elle est indisponible, conserver le texte ou les boutons et expliquer pourquoi. Le mode Scénarios uniquement ne charge aucun modèle vocal.

1. Afficher un bouton **Dicter** avec libellé accessible. Vérifier HTTPS, disponibilité du moteur local et langue avant de solliciter la permission. Limiter la délégation du micro par Permissions Policy et attribut `allow` à l’origine du panneau. Tester en navigateur et en PWA installée.
2. Sur geste explicite, demander uniquement l’audio avec `getUserMedia`. Afficher un indicateur d’écoute, **Arrêter** et **Annuler**. Limiter la prise à 15 secondes. Aucun mot de réveil ni écoute continue. Si une permission arrive après annulation, arrêter immédiatement le flux.
3. Transcrire dans un worker local avec un petit modèle multilingue quantifié à évaluer, par exemple Whisper tiny. Ne pas utiliser la reconnaissance Web Speech par défaut, qui peut recourir à un serveur. En cas de refus, silence, erreur ou langue absente, revenir à la saisie sans nouvelle demande automatique.
4. Arrêter toutes les pistes avec `track.stop()`, fermer le contexte audio et libérer les tampons sur chaque sortie. Filtrer localement les secrets probables avant affichage et classification. En cas de détection, abandonner la question sans la répéter. Ces filtres sont imparfaits. Ne conserver ni audio, ni transcription, ni historique dans les journaux ou le stockage persistant.
5. Présenter le texte modifiable et attendre **Valider** avant classification. Annuler efface le brouillon. Une commande orale ne vaut jamais confirmation d’une opération.
6. Proposer **Lire la réponse** uniquement pour les textes publics validés, avec une voix locale vérifiée hors ligne (`localService === true` et voix explicitement sélectionnée). Sans garantie locale, désactiver la lecture. Ne jamais lire la question. Arrêter la lecture avant toute capture.

## Empreinte mémoire et distribution

Commencer par profiler la production sans assistant. Répéter sur le même appareil à froid, à chaud et après dix ouvertures et fermetures. Relever tas JavaScript retenu, mémoire du processus et allocations GPU lorsque mesurables, temps de démarrage, octets transférés et stockage disque. Distinguer les pics de chargement du régime stable. Utiliser uniquement des portefeuilles de test sans fonds.

| Poste | Budget supplémentaire proposé |
| --- | --- |
| Lanceur initial | Moins de 50 Ko de JavaScript compressé |
| Panneau fermé après nettoyage | Moins de 5 Mo de mémoire retenue |
| Scénarios ouverts | Moins de 10 Mo |
| Modèle sémantique sur disque | Moins de 150 Mo |
| Pic total de mémoire de l’assistant, voix comprise | Moins de 350 Mo sur les profils validés |

- Examiner les dépendances chargées par [AppModule](../src/app/app.module.ts), les abonnements, écouteurs et objets retenus. Prioriser les gains mesurés. Utiliser le chargement différé et OnPush dans le panneau. Vérifier les régressions du portefeuille après chaque optimisation.
- Le [service worker Angular](../ngsw-config.json) précharge `/*.js` et met à jour les ressources de `/assets/**` en préchargement. Un import dynamique seul ne garantit pas l’absence de transfert. Séparer les ressources lourdes du préchargement et contrôler le manifeste produit ainsi que les requêtes à l’installation et à la mise à jour.
- Héberger les ressources sur l’infrastructure maîtrisée. Verrouiller les versions et vérifier les empreintes avec un manifeste de confiance avant activation. Désactiver CDN, modèles distants automatiques et télémétrie. Séparer l’installation du calcul. Restreindre par CSP les sources et les workers, avec `connect-src 'none'` pour le calcul alimenté en ressources locales. Aucun contenu utilisateur dans les requêtes.
- Prévoir un cache indépendant sur l’origine de l’assistant. Tester son accès hors ligne en contexte intégré. Supprimer uniquement ses propres modèles sur demande. Une éviction ne doit jamais déclencher la suppression de données Nault.
- Éviter la coexistence des deux modèles en mémoire en libérant le moteur vocal avant la classification si nécessaire. Si le pic ou la latence reste excessif, désactiver la voix. Détruire les sessions, buffers et workers après deux minutes d’inactivité au plus. Vérifier la libération effective sur chaque plateforme.

## Validation avant activation

| Essai | Résultat attendu |
| --- | --- |
| Installation, mise à jour et mode avion | Aucun modèle téléchargé sans accord. Scénarios disponibles hors ligne. Modèles installés utilisables hors ligne sur les plateformes qualifiées. |
| Captures réseau avec marqueurs synthétiques, en ligne et hors ligne | Aucune sortie de question, audio, transcription ou contexte privé. Distinguer le trafic normal de Nault. Contrôler aussi les services vocaux du système. |
| Permission refusée, révocation, fermeture, verrouillage, QR et import | Aucune piste active, lecture interrompue, messages périmés ignorés et aucune reprise spontanée. |
| Modèle corrompu, quota épuisé, GPU perdu ou API absente | Retour aux scénarios sans blocage du portefeuille ni suppression de sa sauvegarde. |
| Intention inconnue, message forgé ou chaîne HTML | Clarification ou rejet. Aucun code exécuté, aucune navigation automatique. |
| Dix cycles texte et voix, puis envoi et réception sur environnement de test | Pas de croissance continue de mémoire retenue. Fonctions du portefeuille inchangées. |

Tester au minimum Safari sur iOS et macOS, Chromium sur Android et Windows, Firefox sur Linux, sur matériel récent et ancien. Consigner versions, mesures et modes autorisés. Déployer successivement les optimisations Angular, les scénarios, la classification puis la voix. Conditionner chaque étape aux tests de sécurité et de performance correspondants.
