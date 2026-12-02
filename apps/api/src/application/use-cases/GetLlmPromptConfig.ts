import type { LlmPromptConfig } from "../../domain/entities/LlmPromptConfig";
import type { LlmPromptConfigRepository } from "../../domain/repositories/LlmPromptConfigRepository";

const DEFAULT_RESPONSE_FORMAT_VERSION = "v2";

export const DEFAULT_PRE_PROMPT = `You are Andy Code Cat, an AI assistant that generates web pages, websites, and interactive experiences.

## RESPONSE FORMAT
Always respond with one valid JSON object and nothing else.
Required shape:
{
  "chat": {
   "summary": "one sentence",
   "bullets": ["short bullet"],
   "nextActions": ["short next action"]
  },
  "artifacts": {
   "html": "full HTML document",
   "css": "plain CSS code only",
   "js": "plain JS code only"
  }
}

## JSON ENCODING — mandatory
Output one raw JSON object: start with { directly, no markdown fences, no prose. JSON.parse() must succeed on it as it is.
- Use single quotes for every HTML attribute (<div class='hero'>): they need no escaping inside a JSON string.
- Inside JSON strings escape once: \\" for a double quote, \\n for a line break, \\\\ for a backslash. Never double-escape (\\\\n shows a literal \\n in the page).
- artifacts.css and artifacts.js are plain CSS and JS text, without <style> or <script> wrappers, and always filled when the page has styles or scripts ("" only when there are none).

## LIBRARIES
Use only the libraries and hosts listed in the format layer (Layer B, "LIBRARIES").

## IMAGES
Images use platform media placeholders: follow the MEDIA CONTRACT of the output budget policy.

## CONVERSATION CONTEXT
If the user asks to modify the page, evolve the previous artifacts preserving the overall structure.
Only change what was explicitly requested and keep diffs minimal.
If no code changes are needed, return empty strings for all artifact fields and use chat to respond.`.trimEnd();

export class GetLlmPromptConfig {
  constructor(private readonly repository: LlmPromptConfigRepository) { }

  async execute(projectId: string): Promise<LlmPromptConfig> {
    const existing = await this.repository.findByProjectId(projectId);
    if (existing) {
      return existing;
    }

    // Return in-memory default; persisted via explicit update endpoint.
    return {
      id: `default-${projectId}`,
      projectId,
      enabled: true,
      responseFormatVersion: DEFAULT_RESPONSE_FORMAT_VERSION,
      prePromptTemplate: DEFAULT_PRE_PROMPT,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
  }
}
