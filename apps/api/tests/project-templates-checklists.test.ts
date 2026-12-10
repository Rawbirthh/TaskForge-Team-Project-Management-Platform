import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp();
const PASSWORD = 'password123456';

async function cleanup(): Promise<void> {
  await prisma.taskChecklistItem.deleteMany();
  await prisma.projectTemplateTaskChecklistItem.deleteMany();
  await prisma.projectTemplateTaskDefinitionLabel.deleteMany();
  await prisma.projectTemplateTaskDefinition.deleteMany();
  await prisma.projectTemplateLabel.deleteMany();
  await prisma.projectTemplateWorkflowStatus.deleteMany();
  await prisma.projectTemplate.deleteMany();
  await prisma.taskAttachment.deleteMany();
  await prisma.taskCommentReaction.deleteMany();
  await prisma.taskCommentMention.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.taskLabel.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.taskActivity.deleteMany();
  await prisma.taskWatcher.deleteMany();
  await prisma.taskDependency.deleteMany();
  await prisma.taskDueDateReminder.deleteMany();
  await prisma.taskRecurrenceInstance.deleteMany();
  await prisma.taskRecurrenceLabel.deleteMany();
  await prisma.taskRecurrence.deleteMany();
  await prisma.task.deleteMany({ where: { parentTaskId: { not: null } } });
  await prisma.task.deleteMany();
  await prisma.projectMilestone.deleteMany();
  await prisma.projectLabel.deleteMany();
  await prisma.projectWorkflowStatus.deleteMany();
  await prisma.projectMembership.deleteMany();
  await prisma.project.deleteMany();
  await prisma.workspaceInvitation.deleteMany();
  await prisma.workspaceMembership.deleteMany();
  await prisma.workspace.deleteMany();
  await prisma.session.deleteMany();
  await prisma.passwordResetToken.deleteMany();
  await prisma.emailVerificationToken.deleteMany();
  await prisma.emailChangeToken.deleteMany();
  await prisma.user.deleteMany();
}

