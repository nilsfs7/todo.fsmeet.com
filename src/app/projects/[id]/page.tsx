import type { Metadata } from "next";
import { ProjectBoardScreen, loadProjectBoard } from "@/components/project-board-screen";
import { readSession } from "@/lib/session";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const session = await readSession();
  const { id } = await params;
  if (!session) return { title: "Project" };
  const { board } = await loadProjectBoard(id);
  return { title: board.project.title };
}

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProjectBoardScreen projectId={id} />;
}
