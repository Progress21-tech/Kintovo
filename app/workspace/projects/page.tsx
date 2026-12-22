import { statusClass } from "@/components/projectStatus";
import Link from "next/link";
import { requireUser } from "@/server/access";
import { canManageProjects } from "@/server/permissions";
import { db } from "@/server/db";

export default async function ProjectsPage({ searchParams }: { searchParams: Promise<{ deleted?: string }> }) {
  const user = await requireUser();
  const { deleted } = await searchParams;
  const memberships = await db.organisationMembership.findMany({ where: { userId: user.id }, select: { organisationId: true, role: true } });
  const canCreate = memberships.some((item) => canManageProjects(item.role));
  const projects = memberships.length ? await db.project.findMany({ where: { organisationId: { in: memberships.map((m) => m.organisationId) } }, include: { brief: true }, orderBy: { updatedAt: "desc" } }) : [];
  return <main className="app-main"><div className="page-title-row"><div><span className="welcome-label">Business workspace</span><h1>Project briefs</h1><p>Save an objective, refine its scope, and submit it for human review.</p></div>{canCreate && <Link className="button button-primary" href="/workspace/projects/new">Start with a goal</Link>}</div>{deleted === "1" && <p className="form-success" role="status">Draft brief deleted.</p>}<section className="panel">{projects.length ? <div className="panel-content project-list all-briefs">{projects.map((project) => <Link className="project-row" key={project.id} href={`/workspace/projects/${project.id}`}><div><strong>{project.title}</strong><small>{project.brief?.targetMarket ?? "Nigeria"} · Updated {project.updatedAt.toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}</small></div><span className="field-note">{project.path === "TEAM" ? "Team assembly" : project.path === "INDIVIDUAL" ? "Individual hire" : "Plan first"}</span><span className={`status-pill ${statusClass[project.status] ?? ""}`}>{project.status.replaceAll("_", " ")}</span></Link>)}</div> : <div className="empty-state"><div><span className="empty-icon">＋</span><h3>No project briefs yet</h3><p>Start by describing the outcome you want to achieve.</p>{canCreate ? <Link className="button button-primary" href="/workspace/projects/new">Create your first brief</Link> : <p>A project manager can create the first brief.</p>}</div></div>}</section></main>;
}
