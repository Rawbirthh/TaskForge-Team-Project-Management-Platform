import { Badge } from '@/components/ui/badge';
import type { ProjectAccess } from '@/types/project';

export function ProjectAccessBadge({ access }: { access: ProjectAccess }) {
  const label = access.projectRole ?? access.workspaceRole;
  return <Badge variant="neutral">{label}</Badge>;
}
