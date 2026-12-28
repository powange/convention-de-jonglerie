-- Les tokens d'API ne sont plus conservés qu'en empreinte (cf. `server/utils/jetons-api.ts`).
-- Les partenaires gardent le leur : seule la valeur stockée change.
--
-- ⚠️ SANS RETOUR : la valeur en clair ne se retrouve pas depuis l'empreinte.
-- `tokenEnd` d'abord : MySQL évalue les affectations dans l'ordre.
UPDATE `ApiToken`
SET `tokenEnd` = RIGHT(`token`, 4),
    `token` = CONCAT('sha256:', SHA2(`token`, 256))
WHERE `token` NOT LIKE 'sha256:%';

-- Le journal d'erreurs gardait l'adresse complète des requêtes, jeton compris.
UPDATE `ApiErrorLog`
SET `url` = REGEXP_REPLACE(`url`, '([?&]token=)[^&#]*', '$1***'),
    `queryParams` = IF(
      JSON_CONTAINS_PATH(`queryParams`, 'one', '$.token'),
      JSON_SET(`queryParams`, '$.token', '***'),
      `queryParams`
    )
WHERE `url` REGEXP '[?&]token=';
