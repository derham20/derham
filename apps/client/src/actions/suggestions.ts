import { mock } from "./mock-data";

export interface SuggestionTag {
  name: string;
}

export interface ClauseSuggestion {
  title: string;
  action: string;
  tags: SuggestionTag[];
  body: string;
  relevance_score: number;
}

export interface SuggestionsResponse {
  suggestions: ClauseSuggestion[];
  paragraph?: string;
}

export interface SuggestionsRequest {
  content: string;
  query?: string;
}

export type SuggestionStreamItem =
  | { type: "paragraph"; text: string }
  | { type: "suggestion"; suggestion: ClauseSuggestion }
  | { type: "error"; message: string };

const MOCK_SUGGESTIONS: ClauseSuggestion[] = [
  {
    title: "Add a data-protection clause",
    action: "add",
    tags: [{ name: "privacy" }],
    body: "## Data Protection\nEach party shall process personal data in accordance with applicable data-protection law.",
    relevance_score: 0.9,
  },
  {
    title: "Cap payment terms at 60 days",
    action: "edit",
    tags: [{ name: "payment" }],
    body: "The Client shall pay each invoice within sixty (60) days of receipt.",
    relevance_score: 0.8,
  },
];

const MOCK_PARAGRAPH = "Mock suggestions: the frontend is running without a backend.";

export const suggestionsActions = {
  async generateSuggestions(
    _content: string,
    _query?: string
  ): Promise<SuggestionsResponse> {
    return mock({ suggestions: MOCK_SUGGESTIONS, paragraph: MOCK_PARAGRAPH }, 600);
  },

  async *streamSuggestions(
    _content: string,
    _query?: string
  ): AsyncGenerator<SuggestionStreamItem> {
    yield await mock({ type: "paragraph" as const, text: MOCK_PARAGRAPH }, 300);
    for (const suggestion of MOCK_SUGGESTIONS) {
      yield await mock({ type: "suggestion" as const, suggestion }, 400);
    }
  },
};
