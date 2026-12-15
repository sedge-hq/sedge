// Opening an Ask sedge conversation from history while its place's panel is still working in it:
// its app, dashboard or workflow opens with Ask sedge beside it, carrying on there. (Otherwise it
// opens as a chat of its own, tabs.ts.) Loaded on demand from tabs.ts, so the tabs
// don't import the screens.
import { type AskPlace, placeKey } from './ask-places';
import { askAboutApp } from './screens/app-screen';
import { askAboutDashboard } from './screens/dashboard';
import { adoptAsk } from './screens/workflow-chat';
import { openWorkflow, showWorkflowPane } from './screens/workflows';
import { screen } from './shell';

export async function openAsk(place: AskPlace, file: string) {
    if (place.kind === 'app') askAboutApp(place.name);
    else if (place.kind === 'dashboard') askAboutDashboard(place.name);
    else {
        screen.set('workflows');
        if (place.name) openWorkflow(place.name);
        showWorkflowPane('chat');
    }
    await adoptAsk(placeKey(place), file);
}
