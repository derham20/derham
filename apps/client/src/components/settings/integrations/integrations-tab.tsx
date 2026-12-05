import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "@/lib/dates";
import {
  ArrowCounterClockwiseIcon,
  LinkSimpleIcon,
  PlugsConnectedIcon,
  WebhooksLogoIcon,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Chip, type ChipColor } from "@/components/base/badges/chip";
import {
  Table,
  TableHeader,
  TableColumn,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/base/table/table";
import { Pagination } from "@/components/base/pagination/pagination";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { organizationsActions } from "@/actions/organizations";
import { WEBHOOK_EVENTS, type Integration } from "@/actions/integrations";
import {
  useConnectHubspot,
  useConnectWebhook,
  useDisconnectHubspot,
  useDisconnectWebhook,
  useIntegrationLogs,
  useIntegrations,
} from "@/actions/hooks/use-integrations";
import { TableSkeleton } from "@/components/base/skeleton/presets";
import { Skeleton } from "@/components/base/skeleton/skeleton";

const EVENT_LABELS: Record<string, string> = {
  "contract.approved": "Contract approved",
  "compliance.completed": "Compliance check completed",
};

const STATUS_STYLES: Record<string, string> = {
  connected: "bg-green-500/10 text-green-700",
  disconnected: "bg-muted text-muted-foreground",
  error: "bg-destructive/10 text-destructive",
};

const LOG_PAGE_SIZE = 10;

const LOG_STATUS_CHIP: Record<string, ChipColor> = {
  success: "lime",
  retrying: "yellow",
  failed: "rose",
};

function StatusPill({ status }: { status: string }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_STYLES[status] || STATUS_STYLES.disconnected}`}>
      {status}
    </span>
  );
}

function WebhookCard({ integration, isAdmin }: { integration?: Integration; isAdmin: boolean }) {
  const connected = integration?.status === "connected" || integration?.status === "error";
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [events, setEvents] = useState<string[]>([...WEBHOOK_EVENTS]);
  const connect = useConnectWebhook();
  const disconnect = useDisconnectWebhook();

  const toggleEvent = (event: string) => {
    setEvents((prev) => (prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event]));
  };

  return (
    <div className="p-5 border rounded-xl shadow-island bg-card">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <WebhooksLogoIcon className="size-5 text-primary" />
          <h4 className="font-semibold">Generic Webhook</h4>
        </div>
        {integration && <StatusPill status={integration.status} />}
      </div>

      {connected ? (
        <div className="space-y-3">
          <div>
            <Label className="text-xs text-muted-foreground">Endpoint</Label>
            <p className="text-sm font-mono truncate">{integration!.config.url}</p>
          </div>
          <div>
            <Label className="text-xs text-muted-foreground">Subscribed events</Label>
            <p className="text-sm">{(integration!.config.events || []).join(", ") || "None"}</p>
          </div>
          {integration!.last_synced_at && (
            <p className="text-xs text-muted-foreground">
              Last delivery: {format(new Date(integration!.last_synced_at), "MMM d, h:mm a")}
            </p>
          )}
          {integration!.error && (
            <p className="text-xs text-destructive">{integration!.error}</p>
          )}
          {isAdmin && (
            <Button
              variant="outline"
              size="sm"
              disabled={disconnect.isPending}
              onClick={() => disconnect.mutate()}
            >
              Disconnect
            </Button>
          )}
        </div>
      ) : isAdmin ? (
        <div className="space-y-3">
          <div>
            <Label className="mb-1 block">Endpoint URL</Label>
            <Input
              placeholder="https://your-app.example.com/webhooks/derham"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>
          <div>
            <Label className="mb-1 block">Signing secret</Label>
            <Input
              type="password"
              placeholder="Shared secret to verify X-Derham-Signature"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="block">Events</Label>
            {WEBHOOK_EVENTS.map((event) => (
              <label key={event} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={events.includes(event)}
                  onCheckedChange={() => toggleEvent(event)}
                />
                {EVENT_LABELS[event] || event}
              </label>
            ))}
          </div>
          <Button
            disabled={!url || !secret || events.length === 0 || connect.isPending}
            onClick={() => connect.mutate({ url, events, secret })}
          >
            {connect.isPending ? "Connecting…" : "Connect webhook"}
          </Button>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Not connected — Owner role required to connect.</p>
      )}
    </div>
  );
}

function HubspotCard({ integration, isAdmin }: { integration?: Integration; isAdmin: boolean }) {
  const connected = integration?.status === "connected" || integration?.status === "error";
  const connect = useConnectHubspot();
  const disconnect = useDisconnectHubspot();

  return (
    <div className="p-5 border rounded-xl shadow-island bg-card">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <PlugsConnectedIcon className="size-5 text-primary" />
          <h4 className="font-semibold">HubSpot</h4>
        </div>
        {integration && <StatusPill status={integration.status} />}
      </div>

      {connected ? (
        <div className="space-y-3">
          {integration!.last_synced_at && (
            <p className="text-xs text-muted-foreground">
              Last sync: {format(new Date(integration!.last_synced_at), "MMM d, h:mm a")}
            </p>
          )}
          {integration!.error && <p className="text-xs text-destructive">{integration!.error}</p>}
          {isAdmin && (
            <Button variant="outline" size="sm" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>
              Disconnect
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">
            Push approved contracts and compliance summaries as HubSpot deals.
          </p>
          <Button
            disabled={!isAdmin || connect.isPending}
            title={!isAdmin ? "Owner role required" : undefined}
            onClick={() => connect.mutate()}
          >
            <LinkSimpleIcon className="size-4" />
            {connect.isPending ? "Redirecting…" : "Connect HubSpot"}
          </Button>
        </div>
      )}
    </div>
  );
}

function SyncLogTable() {
  const { data: logs, isLoading, error, refetch } = useIntegrationLogs();
  const [page, setPage] = useState(1);

  if (isLoading) {
    return (
      <TableSkeleton label="Loading delivery log" rows={3} columns={5} />
    );
  }

  if (error) {
    return (
      <div className="text-center py-6">
        <p className="text-sm text-muted-foreground mb-3">Couldn't load the delivery log.</p>
        <Button variant="outline" size="sm" onClick={() => refetch()}>
          <ArrowCounterClockwiseIcon className="size-4" />
          Retry
        </Button>
      </div>
    );
  }

  if (!logs?.length) {
    return <p className="text-sm text-muted-foreground py-4">No delivery attempts yet.</p>;
  }

  const totalPages = Math.max(1, Math.ceil(logs.length / LOG_PAGE_SIZE));
  const current = Math.min(page, totalPages);

  return (
    <>
      <Table aria-label="Delivery log" size="sm">
        <TableHeader>
          <TableColumn isRowHeader>Provider</TableColumn>
          <TableColumn>Event</TableColumn>
          <TableColumn>Status</TableColumn>
          <TableColumn>Attempt</TableColumn>
          <TableColumn>When</TableColumn>
        </TableHeader>
        <TableBody items={logs.slice((current - 1) * LOG_PAGE_SIZE, current * LOG_PAGE_SIZE)}>
          {(entry) => (
            <TableRow id={entry.id}>
              <TableCell className="capitalize">{entry.provider}</TableCell>
              <TableCell>{entry.event_type}</TableCell>
              <TableCell>
                <Chip color={LOG_STATUS_CHIP[entry.status] ?? "gray"} className="capitalize">
                  {entry.status}
                </Chip>
              </TableCell>
              <TableCell className="tabular-nums text-muted-foreground">{entry.attempt}</TableCell>
              <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                {format(new Date(entry.created_at), "MMM d, h:mm a")}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <Pagination
        page={current}
        totalPages={totalPages}
        onChange={setPage}
        aria-label="Delivery log pages"
        className="mt-4"
      />
    </>
  );
}

export function IntegrationsTab() {
  const { data: org } = useQuery({
    queryKey: ["org", "me"],
    queryFn: organizationsActions.getMyOrg,
  });
  const isAdmin = org?.role === "owner";
  const { data: integrations, isLoading, error, refetch } = useIntegrations();

  const webhookIntegration = integrations?.find((i) => i.provider === "webhook");
  const hubspotIntegration = integrations?.find((i) => i.provider === "hubspot");

  return (
    <div className="space-y-6">
      {isLoading && (
        <div role="status" aria-busy="true" aria-label="Loading integrations" className="space-y-6">
          <Skeleton className="h-44 rounded-2xl" />
          <Skeleton className="h-44 rounded-2xl" />
        </div>
      )}

      {!isLoading && error && (
        <div className="text-center py-8">
          <p className="text-sm text-muted-foreground mb-3">Couldn't load integrations.</p>
          <Button variant="outline" onClick={() => refetch()}>
            <ArrowCounterClockwiseIcon className="size-4" />
            Retry
          </Button>
        </div>
      )}

      {!isLoading && !error && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <WebhookCard integration={webhookIntegration} isAdmin={isAdmin} />
            <HubspotCard integration={hubspotIntegration} isAdmin={isAdmin} />
          </div>

          <div className="p-5 border rounded-xl shadow-island bg-card">
            <h4 className="font-semibold mb-4">Delivery log</h4>
            <SyncLogTable />
          </div>
        </>
      )}
    </div>
  );
}
