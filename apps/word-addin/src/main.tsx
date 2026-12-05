import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { App } from "./App";
import { bootstrapOffice } from "./lib/office";
import "./styles.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

async function mount() {
  const { isWordHost } = await bootstrapOffice();
  const container = document.getElementById("root");
  if (!container) return;

  createRoot(container).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App isWordHost={isWordHost} />
        <Toaster position="bottom-center" richColors closeButton />
      </QueryClientProvider>
    </StrictMode>
  );
}

void mount();
