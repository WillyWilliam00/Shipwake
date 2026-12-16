import { Button } from "@/components/ui/button";
import { useHealth } from "./use-health";

/** Shows whether the API answers, with a button to ask again. */
export function HealthStatus() {
  const { data, error, isPending, isFetching, refetch } = useHealth();

  let message = "Checking the API…";
  if (error) message = `The API does not answer: ${error.message}`;
  else if (!isPending) message = `API status: ${data.status}`;

  return (
    <section aria-labelledby="health-title" className="flex flex-col items-start gap-3 rounded-lg border p-4">
      <h2 id="health-title" className="font-heading text-lg font-medium">
        Health
      </h2>
      <p role="status">{message}</p>
      <Button variant="outline" onClick={() => void refetch()} disabled={isFetching}>
        Check again
      </Button>
    </section>
  );
}
