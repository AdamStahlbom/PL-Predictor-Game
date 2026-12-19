import { NextResponse } from "next/server";
import { getChessAuthStatus } from "@/lib/admin-users";

export const dynamic = "force-dynamic";

const DEFAULT_GITHUB_REPO = "adamstahlbom/pl-predictor-game";

const WORKFLOW_FILES = {
  sync: "chess-sync.yml",
  report: "chess-report.yml",
} as const;

type WorkflowTarget = keyof typeof WORKFLOW_FILES;

function getGitHubConfig() {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO || DEFAULT_GITHUB_REPO;
  const branch = process.env.GITHUB_BRANCH || "main";
  return { token, repo, branch };
}

export async function GET() {
  const { hasChessAccess, user } = await getChessAuthStatus();

  if (!user) {
    return NextResponse.json(
      { error: "Du måste vara inloggad." },
      { status: 401 },
    );
  }
  if (!hasChessAccess) {
    return NextResponse.json(
      { error: "Åtkomst nekad. Du saknar schack-rollen." },
      { status: 403 },
    );
  }

  const { token, repo } = getGitHubConfig();
  if (!token) {
    return NextResponse.json({ configured: false, latestRun: null });
  }

  try {
    const res = await fetch(
      `https://api.github.com/repos/${repo}/actions/workflows/${WORKFLOW_FILES.sync}/runs?per_page=1`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        cache: "no-store",
      },
    );

    if (!res.ok) {
      return NextResponse.json({ configured: true, latestRun: null });
    }

    const data = (await res.json()) as {
      workflow_runs?: {
        id: number;
        status: string;
        conclusion: string | null;
        html_url: string;
        created_at: string;
      }[];
    };

    const run = data.workflow_runs?.[0] ?? null;
    return NextResponse.json({
      configured: true,
      latestRun: run
        ? {
            id: run.id,
            status: run.status,
            conclusion: run.conclusion,
            url: run.html_url,
            createdAt: run.created_at,
          }
        : null,
    });
  } catch {
    return NextResponse.json({ configured: true, latestRun: null });
  }
}

export async function POST(request: Request) {
  const { isAdmin, hasChessAccess, user } = await getChessAuthStatus();

  if (!user) {
    return NextResponse.json(
      { error: "Du måste vara inloggad." },
      { status: 401 },
    );
  }

  if (!hasChessAccess) {
    return NextResponse.json(
      { error: "Åtkomst nekad. Du behöver schack-rollen för att synka." },
      { status: 403 },
    );
  }

  let target: WorkflowTarget = "sync";
  try {
    const text = await request.text();
    if (text) {
      const parsed = JSON.parse(text) as { workflow?: unknown };
      if (parsed.workflow === "report" || parsed.workflow === "sync") {
        target = parsed.workflow;
      }
    }
  } catch {
    // Default to "sync" if no JSON body was sent
  }

  if (target === "report" && !isAdmin) {
    return NextResponse.json(
      {
        error:
          "Åtkomst nekad. Endast administratörer kan trigga en ny Gemini-rapport.",
      },
      { status: 403 },
    );
  }

  const { token, repo, branch } = getGitHubConfig();

  if (!token) {
    return NextResponse.json(
      {
        error:
          "GITHUB_TOKEN saknas på servern. Lägg till en GitHub Personal Access Token (Actions: Read and write) i .env.local och Vercel.",
      },
      { status: 500 },
    );
  }

  const workflowFile = WORKFLOW_FILES[target];

  try {
    const dispatchUrl = `https://api.github.com/repos/${repo}/actions/workflows/${workflowFile}/dispatches`;
    const response = await fetch(dispatchUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ ref: branch }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(
        `GitHub workflow dispatch failed for ${workflowFile} (${response.status}):`,
        errorText,
      );
      return NextResponse.json(
        {
          error: `Kunde inte starta ${workflowFile} i GitHub Actions (HTTP ${response.status}). Kontrollera att GITHUB_TOKEN har behörighet 'actions:write'.`,
        },
        { status: 502 },
      );
    }

    const message =
      target === "report"
        ? "Generering av ny Gemini-rapport har startats i GitHub Actions! Den dyker upp inom kort."
        : "Synkning och Stockfish-analys har startats i GitHub Actions! Nya partier dyker upp inom 1–2 minuter.";

    return NextResponse.json({
      success: true,
      workflow: workflowFile,
      message,
      actionsUrl: `https://github.com/${repo}/actions/workflows/${workflowFile}`,
    });
  } catch (error: unknown) {
    console.error(`Failed to dispatch ${workflowFile}:`, error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Internt fel vid start av GitHub Actions-flödet.",
      },
      { status: 500 },
    );
  }
}
