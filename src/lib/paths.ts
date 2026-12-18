export function projectHref(projectId: string): string {
  return `/projects/${encodeURIComponent(projectId)}`;
}

export function taskHref(projectId: string, taskId: string): string {
  return `${projectHref(projectId)}/tasks/${encodeURIComponent(taskId)}`;
}

export function taskIdFromPath(pathname: string, projectId: string): string | null {
  const prefix = `${projectHref(projectId)}/tasks/`;
  if (!pathname.startsWith(prefix)) return null;
  const raw = pathname.slice(prefix.length);
  if (!raw || raw.includes("/")) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
