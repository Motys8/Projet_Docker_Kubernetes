# Partie rapport — Architecture et déploiement Kubernetes de l'application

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
