# Blind Test Live — version multijoueur

## Fonctionnalités
- Une interface joueur et une interface animateur séparées.
- Création d'une partie avec un PIN administrateur à 4 chiffres.
- Code de partie à 6 caractères à partager.
- Réponses envoyées depuis les téléphones des joueurs en temps réel.
- Le serveur compare les réponses et attribue le point au premier joueur correct.
- Classement public mis à jour en direct.
- L'animateur voit les réponses détaillées, peut ajouter/retirer des points et exclure un joueur.
- Les joueurs ne reçoivent ni la bonne réponse, ni les réponses des autres joueurs, ni les commandes admin.

## Lancer sur un ordinateur
Nécessite Node.js 18 ou plus récent.

1. Décompresser le dossier.
2. Ouvrir un terminal dans le dossier.
3. Exécuter `npm install`
4. Exécuter `npm start`
5. Ouvrir `http://localhost:3000`

Pour que les téléphones sur le même Wi-Fi rejoignent la partie, l'animateur doit communiquer l'adresse IP locale de son ordinateur avec le port `3000` (ex. `http://192.168.1.25:3000`). Autoriser Node.js dans le pare-feu si demandé.

## Jouer à distance via Internet
Pour que des joueurs situés hors du même Wi-Fi puissent rejoindre, déployer ce dossier sur un hébergeur Node.js qui accepte les connexions WebSocket (par exemple Render, Railway ou un VPS). Partager ensuite l'URL publique du site. Le serveur doit rester actif pendant la partie.

## Important
- Les parties et scores sont conservés en mémoire sur le serveur : ils sont perdus si le serveur redémarre.
- Le PIN protège les actions d'administration. Choisir un PIN non évident et ne pas le communiquer aux joueurs.
- Pour une utilisation publique durable, ajouter HTTPS, limitation des tentatives de PIN, persistance de données et gestion des reconnexions des joueurs.
