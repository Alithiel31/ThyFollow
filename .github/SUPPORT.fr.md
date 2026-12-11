# Obtenir de l'aide

🇬🇧 [English version](./SUPPORT.md)

ThyroTrack est un projet personnel, maintenu par une seule personne sur son temps libre : il n'y a pas de support commercial ni de garantie de délai de réponse. Ce n'est **pas un dispositif médical** et il ne donne aucun avis médical.

## Avant de demander de l'aide

1. Vérifier [docs/troubleshooting.fr.md](../docs/troubleshooting.fr.md) — les cas déjà rencontrés (CI, lockfile, exécuteur de tests et versions de Node) y sont documentés avec la démarche de diagnostic suivie, ainsi qu'un tableau de diagnostic rapide pour le déploiement de production.
2. Vérifier `GET /health` sur le service ([thyrotrack.alithiel31.dev/health](https://thyrotrack.alithiel31.dev/health)) — confirme si le backend et sa base de données répondent avant de signaler une panne.
3. Chercher dans les [issues existantes](https://github.com/Alithiel31/ThyFollow/issues), ouvertes et fermées.

## Signaler un bug ou demander une fonctionnalité

Ouvrir une [issue](https://github.com/Alithiel31/ThyFollow/issues/new/choose) — les gabarits demandent le contexte utile (backend ou frontend, environnement, étapes de reproduction, journaux). **Ne jamais mettre de vraies données de santé, de jeton ou de mot de passe dans une issue** : les retirer des journaux et des captures d'écran au préalable.

## Contribuer

Environnement de développement, reproduction de la CI en local, convention de commit : voir [CONTRIBUTING.fr.md](./CONTRIBUTING.fr.md).

## Signaler une vulnérabilité de sécurité

**Ne pas** utiliser ce canal pour une faille de sécurité — voir [SECURITY.fr.md](./SECURITY.fr.md), qui décrit le signalement privé via GitHub Security Advisories.

## Autre question

[contact@alithiel31.dev](mailto:contact@alithiel31.dev).
