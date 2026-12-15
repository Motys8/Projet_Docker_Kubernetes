# TaskBoard — Docker & Kubernetes
 
> **Projet scolaire en groupe** : module Docker & Kubernetes, ESILV
 
## Le projet
 
**TaskBoard** est une petite application de gestion de tâches : on peut créer, lister, terminer et supprimer une tâche.
 
Au départ, l'application tourne « à la main » sur un seul serveur. Chaque mise en production est risquée, une panne fait perdre des données et le mot de passe de la base est écrit en clair dans le code.
 
Notre rôle, en tant qu'équipe DevOps, est de la **conteneuriser avec Docker** puis de la **déployer sur un cluster Kubernetes**. Le déploiement doit être reproductible, configurable, sécurisé et résilient : on clone le dépôt et on lance tout en quelques commandes.
 
## Membres du groupe
 
- Hugo CHI
- Timothée CUNY
- Justin DAUB
- Dorian PERROT
## Outils utilisés
 
- Docker et Docker Compose : v5.6.0
- Kubernetes (minikube) : v1.39.0
- kubectl : v1.36.1
- Node.js / Express
- PostgreSQL
- Git / GitHub
# TaskBoard — Déploiement Docker & Kubernetes

Application web de gestion de tâches (**TaskBoard**) développée en Node.js / Express avec une base de données PostgreSQL, conteneurisée avec Docker et orchestrée sur Kubernetes (Minikube).

## Architecture

- **Application Web (`app/`)** : API REST (`/api/tasks`, `/api/hostname`) et interface web, exposée sur le port `3000`.
  - `/healthz` : sonde de vivacité (*livenessProbe*), renvoie `200 OK` tant que le processus tourne.
  - `/readyz` : sonde de disponibilité (*readinessProbe*), teste la connexion PostgreSQL (`200 OK` ou `503 Service Unavailable`).
- **Base de données** : PostgreSQL déployé en `StatefulSet` (`db-0`) avec stockage persistant (`PersistentVolumeClaim` de `1Gi`) et accès interne via Service `ClusterIP` (`db:5432`).
- **Exposition** : `Deployment` de 2 réplicas `web` exposé via un Service `NodePort` (`80:30080`).

---

## Prérequis

- Docker Desktop
- Minikube & `kubectl`

---

## Lancement local (Docker Compose)

Démarrez Docker Desktop. Depuis la racine du dépôt, si le fichier `.env` est absent,
copiez le modèle avec PowerShell.

**Sur Windows avec PowerShell**
```powershell
Copy-Item .env.example .env
```

**Sur Linux/WSL**
``` bash
cp .env.example .env
```

Cette commande crée la configuration locale utilisée par Docker Compose.
Ouvrez `.env` et choisissez une valeur locale pour `DB_PASSWORD`. Le fichier
`.env` est ignoré par Git.

```bash
docker compose up -d --build
```

L'application est accessible sur `http://localhost:3000`. Pour tout arrêter et nettoyer les volumes :

```bash
docker compose down -v
```

---

## Déploiement sur Kubernetes (Minikube)

### 1. Démarrer Minikube et créer le namespace

# Démarre le profil Minikube utilisé dans ce guide.
```powershell
minikube start -p minikube
```

# Crée le namespace qui accueillera le Secret et TaskBoard.
```powershell
kubectl --context minikube apply -f k8s/00-namespace.yaml
```

### Accès réseau à PostgreSQL

Le déploiement inclut la NetworkPolicy `db-allow-web`. Dans le namespace
`taskboard`, elle autorise les Pods web de TaskBoard à joindre PostgreSQL
sur le port TCP `5432`.

Le filtrage nécessite un plugin réseau compatible avec les NetworkPolicies,
comme Calico. Le déploiement standard reste utilisable sur un profil Minikube
sans ce support, mais la règle n’y filtre pas le trafic.

### 2. Créer le Secret PostgreSQL

Chacun choisit son mot de passe pour son Minikube local. Le fichier `k8s/11-secret.example.yaml` sert de modèle avec la valeur fictive `A_REMPLACER`.

Exécuter la commande à la racine du projet, vous pouvez choisir le mot de passe que vous souhaitez, le mot de passe dans la commande ci-dessous est un exemple

