/** Public project-label DTO (never a raw Prisma record). */
export interface ProjectLabel {
  id: string;
  projectId: string;
  name: string;
  color: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ProjectLabelDto = ProjectLabel;

export interface ProjectLabelListResponse {
  items: ProjectLabel[];
  page: number;
  limit: number;
  total: number;
}

export interface ProjectLabelListFilters {
  page?: number | undefined;
  limit?: number | undefined;
  q?: string | undefined;
}

/** The label id is server-generated; clients never supply it. */
export interface CreateProjectLabelInput {
  name: string;
  color?: string | null | undefined;
}

export interface UpdateProjectLabelInput {
  name?: string | undefined;
  color?: string | null | undefined;
}
