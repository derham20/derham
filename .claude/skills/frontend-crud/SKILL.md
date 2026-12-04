---
name: frontend-crud
description: Connect a backend CRUD resource (apps/server) to the React client in apps/client — typed actions, React Query hooks, and UI states — or move an existing mocked domain onto the real API. Use after backend-crud, or when asked to "hook up X to the backend", "replace the mock for X", or "show X in the UI".
---

# Frontend CRUD (apps/client)

Read `apps/client/AGENTS.md` and `apps/client/DESIGN.md` first. This skill only covers the data wiring. Do the backend first with **backend-crud**.

Reference files: `src/actions/api.ts` (the `api` client), `src/actions/policies.ts` + `src/actions/hooks/use-policies.ts` (action and hook shape; still mocked).

## How the client reaches the backend

`api.get/post/patch/delete` in `src/actions/api.ts`:
- calls `VITE_API_BASE_URL` (default `http://localhost:8000`, baked in at build time) with `credentials: "include"`;
- returns parsed JSON (or `undefined` for 204);
- on failure throws `Error(JSON.stringify({ error: { message, code } }))`, which is the same shape as `mockError`. Show the message with `extractErrorMessage(error)`. FastAPI `detail` strings and 422 lists are already flattened into `message`.

If you get a CORS error, the page's origin is missing from `CORS_ORIGINS` in the root `.env`.

## Steps

### 1. Types + actions: `src/actions/<domain>.ts`

Mirror the backend Pydantic schemas exactly: snake_case fields, `id: number` (BIGINT), datetimes and `Decimal`s as `string`.

```ts
import { api } from "./api";

export interface Invoice {
  id: number;
  user_id: number;
  title: string;
  amount: string;        // Decimal comes over JSON as a string; don't parseFloat money
  created_at: string;
  updated_at: string;
}

export interface InvoiceCreate {
  user_id: number;
  title: string;
  amount: string;
}

export type InvoiceUpdate = Partial<Pick<InvoiceCreate, "title" | "amount">>;

export interface InvoicesListParams {
  limit?: number;
  offset?: number;
}

export const invoiceActions = {
  list: (params: InvoicesListParams = {}) =>
    api.get<Invoice[]>(`/invoices?${new URLSearchParams(
      Object.entries(params).map(([k, v]) => [k, String(v)])
    )}`),
  get: (id: number) => api.get<Invoice>(`/invoices/${id}`),
  create: (data: InvoiceCreate) => api.post<Invoice>("/invoices", data),
  update: (id: number, data: InvoiceUpdate) => api.patch<Invoice>(`/invoices/${id}`, data),
  remove: (id: number) => api.delete(`/invoices/${id}`),
};
```

These types are the single source of truth. Components import them from here and never redeclare them.

**Moving a mocked domain to the real API:** keep the action names and signatures, replace each `mock(...)` body with the matching `api.*` call, and delete the mock data it no longer uses from `mock-data.ts`. Hooks and components then work unchanged. If the mock's types differ from the backend schema, the backend wins: fix the types and follow the `tsc` errors.

### 2. Hooks: `src/actions/hooks/use-<domain>.ts`

```ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { extractErrorMessage } from "../api";
import { invoiceActions, type InvoiceCreate, type InvoiceUpdate, type InvoicesListParams } from "../invoices";

export const invoiceKeys = {
  all: ["invoices"] as const,
  lists: () => [...invoiceKeys.all, "list"] as const,
  list: (params?: InvoicesListParams) => [...invoiceKeys.lists(), params] as const,
  detail: (id: number) => [...invoiceKeys.all, "detail", id] as const,
};

export function useInvoices(params?: InvoicesListParams) {
  return useQuery({ queryKey: invoiceKeys.list(params), queryFn: () => invoiceActions.list(params) });
}

export function useInvoice(id: number) {
  return useQuery({ queryKey: invoiceKeys.detail(id), queryFn: () => invoiceActions.get(id), enabled: !!id });
}

export function useCreateInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: InvoiceCreate) => invoiceActions.create(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: invoiceKeys.lists() });
      toast.success("Invoice created");
    },
    onError: (e) => toast.error(extractErrorMessage(e)),
  });
}

export function useUpdateInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: InvoiceUpdate }) => invoiceActions.update(id, data),
    onSuccess: (inv) => {
      qc.invalidateQueries({ queryKey: invoiceKeys.detail(inv.id) });
      qc.invalidateQueries({ queryKey: invoiceKeys.lists() });
    },
    onError: (e) => toast.error(extractErrorMessage(e)),
  });
}

export function useDeleteInvoice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => invoiceActions.remove(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: invoiceKeys.all }),
    onError: (e) => toast.error(extractErrorMessage(e)),
  });
}
```

A 409 from the backend (duplicate or FK conflict) arrives as a normal error toast. Use `getVersionConflict` only when the endpoint returns `extra_details.current_version`.

### 3. UI: `src/components/<domain>/` + a route in `src/routes/(app)/`

Every query renders all four states (AGENTS.md rule):

```tsx
const { data, isPending, isError, refetch } = useInvoices();
if (isPending) return <Skeleton />;                       // loading
if (isError) return <ErrorState onRetry={() => refetch()} />; // error + retry
if (!data.length) return <EmptyState />;                  // empty
return <List items={data} />;                             // data
```

- Use the existing primitives from `src/components/ui` (Button, Dialog, Input, Select, Tooltip, `useConfirm` for deletes). Use Phosphor icons only.
- Disable buttons while a mutation is pending (`mutation.isPending`). Anything unavailable gets `disabled` plus a tooltip that says why.
- Forms: mirror the backend limits (`min_length`, `max_length`, `ge`) on the inputs so users see errors before the round trip. The backend 422 remains the source of truth.
- Never render a field the backend didn't return.
- Routes are file-based. `src/routeTree.gen.ts` regenerates itself, so never edit it.

## Verify

```sh
cd apps/client && pnpm exec tsc --noEmit && pnpm exec vite build
docker compose up --build   # repo root; open http://localhost:3001 and click through create/edit/delete
```

No frontend tests (AGENTS.md). `tsc` + `vite build` are the gate.

## Checklist

- [ ] Types match the backend `*Out` / `*Create` / `*Update` schemas field for field
- [ ] Actions use `api.*`, with no `mock()` left for this domain
- [ ] Key factory + invalidation on every mutation
- [ ] Loading / error-with-retry / empty / data states
- [ ] No dead buttons; pending mutations disable their trigger
- [ ] `tsc` and `vite build` pass
