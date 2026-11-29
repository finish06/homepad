// SPEC-health-triage — shared fixture for the locate and filter suites.
import type { Category, Service, ServiceStatus } from '../api';

export const cat = (id: string, name: string, sortIndex = 0): Category => ({ id, name, sortIndex, gridWidth: 6 });

export const svc = (id: string, categoryId: string | null, status: ServiceStatus): Service =>
  ({
    id,
    name: id[0].toUpperCase() + id.slice(1),
    categoryId,
    slug: id,
    description: '',
    url: `https://${id}.test`,
    icon: '',
    status,
    favorite: false,
    iconLight: false,
    iconDark: false,
  }) as Service;

// Media: Sonarr DOWN, Plex UP. Games: Steam UP only. Tools: Immich DEGRADED.
// Empty: nothing. Uncategorized: Loose DOWN.
export function triageFixture() {
  const cats = [cat('c1', 'Media', 0), cat('c2', 'Games', 1), cat('c3', 'Tools', 2), cat('c4', 'Empty', 3)];
  const svcs = [
    svc('sonarr', 'c1', 'DOWN'),
    svc('plex', 'c1', 'UP'),
    svc('steam', 'c2', 'UP'),
    svc('immich', 'c3', 'DEGRADED'),
    svc('loose', null, 'DOWN'),
  ];
  return { cats, svcs };
}
