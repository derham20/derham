import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { extractErrorMessage } from "../api";
import { chatActions } from "../chat";

export const chatKeys = {
  all: ["chat"] as const,
  sessions: () => [...chatKeys.all, "sessions"] as const,
  session: (id: string) => [...chatKeys.all, "session", id] as const,
};

// The user's saved conversations, most recently active first.
export function useChatSessions() {
  return useQuery({
    queryKey: chatKeys.sessions(),
    queryFn: () => chatActions.listSessions(),
  });
}

// One conversation with its messages. Off while there is none to load.
export function useChatSession(id?: string) {
  return useQuery({
    queryKey: chatKeys.session(id ?? ""),
    queryFn: () => chatActions.getSession(id!),
    enabled: !!id,
    retry: false,
  });
}

export function useDeleteChatSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => chatActions.deleteSession(id),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: chatKeys.session(id) });
      queryClient.invalidateQueries({ queryKey: chatKeys.sessions() });
      toast.success("Conversation deleted");
    },
    onError: (error) => toast.error(extractErrorMessage(error)),
  });
}
