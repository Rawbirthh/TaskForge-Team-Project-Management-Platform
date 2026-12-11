interface Args {
  baseUrl: string;
  token: string | undefined;
  workspaceId: string | undefined;
  projectId: string | undefined;
  runs: number;
}

function readArg(name: string): string | undefined {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

function parseArgs(): Args {
  const token = readArg('token');
  const workspaceId = readArg('workspaceId');
  const projectId = readArg('projectId');
  return {
    baseUrl: (readArg('baseUrl') ?? 'http://localhost:4000').replace(/\/$/, ''),
    token,
    workspaceId,
    projectId,
    runs: Math.max(1, Number(readArg('runs') ?? '3')),
  };
}

async function timed(label: string, url: string, init?: RequestInit): Promise<void> {
  const start = performance.now();
  const res = await fetch(url, init);
  const ms = performance.now() - start;
  const body = await res.text();
  console.log(`${label}\t${res.status}\t${ms.toFixed(1)}ms\t${body.length}B`);
}

async function main(): Promise<void> {
  const args = parseArgs();
  const headers: Record<string, string> = {};
  if (args.token) headers.Authorization = `Bearer ${args.token}`;

  console.log('label\tstatus\tlatency\tbytes');
  for (let i = 0; i < args.runs; i++) {
    await timed(`health#${i + 1}`, `${args.baseUrl}/api/v1/health`);
    await timed(`ready#${i + 1}`, `${args.baseUrl}/api/v1/health/ready`);

    if (args.token && args.workspaceId) {
      await timed(
        `projects#${i + 1}`,
        `${args.baseUrl}/api/v1/workspaces/${args.workspaceId}/projects?page=1&limit=20`,
        { headers },
      );
      await timed(
        `search#${i + 1}`,
        `${args.baseUrl}/api/v1/workspaces/${args.workspaceId}/search?q=test&limitProjects=10&limitTasks=10`,
        { headers },
      );
      await timed(
        `workspace-analytics#${i + 1}`,
        `${args.baseUrl}/api/v1/workspaces/${args.workspaceId}/analytics/summary`,
        { headers },
      );
      await timed(`notifications#${i + 1}`, `${args.baseUrl}/api/v1/notifications?limit=20`, {
        headers,
      });
      await timed(`unread-count#${i + 1}`, `${args.baseUrl}/api/v1/notifications/unread-count`, {
        headers,
      });
    }

    if (args.token && args.workspaceId && args.projectId) {
      await timed(
        `board#${i + 1}`,
        `${args.baseUrl}/api/v1/workspaces/${args.workspaceId}/projects/${args.projectId}/board?limit=20`,
        { headers },
      );
      await timed(
        `project-analytics#${i + 1}`,
        `${args.baseUrl}/api/v1/workspaces/${args.workspaceId}/projects/${args.projectId}/analytics`,
        { headers },
      );
    }
  }

  if (!args.token || !args.workspaceId) {
    console.log(
      'NOTE\tSKIPPED\t-\tProvide --token and --workspaceId for authenticated endpoint checks',
    );
  }
  if (!args.projectId) {
    console.log('NOTE\tSKIPPED\t-\tProvide --projectId for board/project-analytics checks');
  }
}

main().catch((error) => {
  console.error('perf:smoke failed', error);
  process.exit(1);
});
