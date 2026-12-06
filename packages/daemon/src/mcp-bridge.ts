import type { AgentMcp } from '@sedge-hq/agent';
import type { McpServers } from '@sedge-hq/kit';
import { Context, Deferred, Effect, Layer } from 'effect';

/** How long a kind's MCP call waits for the agent (and its servers) to start. */
const STARTING = '2 minutes';

/**
 * The agent's MCP servers, for channels and signals (`kit.mcp`). Connections start before the
 * agent, which needs them, so the agent is attached here once it's up; a call made before then
 * waits for it.
 */
export class McpBridge extends Context.Service<
    McpBridge,
    {
        readonly attach: (mcp: AgentMcp) => Effect.Effect<void>;
        /** The servers as a kind sees them. */
        readonly forKinds: McpServers;
        /** Connects mcp.json's servers again (one was added or removed); how each is doing. */
        readonly reload: () => Promise<
            ReadonlyArray<{ readonly name: string; readonly status: string }>
        >;
    }
>()('sedge/daemon/McpBridge') {
    static readonly layer = Layer.effect(
        McpBridge,
        Effect.gen(function* () {
            const agent = yield* Deferred.make<AgentMcp>();
            const use = <A>(work: (mcp: AgentMcp) => Effect.Effect<A, { message: string }>) =>
                Effect.runPromise(
                    Deferred.await(agent).pipe(
                        Effect.timeoutOrElse({
                            duration: STARTING,
                            orElse: () =>
                                Effect.fail({ message: "sedge's agent hasn't started yet." }),
                        }),
                        Effect.flatMap(work),
                        Effect.mapError((error) => new Error(error.message)),
                    ),
                );
            return McpBridge.of({
                attach: (mcp) => Deferred.succeed(agent, mcp).pipe(Effect.asVoid),
                reload: () => use((mcp) => mcp.reload),
                forKinds: {
                    servers: () => use((mcp) => mcp.servers),
                    tools: (server) => use((mcp) => mcp.tools(server)),
                    call: (server, tool, args) => use((mcp) => mcp.call(server, tool, args)),
                    read: (server, uri) => use((mcp) => mcp.read(server, uri)),
                },
            });
        }),
    );
}
