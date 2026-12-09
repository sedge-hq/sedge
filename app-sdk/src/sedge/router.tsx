// TanStack Router for an app's screens. A page has no address of its own (it's in a web view), so
// routes live in the #: `#/posts/7`, with back and forward working.
import {
    type AnyRoute,
    createHashHistory,
    createRouter,
    RouterProvider,
} from '@tanstack/react-router';

/** A router over `routeTree` that keeps its place in the page's #. */
export function createAppRouter(routeTree: AnyRoute) {
    return createRouter({ routeTree, history: createHashHistory() } as Parameters<
        typeof createRouter
    >[0]);
}

export { RouterProvider };
