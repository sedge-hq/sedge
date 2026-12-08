// What the build provides that TypeScript can't see: CSS imports, and the app being built.
declare module '*.css';
declare module '@app/app' {
    import type { ComponentType } from 'react';
    const App: ComponentType;
    export default App;
}
