# TaskBoard — Docker & Kubernetes

## Membres du groupe

- Hugo CHI
- Timothée CUNY
- Justin DAUB
- Dorian PERROT

## Le projet

**TaskBoard** est une petite application web de gestion de tâches (**Node.js / Express** + **PostgreSQL**) permettant de créer, lister, terminer et supprimer des tâches.

Au départ, l'application tourne « à la main » sur un seul serveur : chaque mise en production est risquée, une panne provoque une perte de données et le mot de passe de la base est écrit en clair dans le code.

Notre rôle, en tant qu'équipe DevOps, est de la conteneuriser avec Docker puis de la déployer sur un cluster Kubernetes. L'objectif est d'obtenir un déploiement reproductible, configurable, sécurisé et résilient : on clone le dépôt et on lance l'ensemble en quelques commandes.


## Outils utilisés

- **Docker** et **Docker Compose**
- **Kubernetes (`minikube`)** et **`kubectl`**
- **Node.js / Express**
- **PostgreSQL**
- **Git / GitHub**

---

## Déployer sur une machine vierge 

Cette procédure s'adresse à quelqu'un qui n'a jamais travaillé sur le projet. Elle part d'un poste ayant **Git**, **Docker Desktop**, **Minikube** et **`kubectl`** installés.

### 1. Cloner le dépôt et récupérer la branche à jour

```bash
git clone https://github.com/Motys8/Projet_Docker_Kubernetes.git
cd Projet_Docker_Kubernetes
git checkout main
git pull origin main
```


### 2. Démarrer Docker Desktop et le cluster Minikube

1. Lancer **Docker Desktop** et attendre qu'il soit prêt.

2. Démarrer un profil Minikube dédié avec le pilote `docker` :

```powershell
minikube start -p taskboard-k8s --driver=docker
```

### 3. Construire et charger l'image de l'application

```powershell
docker build -t taskboard-web:1.0.0 .\app
minikube -p taskboard-k8s image load taskboard-web:1.0.0
```


### 4. Créer le namespace, le Secret et déployer avec Kustomize

Crée le namespace `taskboard` et le `Secret` `db-credentials` (sans stocker le mot de passe en clair dans le dépôt) :

```powershell
kubectl --context taskboard-k8s create namespace taskboard
"1234" | Out-File -FilePath "$env:TEMP\db_password.txt" -NoNewline -Encoding ascii
kubectl --context taskboard-k8s create secret generic db-credentials --from-file="DB_PASSWORD=$env:TEMP\db_password.txt" -n taskboard
Remove-Item "$env:TEMP\db_password.txt"
```

Applique ensuite tous les manifestes Kubernetes (`Deployment`, `StatefulSet`, `PVC`, `Services`, `ConfigMaps`, `NetworkPolicy`) via Kustomize :

```powershell
kubectl --context taskboard-k8s apply -k .\k8s\
kubectl --context taskboard-k8s rollout status deployment/web -n taskboard --timeout=120s
kubectl --context taskboard-k8s get networkpolicy,pods,pvc,svc -n taskboard
```

### 5. Accéder à l'application dans le navigateur

Dans un **second terminal** (à laisser ouvert pendant l'utilisation) :

```powershell
minikube -p taskboard-k8s service web -n taskboard --url
```

Ouvre l'URL locale affichée (`http://127.0.0.1:...`) dans ton navigateur pour tester 

---

## Tests de validation rapides

### Résilience à la coupure de la base de données (T6)

```powershell
kubectl --context taskboard-k8s scale statefulset db --replicas=0 -n taskboard
kubectl --context taskboard-k8s get pods -n taskboard
kubectl --context taskboard-k8s scale statefulset db --replicas=1 -n taskboard
kubectl --context taskboard-k8s rollout status statefulset/db -n taskboard
```

> **Vérification :** les Pods `web` passent en `0/1 Running` (`RESTARTS: 0` grâce à `/readyz`) pendant l'arrêt de `db-0`, puis repassent en `1/1 Running` avec toutes les tâches conservées sur le `PVC`.

### Rolling update & rollback sans interruption (T9)

```powershell
docker build -t taskboard-web:1.1.0 .\app
minikube -p taskboard-k8s image load taskboard-web:1.1.0
kubectl --context taskboard-k8s set image deployment/web web=taskboard-web:1.1.0 -n taskboard
kubectl --context taskboard-k8s rollout status deployment/web -n taskboard
kubectl --context taskboard-k8s rollout undo deployment/web -n taskboard
kubectl --context taskboard-k8s rollout status deployment/web -n taskboard
```

> **Vérification :** chaque `rollout status` se termine par `successfully rolled out` sans coupure de service.

---

## Nettoyage en fin de session

```powershell
minikube -p taskboard-k8s stop
# ou pour supprimer complètement le profil :
# minikube -p taskboard-k8s delete
```