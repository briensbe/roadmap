# ADR 0009: Filtres par Défaut Explicites et Auto-Synchronisation Restreinte aux Préférences Visuelles

## Status
accepted, supersedes ADR-0006

## Supersedes
ADR-0006

## Date
2026-12-11

## Context
L'ADR 0006 avait établi la persistance cloud des préférences utilisateur dans `public.roadmap_user_preferences` via `PreferencesService` et un pontage automatique de l'ensemble des `storageSignal` (incluant tous les filtres et champs de recherche textuelle) avec un debounce de 1,5 s ainsi qu'un flush `keepalive` sur `visibilitychange`/`pagehide`.

À l'usage, ce modèle de synchronisation automatique totale a montré trois limites :
1. **Dégradation ergonomique** : toute recherche ou filtrage ponctuel écrase le filtre de référence de l'utilisateur sur ses autres sessions/postes.
2. **Bruit réseau inutile** : chaque frappe dans un champ de recherche (`globalSearch`, `searchQuery`) ou chaque changement d'onglet (`visibilitychange`) déclenche une écriture distante.
3. **Instabilité au retour sur l'onglet** : les événements `onAuthStateChange` ré-émis par `@supabase/supabase-js` au retour sur l'onglet provoquaient des rechargements redondants de `roadmap_user_profiles`.

Dans le même temps, l'environnement poste de travail applique une GPO qui efface le `localStorage` à la fermeture du navigateur, tout en le préservant au rafraîchissement (`F5`) en cours de journée.

## Decision

Nous conservons la table centralisée `public.roadmap_user_preferences` (JSONB + RLS), les densités compactes par défaut et la priorité des Query Params issus de l'ADR 0006, mais faisons évoluer la stratégie de persistance selon quatre axes :

1. **Séparation en trois catégories d'état** :
   - **Préférences visuelles (auto-sync debouncé 1,5 s + `beforeSignOut`)** : `theme`, `zoomLevel`, `viewMode`, `planningMode`, `showAvailability`, `chiffreMode`, `selectedCapacityYear`, `labelColumnWidth`, drapeaux de tutoriels et `releaseNotes.lastSeenVersion`. Seules ces clés restent mappées dans `parseScreenKeyMapping` (`src/utils/storage-signal.ts`).
   - **Filtre « par défaut » explicite (1 par vue : Planification, Capacité, Projets)** : stocké sous `screens.<view>.defaultFilters` dans `roadmap_user_preferences`, sauvegardé/supprimé immédiatement sur action explicite de l'utilisateur via un contrôle UI partagé.
   - **Recherches textuelles strictement locales** : `globalSearch`, `filterProjetSearch`, `searchQuery`, `resourceSearch` ne sont jamais synchronisées en base.
2. **Priorité session locale (F5) vs défaut distant (GPO / nouveau poste)** :
   - Les filtres de travail restent persistés en `localStorage` pendant la journée (`F5` sans écraser le défaut distant).
   - Si le `localStorage` ne contient aucune clé de filtre pour l'écran (purge GPO ou premier accès sur un poste), `defaultFilters` est appliqué automatiquement.
3. **Invitation unique (nudge) persistée en base** :
   - L'acquittement `hasSeenFilterDefaultHint` est stocké dans `roadmap_user_preferences` afin de survivre aux purges GPO.
4. **Suppression des synchronisations/rechargements liés au changement d'onglet** :
   - Retrait des écouteurs `visibilitychange` et `pagehide` dans `PreferencesService`.
   - Garde dans `SupabaseService.initializeAuthListener` pour ignorer les ré-émissions `onAuthStateChange` lorsque le même `user.id` est déjà actif et son profil chargé (mise à jour du seul `_accessToken`).

## Consequences

- **Positives** :
  - Séparation nette entre exploration temporaire et filtre de référence, avec possibilité de revenir en 1 clic à son filtre par défaut.
  - Réduction drastique des écritures Supabase (zéro écriture sur frappe clavier, filtrage temporaire ou changement d'onglet).
  - Continuité garantie malgré la GPO grâce au chargement de `defaultFilters` et `hasSeenFilterDefaultHint` depuis Supabase.
  - Suppression des rechargements inutiles de profil lors du retour sur l'onglet.
- **Négatives / Compromis** :
  - Un changement de préférence visuelle effectué moins de 1,5 s avant une fermeture brutale du navigateur (suivie d'une purge GPO) peut ne pas être synchronisé en base.
  - Les filtres par défaut ne sont pas synchronisés automatiquement sans clic explicite de l'utilisateur (mitigé par le nudge unique et les libellés explicites).