``` bash
kubectl --context minikube -n taskboard create secret generic db-credentials --from-literal=DB_PASSWORD='A_REMPLACER'
```

Vérifier que le Secret contient la bonne clé sans afficher sa valeur :

```bash
kubectl --context minikube -n taskboard describe secret db-credentials
```

Le Secret est de type `Opaque`. La section `Data` affiche `DB_PASSWORD` et sa taille en octets.

### 3. Construire et charger l'image dans Minikube

```bash
docker build -t taskboard-web:1.0.0 ./app
minikube -p minikube image load taskboard-web:1.0.0
```

### 4. Déployer TaskBoard avec Kustomize.

Depuis la racine du dépôt, appliquez en une seule commande les ressources
listées dans `k8s/kustomization.yaml`. Le Secret `db-credentials` est préparé
séparément à l’étape 2.

**Sur Windows avec Powershell :**
```powershell
kubectl --context minikube apply -k .\k8s\
```

**Sur Linux (WSL) :**
``` bash
kubectl --context minikube apply -k ./k8s
``` 

Attendez que le Deployment db et web soient prêts, puis vérifiez l’état des Pods,
du volume PostgreSQL et des Services.

```powershell
# Attend que PostgreSQL soit prêt sur Minikube.
kubectl --context minikube -n taskboard rollout status statefulset/db --timeout=120s

# Attend que le déploiement web soit prêt sur le même cluster.
kubectl --context minikube -n taskboard rollout status deployment/web --timeout=120s

# Affiche l’état des Pods, du volume PostgreSQL et des Services.
kubectl --context minikube -n taskboard get pods,pvc,svc
```

Le Pod `db-0` et les deux Pods web doivent être `1/1 Running`. Le PVC
`db-data-db-0` doit être `Bound`.

Avec la commande ci-dessous, ouvrez le Service `web` en cliquant sur le deuxième URL dans la liste des URL affichés (*généralement `http://127.0.0.1:<numero_de_port>`*) dans le navigateur pour vérifier que la page
TaskBoard s’affiche avec ses tâches.

```powershell
minikube -p minikube service web -n taskboard
```

*Note : Si la page s'ouvre dans le terminal comme ci-dessous, faire `Q` et `y` pour dire oui, vous serez de retour dans la console de logs qui permet l'exécution du site il ne faut pas fermer, avant la fin du test. La page doit être visualisé dans un navigateur web*

![Page web dans le terminal](docs/captures/05-page-web-terminal.png)

### 5. Supprimer le déploiement

Pour désinstaller complètement TaskBoard, quittez d'abord les logs avec `CTRL + C` puis supprimez le namespace.
Cette commande supprime aussi le Secret et le PVC PostgreSQL.
La suppression du PVC peut entraîner la perte des données.

```powershell
kubectl --context minikube delete namespace taskboard
```

## Validation et captures d'écran

### État du cluster déployé (`db-0`, 2 réplicas `web`, PVC `Bound`, `NodePort 30080`)
![État du cluster Kubernetes](docs/captures/01-k8s-cluster.png)

### Interface TaskBoard (`v1.0.0`) avec affichage du Pod serveur
![Interface TaskBoard v1.0.0](docs/captures/02-taskboard-v1.0.0.png)

### Test T1 - Déploiement complet

On part d'un namespace vide pour être dans les mêmes conditions qu'un cluster neuf :

```powershell
kubectl --context minikube delete namespace taskboard
```

Ensuite on refait les étapes 1 et 2 (namespace + Secret). L'image doit déjà être chargée dans Minikube (étape 3), on peut vérifier avec :

**Sur Windows avec powershell :**
```powershell
minikube image ls | Select-String taskboard-web
```

**Sur Linux (WSL) :**
``` bash
minikube image ls | grep taskboard-web
```

Puis on déploie tout avec une seule commande :

```powershell
# Déploie les ressources Kustomize et marque le début du chronométrage.
kubectl --context minikube apply -k .\k8s\ # kubectl --context minikube apply -k ./k8s -> Sur Linux/WSL

# Création du secret PostgreSQL
kubectl --context minikube -n taskboard create secret generic db-credentials --from-literal=DB_PASSWORD='A_REMPLACER'

# Attend que PostgreSQL et le déploiement web soient prêts.
kubectl --context minikube -n taskboard rollout status statefulset/db --timeout=120s
kubectl --context minikube -n taskboard rollout status deployment/web --timeout=120s

# Confirme que les trois Pods sont prêts, que le PVC est Bound et que le Service web est exposé.
kubectl --context minikube -n taskboard get pods,pvc,svc
```

