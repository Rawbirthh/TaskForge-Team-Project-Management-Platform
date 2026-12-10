export interface ProjectTemplateListItem {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  sourceProjectId: string | null;
  createdByUserId: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  taskDefinitionCount: number;
  labelCount: number;
}

export interface ProjectTemplateWorkflowStatus {
  id: string;
  key: string;
  name: string;
  category: 'TODO' | 'IN_PROGRESS' | 'DONE';
  color: string | null;
  position: number;
  isActive: boolean;
}

export interface ProjectTemplateLabel {
  id: string;
  name: string;
  color: string | null;
}

export interface ProjectTemplateChecklistItem {
  id: string;
  text: string;
  position: number;
}

export interface ProjectTemplateTaskDefinition {
  id: string;
  title: string;
  description: string | null;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  estimate: number | null;
  workflowStatusKey: string;
  position: number;
  labelNames: string[];
  checklistItems: ProjectTemplateChecklistItem[];
}

export interface ProjectTemplateDetail extends ProjectTemplateListItem {
  workflowStatuses: ProjectTemplateWorkflowStatus[];
  labels: ProjectTemplateLabel[];
  taskDefinitions: ProjectTemplateTaskDefinition[];
}

export interface ProjectTemplateListResponse {
  items: ProjectTemplateListItem[];
  page: number;
  limit: number;
  total: number;
}

export interface CreateProjectFromTemplateInput {
  templateId: string;
  key: string;
  name: string;
  description?: string;
  visibility: 'WORKSPACE' | 'PRIVATE';
  status: 'ACTIVE' | 'PAUSED' | 'COMPLETED' | 'ARCHIVED';
  startDate?: string;
  targetDate?: string;
}
