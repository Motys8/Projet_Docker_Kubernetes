# Partie 1 :  Application TaskBoard, sondes de santé et validation K8s

## 1. Application TaskBoard et sondes de santé

L'application **TaskBoard** repose sur un backend Node.js / Express (`app/`) exposé sur le port `3000`, connecté à une base de données PostgreSQL déployée en `StatefulSet` (`db-0`) avec stockage persistant (`PersistentVolumeClaim` de `1Gi`).

- **Sonde de vivacité (`/healthz` — *livenessProbe*)** : vérifie uniquement que le processus HTTP répond (`200 OK`). Elle ne teste pas PostgreSQL afin d'éviter de redémarrer inutilement les Pods `web` si la base est momentanément indisponible.
- **Sonde de disponibilité (`/readyz` — *readinessProbe*)** : vérifie la connexion à PostgreSQL (`200 OK` si la base répond, `503 Service Unavailable` sinon). Quand `/readyz` échoue, Kubernetes retire le Pod des endpoints du Service `web` sans le tuer.

Lors du **test T6** (réduction du `StatefulSet db` à `0` réplica), les deux Pods `web` sont passés de `1/1 Running` à `0/1 Running` avec **`RESTARTS: 0`**, puis sont revenus automatiquement en `1/1 Running` dès la remise à `1` réplica de `db-0`.

## 2. Répartition du travail

| Membre | Périmètre principal |
| :--- | :--- |
| Timothée | Application TaskBoard, sondes `/healthz` et `/readyz`, tests/validation K8s (T3, T6, T9), `README.md` et captures |
| Justin | Dockerisation, manifestes Kubernetes et suivi des PRs |
| Coéquipiers (ex. Dorian / Hugo) | Base de données PostgreSQL, secrets et déploiement/architecture |

## 3. Difficultés rencontrées et solutions

- **Alignement du port et des sondes sur les manifestes `web`** : correction des manifestes `k8s/30-web-deployment.yaml` et `k8s/31-web-service.yaml` (port `3000` et sondes) sur la branche `fix/k8s-s3-web-v1`.
- **Gestion du mot de passe PostgreSQL (`DB_PASSWORD`)** : création du Secret `db-credentials` via `--from-file` à partir d'un fichier texte hors du dépôt (`1234` en local) afin de ne jamais écrire de secret dans Git.
- **Mise à jour et retour arrière (`v1.0.0` → `v1.1.0` → rollback)** : validation du *rolling update* avec `kubectl set image` et retour immédiat à la version stable via `kubectl rollout undo`.
___

# Partie 2 : Architecture et déploiement Kubernetes de l'application

Cette partie présente le déploiement de l'application web TaskBoard sur Kubernetes : le schéma d'architecture, le Deployment et le Service `web`, les ressources et la sécurité du conteneur, les tests T1, T2, T5 et T9, et le bonus d'autoscaling.

## 1. Le schéma d'architecture

