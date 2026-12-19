import localFont from "next/font/local";

const fontImpact = localFont({ src: "../../fonts/impact.ttf" });

export function LogoFSMeet({ size = "header" }: { size?: "header" | "hero" }) {
  const sizeClass = size === "hero" ? "text-4xl" : "text-3xl";
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`${fontImpact.className} ${sizeClass} leading-none text-primary`}>FSMeet</span>
      <span className="rounded-md bg-brand-soft px-2 py-0.5 text-xs font-semibold tracking-normal text-brand-strong">
        Todo
      </span>
    </span>
  );
}
