## PostgreSQL, persistance et gestion des Secrets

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