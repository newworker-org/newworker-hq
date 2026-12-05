import { type QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import type { makeRouter } from "./router.js";
import { UploadProvider } from "./upload/useUpload.js";

export function App({
  router,
  queries,
}: {
  router: ReturnType<typeof makeRouter>;
  queries: QueryClient;
}) {
  return (
    <QueryClientProvider client={queries}>
      {/* Above the pages: a drop goes on when the person leaves its Brain. */}
      <UploadProvider>
        <RouterProvider router={router} />
      </UploadProvider>
    </QueryClientProvider>
  );
}
