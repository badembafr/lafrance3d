# Contribuer

Merci d'être là. Tu peux tout faire avec ton assistant IA : ouvre le projet avec lui et écris ce que tu veux, même en trois mots. Une adresse, une capture d'écran ou « bug ici » suffisent : il lit les règles ([AGENTS.md](../AGENTS.md)) et la méthode ([ai/method.md](../ai/method.md)) tout seul, et fait le reste.

## Ajouter ou améliorer un quartier

1. Copie le projet sur ton compte GitHub (Fork), récupère-le, puis `npm start`.
2. `npm run district -- --place "<lieu public, ville>"`. Le lieu sert seulement à trouver un carré de la carte, puis il est oublié. Le script choisit le nom et le dossier.
3. Regarde le résultat dans le jeu et améliore-le avec [docs/add-a-district.md](../docs/add-a-district.md), jusqu'à ce qu'il soit [assez beau pour être publié](../docs/quality.md).
4. Écris dans `zones/<id>/FIDELITY.md` ce qui est mesuré, déduit ou inventé.
5. Envoie-le en suivant [ai/sync.md](../ai/sync.md), avec une image réalité, avant, après : `npm run before-after -- --zone <id> --at x,z --toward x,z`. Ton IA te la montre et ne la joint que si tu dis oui.

## Changer le code

Pour quelque chose de gros, ouvre d'abord une discussion (Issues). Ensuite, une petite proposition à la fois, avec `npm run verify` au vert.

## Ce que personne d'autre que le responsable ne change

Les règles, les vérifications, la licence, et tout ce qui fabrique et met en ligne le site : `.github/`, `ai/`, `package.json`, `vite.config.ts`, `index.html`, `tools/checks/`, `tools/site/`. Une proposition qui y touche est refusée automatiquement, même si l'idée est bonne : dis-la dans une discussion.

## Sans abonnement, sans gros ordinateur

- Les données des quartiers ouverts sont déjà dans le projet : améliorer une rue, une façade ou le code ne demande aucun téléchargement.
- Depuis Claude sur le web, l'ajout d'un quartier et les photos demandent d'autoriser quelques sites : la liste est dans [docs/add-a-district.md](../docs/add-a-district.md). Si tu ne peux pas, fais cette étape depuis ton ordinateur, ou choisis un quartier déjà ouvert.
- Arrivé à la limite de ton IA ? Enregistre ce qui marche. Plus tard, écris « Lis ai/resume.md et continue ».

## Tes droits

En ouvrant une proposition, tu affirmes avoir le droit de publier tout ce qu'elle contient : le code sous la [licence du projet](../LICENSE), le reste sous la licence écrite dans `ASSETS.csv`.

Tu restes l'auteur de ce que tu écris. Tu autorises aussi le responsable à le publier sous d'autres conditions, y compris commerciales, pour que le projet puisse un jour payer ses frais sans redemander à chacun. Si tu n'es pas d'accord, dis-le avant la fusion.