![Schéma d'architecture TaskBoard](../architecture.png)

Le schéma a été réalisé dès la première semaine, pour que toute l'équipe ait la même vision de ce qui allait être construit. Le navigateur est le seul élément à l'extérieur du cluster. Tout le reste est rangé dans le namespace `taskboard` : le Service `web` en NodePort 30080, les 2 Pods de l'application, le Service `db` en ClusterIP, le Pod `db-0` avec son volume de 1 Gi, et la configuration (ConfigMaps et Secret).

Les requêtes sont représentées en traits pleins et la configuration en pointillés. Le point important est qu'aucune flèche ne va directement du navigateur vers la base : l'application est accessible depuis le PC, mais la base ne l'est pas. Le schéma a ensuite servi de référence pour écrire les manifestes.

## 2. Le Deployment et le Service web

L'application tourne grâce à deux fichiers : `k8s/30-web-deployment.yaml` et `k8s/31-web-service.yaml`. Ils ont été écrits en deuxième semaine, à un moment où l'image de l'application n'était pas encore prête. Une image provisoire, `nginx:1.27-alpine`, a donc été utilisée pour tester toute la partie Kubernetes sans attendre. Sur Minikube, les 2 Pods tournaient, le Service les trouvait bien et la page s'ouvrait avec `minikube service web -n taskboard`.

Un Deployment a été choisi plutôt que des Pods créés directement, parce qu'un Pod seul ne revient pas s'il disparaît, alors que le Deployment le recrée. Avec `replicas: 2`, si un Pod tombe, l'autre continue de répondre. Le Deployment et le Service retrouvent leurs Pods grâce aux labels `app: taskboard` et `tier: web`, qui doivent donc être identiques partout. Le Service est de type NodePort sur le port 30080, car c'est ce qui permet d'ouvrir l'application depuis le PC. La base reste en ClusterIP pour ne pas être joignable de l'extérieur.

La vraie image `taskboard-web:1.0.0`, le port 3000, la configuration et les sondes ont ensuite été branchés dans le Deployment par Timothée, qui en avait besoin pour les tests de l'application.

## 3. Les ressources et la sécurité

En troisième semaine, le Deployment a été complété avec ce qui manquait encore :

```yaml
resources:
  requests: { cpu: 100m, memory: 128Mi }
  limits: { cpu: 500m, memory: 256Mi }
securityContext:
  runAsNonRoot: true
  allowPrivilegeEscalation: false
```

Les `requests` correspondent à ce que Kubernetes réserve pour chaque Pod, et les `limits` au maximum qu'il peut utiliser. Pour ne pas choisir ces valeurs au hasard, `metrics-server` a été activé et la consommation réelle a été mesurée avec `kubectl top pods`. Au repos, un Pod web utilise environ `2m` de CPU et autour de `20Mi` de mémoire. Avec `100m` et `128Mi` réservés, il reste donc une bonne marge pour le démarrage et les pics de charge, et les limites empêchent un Pod de prendre toutes les ressources de Minikube.

Côté sécurité, `runAsNonRoot: true` empêche le conteneur de tourner en root, et `allowPrivilegeEscalation: false` l'empêche de récupérer plus de droits. L'image tourne bien avec l'utilisateur 1000 (`kubectl exec <pod-web> -- id` renvoie `uid=1000`). C'est important, car Kubernetes ne peut faire cette vérification que si le Dockerfile utilise un numéro d'utilisateur, ce qui est le cas avec `USER 1000`.

L'`initialDelaySeconds` de la `livenessProbe` a aussi été passé à 10 secondes, comme dans le cahier des charges.

## 4. Les tests T1, T2, T5 et T9

Les quatre tests ont été réalisés sur Minikube, et leurs commandes sont écrites dans le README pour que n'importe qui puisse les refaire. Pour T5 et T9, des requêtes ont été envoyées en continu pendant le test, pour vérifier qu'il n'y avait vraiment aucune coupure et pas seulement regarder la page.

| Test | Déroulement                                                                  | Résultat                                                                   |
| ---- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| T1   | Suppression du namespace, recréation du Secret, puis `kubectl apply -k k8s/` | Tout est prêt en 23 s : `db-0` et les 2 Pods web en `Running`              |
| T2   | `minikube service web -n taskboard`                                          | La page s'ouvre avec les tâches de la base                                 |
| T5   | Suppression d'un Pod web pendant les requêtes                                | Un nouveau Pod revient tout seul, 139 requêtes réussies sur 139            |
| T9   | Passage en `1.1.0` avec `kubectl set image`, puis `kubectl rollout undo`     | La page passe en `v1.1.0` puis revient en `1.0.0`, aucune requête en échec |

T9 demandait une étape en plus. Il fallait une image `1.1.0`, mais le tag `v1.1.0` ne contenait que la nouvelle page (fond vert avec le numéro de version) et pas de Dockerfile. Seule cette page a donc été récupérée avec `git checkout v1.1.0 -- app/public/index.html`, l'image `taskboard-web:1.1.0` a été construite, puis la page de la 1.0.0 a été remise dans le projet pour ne pas être commitée par erreur.

La mise à jour se fait sans coupure parce que le Deployment remplace les Pods un par un : un nouveau Pod ne reçoit du trafic qu'une fois sa readiness validée, et l'ancien n'est supprimé qu'après. Kubernetes garde aussi l'ancienne version, ce qui permet de revenir en arrière avec `rollout undo`.

## 5. Le bonus : un HPA

Pour le bonus, le planning laissait le choix entre un Ingress et un HPA. Le HPA a été retenu, car l'Ingress demande `minikube tunnel` et une modification du fichier `hosts` sous Windows, ce qui représente un risque le jour de la démonstration.

Le fichier `k8s/40-web-hpa.yaml` a été ajouté et listé dans `kustomization.yaml`, pour être déployé avec le reste. Le HPA surveille le CPU des Pods web et en ajoute quand ils dépassent 70 % de leur réservation, avec au minimum 2 Pods et au maximum 4. Le minimum à 2 garde les deux réplicas demandés, et le maximum à 4 tient compte du fait que Minikube tourne sur un PC avec peu de ressources. C'est d'ailleurs grâce aux `requests` ajoutées en semaine 3 que le HPA fonctionne, puisqu'il calcule son pourcentage à partir d'elles.

Pour le tester, un Pod a appelé l'application en boucle. Au début, le CPU est monté à 72 % sans que rien ne se passe : Kubernetes ignore les petits écarts de moins de 10 % autour du seuil. Quand la charge est montée à 174 %, le HPA est passé de 2 à 4 Pods en environ 2 minutes. Après l'arrêt de la charge, il est revenu à 2 Pods, mais seulement au bout de 6 minutes et demie, parce que Kubernetes attend d'être sûr que la charge est finie avant de supprimer des Pods.

## 6. Difficultés rencontrées

La principale difficulté était liée à l'organisation. Le branchement de la vraie image dans le Deployment était attendu par le reste de l'équipe pour faire ses tests, et il a finalement été fait par Timothée avant le début de la semaine 3 de cette partie. Le Deployment a ensuite été complété avec les ressources et la sécurité. La leçon à retenir est qu'il faut annoncer plus clairement l'avancement et ouvrir les Pull Requests plus tôt quand d'autres en dépendent.

Enfin, l'image 1.1.0 sans Dockerfile dans le tag et le HPA qui ne réagissait pas à 72 % ont demandé un peu de recherche, comme expliqué plus haut.

___

# Partie 3 : Conteneurisation, Orchestration Locale et Sécurité de l'Image (Docker)

## 1. Architecture de l'image Docker (`app/Dockerfile`)

L'application web **TaskBoard** (Node.js / Express) a été conteneurisée à l'aide d'un `Dockerfile` **multi-stage** basé sur l'image officielle `node:22-alpine` (version figée, sans tag `latest`) afin de minimiser la surface d'attaque et la taille finale de l'image.

### Découpage des étapes de construction
1. **Stage `build` :** Installation stricte des dépendances de production via `npm ci --omit=dev` à partir de `package.json` et `package-lock.json`, puis copie du code source (`server.js` et `public/`).
2. **Stage final (production) :**
   * Définition de `NODE_ENV=production`.
   * Suppression explicite des gestionnaires de paquets (`npm`, `npx`, `yarn`, `corepack`), inutiles à l'exécution du serveur Node.js et sources de vulnérabilités.
   * Copie des artefacts depuis le stage `build` avec attribution directe des droits à l'utilisateur non-root (`--chown=1000:1000`).
   * Bascule sur l'utilisateur non-privilégié `USER 1000:1000` (`node`), exposition du port `3000` et démarrage via `CMD ["node", "server.js"]`.

### Exclusion des fichiers sensibles (`.dockerignore`)
Un fichier `app/.dockerignore` empêche l'inclusion de fichiers locaux, de dépendances non contrôlées ou de secrets dans le contexte de build :
* `node_modules`
* `.env` et `.env.*`
* `.git` et `.gitignore`

### Commandes de construction et vérification
```bash
# Construction de l'image de référence 1.0.0 depuis la racine du dépôt
docker build -t taskboard-web:1.0.0 ./app

# Vérification de la taille de l'image finale (62.2 Mo de contenu)
docker images taskboard-web:1.0.0
```

---

## 2. Orchestration locale avec Docker Compose (`compose.yaml`)

Pour permettre le développement et les tests d'intégration en local avant le déploiement sur Kubernetes, un fichier `compose.yaml` a été mis en place à la racine du projet pour orchestrer deux services sur un réseau interne dédié :

* **Service `db` (`postgres:16-alpine`) :**
  * Utilise les variables d'environnement injectées depuis le fichier `.env` local (modèle fourni dans `.env.example`, `.env` ignoré par Git).
  * Initialise automatiquement le schéma de la base de données et les données d'exemple au premier démarrage via le montage en lecture seule du script `./db/init.sql` dans `/docker-entrypoint-initdb.d/init.sql`.
  * Persiste les données dans un volume nommé (`pgdata`).
  * Intègre un `healthcheck` (`pg_isready -U taskboard -d taskboard`) vérifiant la disponibilité réelle de PostgreSQL.
* **Service `web` (`taskboard-web:1.0.0`) :**
  * Dépend du service `db` avec la condition `service_healthy`, garantissant que le serveur Node.js ne démarre qu'une fois la base prête à accepter des connexions.
  * Expose le port `3000:3000` sur l'hôte local.

### Commandes d'exploitation en local
```bash
# 1. Préparer la configuration locale
cp .env.example .env

# 2. Construire et démarrer l'ensemble de la stack en arrière-plan
docker compose up -d --build

# 3. Vérifier l'état des conteneurs et des sondes de santé
docker compose ps

# 4. Arrêter la stack (ajouter -v pour purger le volume de données)
docker compose down
```

---

## 3. Intégration Kubernetes et gestion du cycle de vie (Minikube)

### Manifestes de base du cluster (`k8s/`)
Les fondations réseau et d'isolation du cluster ont été définies dans les manifestes suivants :
* `k8s/00-namespace.yaml` : Création du namespace dédié `taskboard` isolant toutes les ressources du projet.
* `k8s/21-db-service.yaml` : Création du `Service` interne `db` de type `ClusterIP` exposant le port `5432` vers les Pods portant les labels `app: taskboard` et `tier: db`.

### Chargement des images dans le registre interne Minikube
Minikube disposant de son propre registre Docker isolé, les images construites localement sont injectées explicitement dans le cluster à l'aide de `minikube image load` (avec `imagePullPolicy: IfNotPresent` dans le `Deployment`) :

```bash
# Chargement de l'image de production initiale (1.0.0)
minikube image load taskboard-web:1.0.0

# Chargement de l'image de mise à jour (1.1.0) préparée pour la démonstration T9
docker build -t taskboard-web:1.1.0 ./app
minikube image load taskboard-web:1.1.0

# Vérification de la présence des deux versions dans le cache Minikube
minikube image ls | grep taskboard
```

### Déploiement et test de mise à jour / retour arrière (Test T9)
Pour valider le déploiement continu sans coupure de service (`RollingUpdate`) et la capacité de retour arrière (`Rollback`) exigés par le scénario **T9**, la procédure suivante a été exécutée et validée :

```bash
# 1. Déploiement des ressources sur Minikube
kubectl apply -k k8s/

# 2. Ouverture du tunnel vers le service web (NodePort 30080)
minikube service web -n taskboard --url

# 3. Déclenchement de la mise à jour progressive vers la version 1.1.0
kubectl set image deployment/web web=taskboard-web:1.1.0 -n taskboard
kubectl rollout status deployment/web -n taskboard

# 4. Annulation de la mise à jour et retour instantané à la version 1.0.0
kubectl rollout undo deployment/web -n taskboard
kubectl rollout status deployment/web -n taskboard
```

Le remplacement progressif des réplicas (`replicas: 2`) a permis de basculer de la version `1.0.0` à la `1.1.0`, de constater la mise à jour visuelle dans le navigateur tout en conservant les tâches stockées dans PostgreSQL, puis de revenir immédiatement à l'état initial via `rollout undo`.

---

## 4. Audit de sécurité et analyse de vulnérabilités (Tests T8 et DOC-7)

### Vérification des bonnes pratiques de conteneurisation (Test T8)
Plusieurs contrôles ont été menés sur l'image `taskboard-web:1.0.0` pour garantir l'absence de secrets et le respect du principe de moindre privilège :

```bash
# Contrôle de l'historique des couches (aucune variable ou secret en clair)
docker history --no-trunc taskboard-web:1.0.0

# Vérification de l'absence de fichier .env dans le répertoire de travail du conteneur
docker run --rm taskboard-web:1.0.0 ls -la /app

# Vérification de l'identité d'exécution non-root (retourne uid=1000(node) gid=1000(node))
docker run --rm taskboard-web:1.0.0 id
```

### Analyse des vulnérabilités avec Trivy et remédiation (Bonus DOC-7)
L'image finale a été soumise à un scan de vulnérabilités statique via **Trivy** en ciblant les failles de sévérité `HIGH` et `CRITICAL` :

```bash
docker run --rm -v /var/run/docker.sock:/var/run/docker.sock \
  aquasec/trivy image --severity HIGH,CRITICAL taskboard-web:1.0.0
```

* **Diagnostic initial :** Le premier audit a révélé `0` vulnérabilité `CRITICAL` et `10` vulnérabilités `HIGH`. L'analyse détaillée du rapport Trivy a montré que l'OS Alpine (`3.24.4`) ainsi que toutes les dépendances applicatives (`app/node_modules`) présentaient `0` faille, mais que les 10 CVE provenaient exclusivement de l'outillage `npm` inclus par défaut dans l'image `node:22-alpine` (`brace-expansion`, `pacote`, `picomatch`, `sigstore`, `ip-address`).
* **Action corrective :** Ajout d'une instruction `RUN rm -rf` dans le stage final du `Dockerfile` pour supprimer `npm`, `npx`, `yarn` et `corepack`, ces binaires étant superflus en production.
* **Résultat après remédiation :** Après reconstruction de l'image, le nouveau scan Trivy confirme **`0` vulnérabilité `CRITICAL` et `0` vulnérabilité `HIGH`**.

___
## Partie 4 : PostgreSQL, persistance et gestion des Secrets

PostgreSQL est déployé dans le namespace `taskboard` avec un StatefulSet à un réplica. Ce choix donne à l’instance une identité stable, `db-0`, et lui permet de retrouver son volume après la recréation du Pod. Le StatefulSet crée un PVC nommé `db-data-db-0` qui demande `1 Gi` de stockage. Le répertoire de données PostgreSQL, défini par `PGDATA`, se trouve sur ce volume. La ConfigMap `db-init` fournit le script SQL qui crée la table `taches` et insère trois tâches d’exemple lors de l’initialisation d’un volume vide.

Le test **T4** a vérifié la persistance sur Minikube. Après la suppression du Pod `db-0`, Kubernetes a créé un nouveau Pod avec un UID différent. Les trois tâches créées avant le test étaient toujours visibles après rafraîchissement. Ce test couvre la perte du Pod. En cas de perte du volume, il faudrait restaurer les données à partir d’une sauvegarde.

Le test **T7** a confirmé que le Service `db` est de type `ClusterIP` sur le port `5432`, sans NodePort ni adresse IP externe. L’application contacte PostgreSQL via `db:5432` à l’intérieur du cluster.

Le nom de la base et l’utilisateur sont fournis par la ConfigMap `web-config`. Le mot de passe est fourni séparément par le Secret `db-credentials`, créé à partir d’un fichier local conservé hors du dépôt. Sa clé `DB_PASSWORD` est injectée dans l’application sous le nom `DB_PASSWORD` et dans PostgreSQL sous le nom `POSTGRES_PASSWORD`. Le dépôt fournit un modèle de Secret et décrit sa création dans le README. Le modèle est exclu des ressources appliquées par Kustomize.

## Passage en production

Les adaptations suivantes sont proposées pour un déploiement en production. Les tests du projet ont été réalisés sur Minikube.

| Sujet | Adaptation proposée | Justification |
| --- | --- | --- |
| Image web | Publier l’image versionnée dans un registre accessible au cluster. | Les nœuds peuvent récupérer l’image sans chargement manuel. |
| Accès web | Exposer l’application en HTTPS via un Ingress ou un LoadBalancer. Conserver PostgreSQL sur un Service interne. | Le navigateur dispose d’un point d’entrée externe et PostgreSQL reste accessible à l’intérieur du cluster. |
| Données | Choisir une `StorageClass` adaptée, planifier des sauvegardes et tester la restauration. | Le PVC permet de retrouver les données après la recréation d’un Pod. Les sauvegardes permettent de les restaurer en cas de perte du volume. |
| Secrets | Vérifier le chiffrement au repos des Secrets Kubernetes et limiter les droits d’accès via RBAC. Un coffre externe peut centraliser leur gestion. | Le chiffrement protège les données stockées et RBAC contrôle qui peut accéder aux Secrets. |