-- Autoriser les moteurs de recherche à afficher la page d'un événement : au choix de l'organisateur,
-- éteint par défaut, événements existants compris.
ALTER TABLE `Event` ADD COLUMN `indexationAutorisee` BOOLEAN NOT NULL DEFAULT false;
