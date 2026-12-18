import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProjectBoardScreen, loadProjectBoard } from "@/components/project-board-screen";
import { readSession } from "@/lib/session";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string; taskId: string }>;
}): Promise<Metadata> {
  const session = await readSession();
  const { id, taskId } = await params;
  if (!session) return { title: "Task" };
  const { board } = await loadProjectBoard(id);
  const task = board.tasks.find((item) => item.id === taskId);
  return { title: task?.title ?? "Task" };
}

export default async function TaskPage({ params }: { params: Promise<{ id: string; taskId: string }> }) {
  const { id, taskId } = await params;
  const { board } = await loadProjectBoard(id);
  if (!board.tasks.some((task) => task.id === taskId)) notFound();
  return <ProjectBoardScreen projectId={id} />;
}
