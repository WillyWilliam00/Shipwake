import { createFileRoute } from "@tanstack/react-router";
import { taskQuery } from "@/features/tasks/queries";
import { TaskDetail } from "@/features/tasks/task-detail";

export const Route = createFileRoute("/task/$id")({
  loader: ({ context, params }) => void context.queryClient.prefetchQuery(taskQuery(Number(params.id))),
  component: function Task() {
    const { id } = Route.useParams();
    return <TaskDetail id={Number(id)} />;
  },
});
