import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client.js';
import { env } from '../config/env.js';

type DemoUser = {
  key: 'owner' | 'admin' | 'member';
  email: string;
  displayName: string;
  role: 'OWNER' | 'ADMIN' | 'MEMBER';
};

const DEMO_USERS: DemoUser[] = [
  { key: 'owner', email: 'owner@demo.taskforge.local', displayName: 'Demo Owner', role: 'OWNER' },
  { key: 'admin', email: 'admin@demo.taskforge.local', displayName: 'Demo Admin', role: 'ADMIN' },
  {
    key: 'member',
    email: 'member@demo.taskforge.local',
    displayName: 'Demo Member',
    role: 'MEMBER',
  },
];

function getDatabaseName(databaseUrl: string): string {
  const name = decodeURIComponent(new URL(databaseUrl).pathname.replace(/^\//, ''));
  if (name.length === 0) {
    throw new Error('DATABASE_URL must include a database name');
  }
  return name;
}

function createClient() {
  const adapter = new PrismaMariaDb(env.DATABASE_URL, {
    database: getDatabaseName(env.DATABASE_URL),
  });
  return new PrismaClient({ adapter, log: ['error'] });
}

function makePassword(): string {
  return `Tf!${randomBytes(9).toString('base64url')}9a`;
}

async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

async function main(): Promise<void> {
  if (process.env.DEMO_SEED_ALLOW !== 'yes') {
    throw new Error(
      'Refusing to run demo seed without DEMO_SEED_ALLOW=yes. This command writes demo data to DATABASE_URL.',
    );
  }
  if (env.NODE_ENV === 'production' && process.env.DEMO_SEED_CONFIRM !== 'YES') {
    throw new Error(
      'Refusing to run demo seed in production without DEMO_SEED_CONFIRM=YES. Use a disposable/demo database.',
    );
  }

  const password = process.env.DEMO_SEED_PASSWORD?.trim() || makePassword();
  const passwordHash = await hashPassword(password);
  const prisma = createClient();

  try {
    const result = await prisma.$transaction(async (tx) => {
      const users = new Map<string, { id: string; email: string }>();
      for (const demo of DEMO_USERS) {
        const user = await tx.user.upsert({
          where: { email: demo.email },
          create: {
            email: demo.email,
            passwordHash,
            displayName: demo.displayName,
            emailVerifiedAt: new Date(),
            timeZone: 'UTC',
          },
          update: {
            displayName: demo.displayName,
            emailVerifiedAt: new Date(),
            deactivatedAt: null,
            deletionRequestedAt: null,
          },
          select: { id: true, email: true },
        });
        users.set(demo.key, user);
      }

      const owner = users.get('owner');
      const admin = users.get('admin');
      const member = users.get('member');
      if (!owner || !admin || !member) throw new Error('Demo users were not created');

      const workspace = await tx.workspace.upsert({
        where: { slug: 'taskforge-demo' },
        create: {
          name: 'TaskForge Demo',
          slug: 'taskforge-demo',
          description: 'Sample workspace for exploring TaskForge features safely.',
        },
        update: {
          name: 'TaskForge Demo',
          description: 'Sample workspace for exploring TaskForge features safely.',
          archivedAt: null,
          deletionRequestedAt: null,
          deletionScheduledFor: null,
        },
        select: { id: true, slug: true },
      });

      for (const demo of DEMO_USERS) {
        const user = users.get(demo.key);
        if (!user) continue;
        await tx.workspaceMembership.upsert({
          where: { workspaceId_userId: { workspaceId: workspace.id, userId: user.id } },
          create: {
            workspaceId: workspace.id,
            userId: user.id,
            role: demo.role,
            status: 'ACTIVE',
          },
          update: { role: demo.role, status: 'ACTIVE' },
        });
      }

      const project = await tx.project.upsert({
        where: { workspaceId_key: { workspaceId: workspace.id, key: 'DEMO' } },
        create: {
          workspaceId: workspace.id,
          key: 'DEMO',
          name: 'Product Launch Demo',
          description:
            'A sample project showing tasks, board workflow, comments, and planning features.',
          visibility: 'WORKSPACE',
          status: 'ACTIVE',
          createdByUserId: owner.id,
          taskCounter: 4,
        },
        update: {
          name: 'Product Launch Demo',
          description:
            'A sample project showing tasks, board workflow, comments, and planning features.',
          visibility: 'WORKSPACE',
          status: 'ACTIVE',
          archivedAt: null,
        },
        select: { id: true, key: true },
      });

      for (const demo of DEMO_USERS) {
        const user = users.get(demo.key);
        if (!user) continue;
        await tx.projectMembership.upsert({
          where: { projectId_userId: { projectId: project.id, userId: user.id } },
          create: {
            projectId: project.id,
            userId: user.id,
            role: demo.role === 'MEMBER' ? 'CONTRIBUTOR' : 'MANAGER',
            status: 'ACTIVE',
          },
          update: {
            role: demo.role === 'MEMBER' ? 'CONTRIBUTOR' : 'MANAGER',
            status: 'ACTIVE',
          },
        });
      }

      const statusDefs = [
        { key: 'backlog', name: 'Backlog', category: 'TODO' as const, position: 0 },
        { key: 'in_progress', name: 'In Progress', category: 'IN_PROGRESS' as const, position: 1 },
        { key: 'review', name: 'Review', category: 'IN_PROGRESS' as const, position: 2 },
        { key: 'done', name: 'Done', category: 'DONE' as const, position: 3 },
      ];
      const statuses = new Map<string, string>();
      for (const s of statusDefs) {
        const row = await tx.projectWorkflowStatus.upsert({
          where: { projectId_key: { projectId: project.id, key: s.key } },
          create: {
            projectId: project.id,
            key: s.key,
            name: s.name,
            category: s.category,
            position: s.position,
            isActive: true,
          },
          update: { name: s.name, category: s.category, position: s.position, isActive: true },
          select: { id: true, key: true },
        });
        statuses.set(row.key, row.id);
      }

      const labelDefs = [
        { name: 'frontend', color: '#7c3aed' },
        { name: 'backend', color: '#2563eb' },
        { name: 'ops', color: '#059669' },
      ];
      const labels = new Map<string, string>();
      for (const l of labelDefs) {
        const row = await tx.projectLabel.upsert({
          where: { projectId_name: { projectId: project.id, name: l.name } },
          create: { projectId: project.id, name: l.name, color: l.color },
          update: { color: l.color },
          select: { id: true, name: true },
        });
        labels.set(row.name, row.id);
      }

      const backlog = statuses.get('backlog');
      const inProgress = statuses.get('in_progress');
      const review = statuses.get('review');
      const done = statuses.get('done');
      if (!backlog || !inProgress || !review || !done) throw new Error('Demo statuses missing');

      const now = new Date();
      const day = 24 * 60 * 60 * 1000;
      const tasks = [
        {
          key: 'DEMO-1',
          title: 'Set up recruiter demo workspace',
          description: 'Review the seeded workspace, members, and project settings.',
          statusId: done,
          assigneeId: owner.id,
          priority: 'MEDIUM' as const,
          boardPosition: 1024,
          dueDate: new Date(now.getTime() - day),
          estimate: 2,
        },
        {
          key: 'DEMO-2',
          title: 'Triage launch blockers on the board',
          description: 'Drag cards across workflow columns and verify realtime updates.',
          statusId: inProgress,
          assigneeId: admin.id,
          priority: 'HIGH' as const,
          boardPosition: 1024,
          dueDate: new Date(now.getTime() + day),
          estimate: 3,
        },
        {
          key: 'DEMO-3',
          title: 'Prepare release notes and deployment checklist',
          description: 'Confirm README, deployment runbook, and case study are accurate.',
          statusId: review,
          assigneeId: member.id,
          priority: 'MEDIUM' as const,
          boardPosition: 1024,
          dueDate: new Date(now.getTime() + 3 * day),
          estimate: 2,
        },
        {
          key: 'DEMO-4',
          title: 'Collect feedback from stakeholders',
          description: 'Use comments and notifications to collaborate on follow-up work.',
          statusId: backlog,
          assigneeId: null,
          priority: 'LOW' as const,
          boardPosition: 1024,
          dueDate: new Date(now.getTime() + 7 * day),
          estimate: 1,
        },
      ];

      const taskIds = new Map<string, string>();
      for (const t of tasks) {
        const row = await tx.task.upsert({
          where: { projectId_key: { projectId: project.id, key: t.key } },
          create: {
            workspaceId: workspace.id,
            projectId: project.id,
            key: t.key,
            title: t.title,
            description: t.description,
            statusId: t.statusId,
            createdByUserId: owner.id,
            assigneeId: t.assigneeId,
            priority: t.priority,
            boardPosition: t.boardPosition,
            dueDate: t.dueDate,
            estimate: t.estimate,
          },
          update: {
            title: t.title,
            description: t.description,
            statusId: t.statusId,
            assigneeId: t.assigneeId,
            priority: t.priority,
            dueDate: t.dueDate,
            estimate: t.estimate,
            archivedAt: null,
          },
          select: { id: true, key: true },
        });
        taskIds.set(row.key, row.id);
      }

      const demo2 = taskIds.get('DEMO-2');
      const demo3 = taskIds.get('DEMO-3');
      const frontend = labels.get('frontend');
      const ops = labels.get('ops');
      if (demo2 && frontend) {
        await tx.taskLabel.upsert({
          where: { taskId_labelId: { taskId: demo2, labelId: frontend } },
          create: { projectId: project.id, taskId: demo2, labelId: frontend },
          update: {},
        });
      }
      if (demo3 && ops) {
        await tx.taskLabel.upsert({
          where: { taskId_labelId: { taskId: demo3, labelId: ops } },
          create: { projectId: project.id, taskId: demo3, labelId: ops },
          update: {},
        });
      }

      if (demo2) {
        const existingComment = await tx.taskComment.findFirst({
          where: {
            taskId: demo2,
            authorUserId: admin.id,
            body: 'Board drag-and-drop and realtime updates are ready for the demo walkthrough.',
          },
          select: { id: true },
        });
        if (!existingComment) {
          await tx.taskComment.create({
            data: {
              workspaceId: workspace.id,
              projectId: project.id,
              taskId: demo2,
              authorUserId: admin.id,
              body: 'Board drag-and-drop and realtime updates are ready for the demo walkthrough.',
            },
          });
        }

        const existingChecklist = await tx.taskChecklistItem.findFirst({
          where: { taskId: demo2, text: 'Verify board move updates status' },
          select: { id: true },
        });
        if (!existingChecklist) {
          await tx.taskChecklistItem.create({
            data: {
              workspaceId: workspace.id,
              projectId: project.id,
              taskId: demo2,
              text: 'Verify board move updates status',
              position: 1024,
              createdByUserId: owner.id,
            },
          });
        }
      }

      await tx.projectMilestone.upsert({
        where: { projectId_name: { projectId: project.id, name: 'Public demo launch' } },
        create: {
          workspaceId: workspace.id,
          projectId: project.id,
          name: 'Public demo launch',
          description: 'Demo-ready portfolio release with CI, docs, and walkthrough data.',
          targetDate: new Date(now.getTime() + 7 * day),
          status: 'OPEN',
          createdByUserId: owner.id,
        },
        update: {
          description: 'Demo-ready portfolio release with CI, docs, and walkthrough data.',
          targetDate: new Date(now.getTime() + 7 * day),
          status: 'OPEN',
          archivedAt: null,
          completedAt: null,
        },
      });

      await tx.project.update({ where: { id: project.id }, data: { taskCounter: 4 } });

      return {
        workspaceSlug: workspace.slug,
        projectKey: project.key,
        users: DEMO_USERS.map((u) => u.email),
      };
    });

    console.info('Demo seed complete.');
    console.info(`Workspace: ${result.workspaceSlug}`);
    console.info(`Project: ${result.projectKey}`);
    console.info('Demo users (demo-only, not real people):');
    for (const user of DEMO_USERS) {
      console.info(`- ${user.role.padEnd(6)} ${user.email}`);
    }
    console.info(`Password (shown once): ${password}`);
    console.info('Rotate/delete demo users after demo use. Do not commit this password.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error('Demo seed failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
