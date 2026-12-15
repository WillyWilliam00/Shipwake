import { createFileRoute } from "@tanstack/react-router";
import { HealthStatus } from "@/features/health/health-status";

export const Route = createFileRoute("/")({
  component: HomePage,
});

function HomePage() {
  return (
    <>
      <h1 className="font-heading text-2xl font-semibold">devlog</h1>
      <HealthStatus />
    </>
  );
}