beforeAll(async () => {
  await cleanup();
});
afterEach(async () => {
  await cleanup();
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function register(email: string, displayName: string) {
  const res = await request(app)
    .post('/api/v1/auth/register')
    .set('Origin', 'http://localhost:5173')
    .send({ email, password: PASSWORD, displayName });
  expect(res.status).toBe(201);
  return res.body.data.accessToken as string;
}

async function createWorkspace(token: string, name: string, slug: string) {
  const res = await request(app)
    .post('/api/v1/workspaces')
    .set('Authorization', `Bearer ${token}`)
    .set('Origin', 'http://localhost:5173')
    .send({ name, slug });
  expect(res.status).toBe(201);
  return res.body.data.workspace as { id: string; name: string; slug: string };
}

async function createProject(token: string, workspaceId: string, key: string, name: string) {
  const res = await request(app)
    .post(`/api/v1/workspaces/${workspaceId}/projects`)
    .set('Authorization', `Bearer ${token}`)
    .set('Origin', 'http://localhost:5173')
    .send({ key, name, visibility: 'WORKSPACE', status: 'ACTIVE' });
  expect(res.status).toBe(201);
  return res.body.data.project as { id: string; key: string };
}

describe('Feature 38: project templates and task checklists', () => {
  it('creates a template, creates project from template, and copies workflow/tasks/checklists (no history)', async () => {
    const owner = await register('owner-f38@example.com', 'Owner');
    const workspace = await createWorkspace(owner, 'F38 WS', 'f38-ws');
    const sourceProject = await createProject(owner, workspace.id, 'SRC', 'Source Project');

    // Create a task in source project to be snapshotted.
    const statusRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${sourceProject.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner}`);
    expect(statusRes.status).toBe(200);
    const todo = statusRes.body.data.items.find(
      (s: { id: string; category: string; isActive: boolean }) =>
        s.category === 'TODO' && s.isActive,
    );
    expect(todo).toBeTruthy();

    const taskRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${sourceProject.id}/tasks`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({ title: 'Source task', statusId: todo.id, description: 'copy me' });
    expect(taskRes.status).toBe(201);
    const sourceTaskId = taskRes.body.data.task.id as string;

    // Add checklist item to source task.
    const checklistCreate = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${sourceProject.id}/tasks/${sourceTaskId}/checklist-items`,
      )
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({ text: 'Step one' });
    expect(checklistCreate.status).toBe(201);

    // Snapshot template from project.
    const templateRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/project-templates/from-project`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({ sourceProjectId: sourceProject.id, name: 'Launch Template' });
    expect(templateRes.status).toBe(201);
    const template = templateRes.body.data.template;
    expect(template.name).toBe('Launch Template');
    expect(template.taskDefinitions.length).toBe(1);
    expect(template.taskDefinitions[0].checklistItems.length).toBe(1);

    // Create project from template.
    const createRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/from-template`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({
        templateId: template.id,
        key: 'NEWP',
        name: 'New Project',
        visibility: 'WORKSPACE',
        status: 'ACTIVE',
      });
    expect(createRes.status).toBe(201);
    const newProject = createRes.body.data.project;
    expect(newProject.id).not.toBe(sourceProject.id);
    expect(newProject.key).toBe('NEWP');

    // Tasks copied with new IDs/keys.
    const tasksRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${newProject.id}/tasks`)
      .set('Authorization', `Bearer ${owner}`);
    expect(tasksRes.status).toBe(200);
    expect(tasksRes.body.data.items.length).toBe(1);
    expect(tasksRes.body.data.items[0].id).not.toBe(sourceTaskId);
    expect(tasksRes.body.data.items[0].key).toBe('NEWP-1');
    expect(tasksRes.body.data.items[0].title).toBe('Source task');

    // Checklist copied.
    const checklistRes = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${newProject.id}/tasks/${tasksRes.body.data.items[0].id}/checklist`,
      )
      .set('Authorization', `Bearer ${owner}`);
    expect(checklistRes.status).toBe(200);
    expect(checklistRes.body.data.items.length).toBe(1);
    expect(checklistRes.body.data.items[0].text).toBe('Step one');

    // No comments/activity copied (source had none, but ensure new task has no comments endpoint side effect)
    const commentsRes = await request(app)
      .get(
        `/api/v1/workspaces/${workspace.id}/projects/${newProject.id}/tasks/${tasksRes.body.data.items[0].id}/comments`,
      )
      .set('Authorization', `Bearer ${owner}`);
    expect(commentsRes.status).toBe(200);
    expect(commentsRes.body.data.items.length).toBe(0);
  });

  it('blocks MEMBER from template management and blocks archived template usage', async () => {
    const owner = await register('owner2-f38@example.com', 'Owner');
    const member = await register('member2-f38@example.com', 'Member');
    const workspace = await createWorkspace(owner, 'F38 WS2', 'f38-ws2');

    // add member directly for test setup
    const memberUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'member2-f38@example.com' },
    });
    await prisma.workspaceMembership.create({
      data: { workspaceId: workspace.id, userId: memberUser.id, role: 'MEMBER', status: 'ACTIVE' },
    });

    // Member cannot list templates
    const listRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/project-templates`)
      .set('Authorization', `Bearer ${member}`);
    expect(listRes.status).toBe(403);

    // Create template as owner
    const tplRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/project-templates`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({
        name: 'Basic',
        workflowStatuses: [
          { key: 'TODO', name: 'To Do', category: 'TODO', isActive: true },
          { key: 'DONE', name: 'Done', category: 'DONE', isActive: true },
        ],
        taskDefinitions: [],
      });
    expect(tplRes.status).toBe(201);
    const templateId = tplRes.body.data.template.id as string;

    // Archive template
    const archiveRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/project-templates/${templateId}/archive`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173');
    expect(archiveRes.status).toBe(200);

    // Cannot create project from archived template
    const createRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/from-template`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({
        templateId,
        key: 'ARCX',
        name: 'Archived Use',
        visibility: 'WORKSPACE',
        status: 'ACTIVE',
      });
    expect(createRes.status).toBe(409);
  });

  it('supports checklist CRUD and blocks archived-task mutations', async () => {
    const owner = await register('owner3-f38@example.com', 'Owner');
    const workspace = await createWorkspace(owner, 'F38 WS3', 'f38-ws3');
    const project = await createProject(owner, workspace.id, 'CHK', 'Checklist Project');

    const statusRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/workflow-statuses`)
      .set('Authorization', `Bearer ${owner}`);
    const todo = statusRes.body.data.items.find(
      (s: { id: string; category: string; isActive: boolean }) =>
        s.category === 'TODO' && s.isActive,
    );

    const taskRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({ title: 'Checklist task', statusId: todo.id });
    const taskId = taskRes.body.data.task.id as string;

    const createRes = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}/checklist-items`,
      )
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({ text: 'First item' });
    expect(createRes.status).toBe(201);
    const itemId = createRes.body.data.items[0].id as string;

    const toggleRes = await request(app)
      .patch(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}/checklist-items/${itemId}`,
      )
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({ isCompleted: true });
    expect(toggleRes.status).toBe(200);
    expect(toggleRes.body.data.items[0].isCompleted).toBe(true);

    const listRes = await request(app)
      .get(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}/checklist`)
      .set('Authorization', `Bearer ${owner}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.summary.completed).toBe(1);

    // Archive task then block mutation
    const archiveTaskRes = await request(app)
      .post(`/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}/archive`)
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173');
    expect(archiveTaskRes.status).toBe(200);

    const blocked = await request(app)
      .post(
        `/api/v1/workspaces/${workspace.id}/projects/${project.id}/tasks/${taskId}/checklist-items`,
      )
      .set('Authorization', `Bearer ${owner}`)
      .set('Origin', 'http://localhost:5173')
      .send({ text: 'Should fail' });
    expect(blocked.status).toBe(409);
  });
});