En moins de 2 minutes on doit avoir `db-0` et les 2 Pods `web` en `1/1 Running`, le PVC `db-data-db-0` en `Bound` et le Service `web` sur `80:30080/TCP`.

### Test T2 - Accès depuis le navigateur

```powershell
minikube -p minikube service web -n taskboard
```

La page TaskBoard s'ouvre dans le navigateur avec les tâches de la base. Sous Windows on laisse ce terminal ouvert, c'est lui qui fait le lien entre le PC et le cluster.

### Test T3 — Écriture et lecture des tâches

Depuis l'interface web ouverte à l'étape précédente (ou en ligne de commande avec `curl`), créer **3 tâches** distinctes :

```bash
# Récupérer l'URL exposée par Minikube (laisser le tunnel actif si nécessaire)
URL=$(minikube service web -n taskboard --url)

# Créer 3 tâches via l'API REST
curl -X POST "$URL/api/tasks" -H "Content-Type: application/json" -d '{"titre":"Tache T3 - 1"}'
curl -X POST "$URL/api/tasks" -H "Content-Type: application/json" -d '{"titre":"Tache T3 - 2"}'
curl -X POST "$URL/api/tasks" -H "Content-Type: application/json" -d '{"titre":"Tache T3 - 3"}'

# Vérifier que les tâches sont bien enregistrées et renvoyées par l'API
curl "$URL/api/tasks"
```

**Résultat attendu :** Après un rafraîchissement de la page dans le navigateur (`F5`) ou via la requête `GET /api/tasks`, les 3 nouvelles tâches apparaissent dans la liste

### T4 — Persistance des tâches après recréation du Pod PostgreSQL

1. Dans TaskBoard, créer trois tâches distinctes, puis rafraîchir la page
   pour vérifier qu’elles sont enregistrées.
2. Relever l’identifiant unique du Pod PostgreSQL avant sa suppression.

   ```powershell
   kubectl --context minikube -n taskboard get pod db-0 -o custom-columns=NAME:.metadata.name,UID:.metadata.uid
   ```

3. Supprimer le Pod pour simuler sa perte. Le StatefulSet recrée `db-0`
   et utilise le volume PostgreSQL existant.

   ```powershell
   kubectl --context minikube -n taskboard delete pod db-0
   ```

4. Suivre la recréation du Pod pour attendre qu’il soit prêt.
   Arrêter le suivi avec `Ctrl+C` dès que `db-0` affiche `1/1 Running`.

   ```powershell
   kubectl --context minikube -n taskboard get pods --field-selector metadata.name=db-0 --watch
   ```

5. Rejouer la commande de l’étape 2 pour vérifier que l’UID a changé,
   puis rafraîchir TaskBoard. Le test réussit si les trois tâches sont
   toujours visibles.


### Test T5 - Auto-réparation

On récupère le nom d'un des Pods web :

```powershell
kubectl --context minikube -n taskboard get pods -l tier=web
```

On le supprime (remplacer `NOM_DU_POD`) et on regarde ce qui se passe, en rafraîchissant la page TaskBoard en même temps :

```powershell
kubectl --context minikube -n taskboard delete pod NOM_DU_POD --wait=false
kubectl --context minikube -n taskboard get pods -l tier=web --watch
```

Le Deployment recrée tout de suite un nouveau Pod pour revenir à 2 réplicas. Pendant ce temps le site marche toujours car l'autre Pod continue de répondre. L'ancien Pod reste un moment en `Terminating` puis disparaît (`Ctrl+C` pour arrêter le suivi).

### Test T6 — Coupure PostgreSQL sans redémarrage des Pods web
Lorsque `db` est ramené à `0` réplica, la `readinessProbe` (`/readyz`) fait passer les 2 Pods `web` en `0/1 Running` avec **`RESTARTS: 0`**. Dès le retour de `db-0`, ils repassent automatiquement en `1/1 Running`.
![Test T6 coupure PostgreSQL](docs/captures/03-test-t6-coupure-db.png)

