import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Models sedge downloaded to run on this computer. The daemon keeps them (files, and a llama.cpp
 * server it runs on a loopback port) and writes down here what there is; everything that talks to
 * models (the TUI, the app's chats, the daemon's own runs) reads it and offers them as one more
 * provider. pi's own files stay as they are: the models only answer while sedge runs.
 */
export const LOCAL_PROVIDER = 'sedge-local';

export interface LocalModel {
    /** What pi and the server call it: `Qwen3.5-9B-Q4_K_M`. */
    readonly id: string;
    /** For people: `Qwen3.5 9B`. */
    readonly name: string;
    readonly repo: string;
    readonly quant: string;
    /** Its files, inside the models folder; the first is what the server is given. */
    readonly files: ReadonlyArray<string>;
    /** The part that reads pictures, when it has one. */
    readonly vision?: string | undefined;
    /** Bytes on disk, with the vision part. */
    readonly size: number;
    /** Tokens of context it's run with. */
    readonly context: number;
    readonly tools: boolean;
    readonly thinking: boolean;
    /** Tokens a second, measured once after the download. */
    readonly speed?: number | undefined;
}

export interface LocalModels {
    /** The loopback port its server listens on. */
    readonly port: number;
    /** What the server asks of a request, so a web page can't use it. */
    readonly key: string;
    readonly models: ReadonlyArray<LocalModel>;
}

export const localModelsDir = (home: string) => join(home, 'models');
export const localModelsFile = (home: string) => join(localModelsDir(home), 'models.json');

export const readLocalModels = (home: string): LocalModels | undefined => {
    try {
        const found = JSON.parse(readFileSync(localModelsFile(home), 'utf8')) as LocalModels;
        return Array.isArray(found.models) && found.port ? found : undefined;
    } catch {
        return undefined;
    }
};

/** The models as a provider for pi's `registerProvider`; undefined when there are none. */
export const localProvider = (local: LocalModels | undefined) =>
    local && local.models.length > 0
        ? {
              name: 'On this computer',
              baseUrl: `http://127.0.0.1:${local.port}/v1`,
              apiKey: local.key,
              api: 'openai-completions' as const,
              models: local.models.map((model) => ({
                  id: model.id,
                  name: model.name,
                  reasoning: model.thinking,
                  // The template turns thinking on or off; it has no levels between.
                  ...(model.thinking && {
                      thinkingLevelMap: {
                          off: 'off',
                          minimal: null,
                          low: null,
                          medium: 'medium',
                          high: null,
                          xhigh: null,
                      },
                  }),
                  input: (model.vision ? ['text', 'image'] : ['text']) as Array<'text' | 'image'>,
                  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
                  contextWindow: model.context,
                  maxTokens: Math.min(model.context, 16_384),
                  compat: {
                      supportsStore: false,
                      supportsDeveloperRole: false,
                      supportsReasoningEffort: false,
                      supportsUsageInStreaming: true,
                      supportsStrictMode: false,
                      maxTokensField: 'max_tokens' as const,
                      ...(model.thinking && { thinkingFormat: 'qwen-chat-template' as const }),
                  },
              })),
          }
        : undefined;
