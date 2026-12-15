type Update = {
    readonly id: string;
    readonly kind: string;
    readonly thread: string;
    readonly text: string;
    readonly createdAt: number;
    readonly alert?: string | undefined;
    readonly alertSummary?: string | undefined;
};

/** The user's Inbox combines incoming work with alerts for them. Never put an alert
 * in the agent's work queue, even when displaying it after restarting the app. */
export function inboxActivity<T extends { readonly createdAt: number }>(
    events: readonly T[],
    messages: readonly Update[],
    limit: number,
) {
    const alerts = messages.flatMap((m) =>
        m.kind === 'message' && m.alert
            ? [
                  {
                      id: 'alert:' + m.id,
                      thread: m.thread,
                      source: m.alert,
                      prompt: m.alertSummary ? m.text + '\nEvent · ' + m.alertSummary : m.text,
                      // Lead with what changed. The user may have written the same
                      // alert for an outage and recovery, and short rows truncate it.
                      preview: m.alertSummary ? m.alertSummary + ' · ' + m.text : m.text,
                      status: 'alert',
                      createdAt: m.createdAt,
                      finishedAt: null,
                      result: null,
                      error: null,
                      label: null,
                  },
              ]
            : [],
    );
    return [...alerts, ...events].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
}