*Note : Sur Linux/WSL remplacer la commande `Start-Sleep -Seconds 15` par `sleep 15`*

### T7 — Vérification du Service interne PostgreSQL

Afficher le Service `db` pour vérifier que PostgreSQL est exposé via un
Service interne à Kubernetes.

```powershell
kubectl --context minikube -n taskboard get service db
```

Résultat attendu : `TYPE` vaut `ClusterIP`, `EXTERNAL-IP` affiche `<none>`
et `PORT(S)` affiche `5432/TCP`, sans NodePort.


### T8 — Vérification de l'absence de secrets dans le dépôt Git

Rechercher les éventuelles informations sensibles dans les fichiers versionnés :

**Sur Windows avec powershell :**
```powershell
git ls-files | Select-String -Pattern 'password|passwd|secret|mot de passe|token|api[_-]?key'
```

**Sur Linux/WSL**
```bash
git grep -n -i -E 'password|passwd|secret|mot de passe|token|api[_-]?key'
```

Vérifier que les fichiers susceptibles de contenir des secrets sont ignorés par Git :

```powershell
git check-ignore -v .env app/.env .env.local .env.production k8s/11-secret.yaml
```

Vérifier les fichiers sensibles potentiellement versionnés :

**Sur Windows avec powershell :**
```powershell
git ls-files | Select-String -Pattern '(\.env|secret|password|credentials)'
```

**Sur Linux/WSL :**
``` bash
git ls-files | grep -iE '(\.env|secret|password|credentials)'
```

Vérifier les anciens commits susceptibles de contenir des secrets :

```powershell
git log --all --oneline -G 'password|PASSWORD|Password|secret|SECRET|Secret|mot de passe|token|TOKEN|api[_-]?key'
```

**Résultats attendus :**

- Aucun mot de passe réel en clair dans les fichiers analysés.
- Les fichiers de configuration sensibles sont ignorés par Git.
- Les fichiers `.env.example` et `11-secret.example.yaml` contiennent uniquement des valeurs fictives.
- Les occurrences identifiées dans l'historique Git sont examinées manuellement.



### Test T9 — Mise à jour sans coupure (Rolling Update `1.0.0` → `1.1.0`) et Rollback

La version 1.1.0 a le même code que la 1.0.0, seule la page change (fond vert et `v1.1.0` dans le titre) pour bien voir la différence. La page est dans le tag `v1.1.0`, qui n'a pas de Dockerfile : on récupère juste la page pour construire l'image, puis on remet celle de la 1.0.0 pour ne pas la commit par erreur.

```powershell
git checkout v1.1.0 -- app/public/index.html
docker build -t taskboard-web:1.1.0 ./app
git checkout HEAD -- app/public/index.html
minikube image load taskboard-web:1.1.0
```

On vérifie que les deux versions sont bien dans Minikube :

```powershell
minikube image ls | Select-String taskboard-web # minikube image ls | grep taskboard-web --> Pour Linux/WSL
```

On ouvre la page (voir T2), elle est en 1.0.0 avec le fond bleu. Dans un autre terminal on peut suivre les Pods en direct :

```powershell
kubectl --context minikube -n taskboard get pods -l tier=web --watch
```

Puis on lance la mise à jour :

```powershell
kubectl --context minikube -n taskboard set image deployment/web web=taskboard-web:1.1.0
kubectl --context minikube -n taskboard rollout status deployment/web
```

Les Pods sont remplacés un par un : un nouveau Pod en 1.1.0 démarre, et l'ancien n'est supprimé qu'une fois le nouveau prêt. Pendant ce temps la page continue de répondre. À la fin, après un `Ctrl + F5`, la page est verte avec `v1.1.0` dans le titre.

On peut voir les versions gardées par Kubernetes :

```powershell
kubectl --context minikube -n taskboard rollout history deployment/web
```

Pour revenir à la version d'avant :

```powershell
kubectl --context minikube -n taskboard rollout undo deployment/web
kubectl --context minikube -n taskboard rollout status deployment/web
```

La page redevient bleue, on est de retour en 1.0.0, sans coupure non plus. Si un ancien Pod passe quelques secondes en `Error` pendant sa suppression c'est normal, ça ne coupe pas le site.

![Test T9 Rolling Update](docs/captures/04-test-t9-rollout.png)
