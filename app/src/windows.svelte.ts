// People's pages in browser windows of their own. A page says where it is (server/agent.js): so a window goes on where the pane was and
// the other way round, and after the lens was loaded again it knows the windows that are still open.
export class PeopleWindows {
    open: Record<string, Window> = $state.raw({});
    /** Where each page is, in a pane or a window. Nothing is drawn because of it. */
    private readonly at = new Map<string, string>();
    private readonly beat: ReturnType<typeof setInterval>;
    /** `address`: of a person's page, at the place it was seen last; undefined for somebody who isn't on the stage. */
    constructor(private readonly address: (key: string, at?: string) => string | undefined) { addEventListener('message', this.hear); this.beat = setInterval(this.look, 300); }
    /** The windows stay open, only nobody listens any more. */
    stop() { removeEventListener('message', this.hear); clearInterval(this.beat); }
    here(key: string) { return this.address(key, this.at.get(key)); }
    /** Opens or shows somebody's window. Only from a click; false when the browser opened none. */
    show(key: string, width = 520, height = 860) {
        if (this.open[key]) { this.open[key].focus(); return true; }
        const w = window.open(this.here(key), `lens-window:${key}:${location.origin}`, `popup,width=${width},height=${height}`); if (w) this.open = { ...this.open, [key]: w };
        return !!w;
    }
    close(key: string) { this.open[key]?.close(); this.open = Object.fromEntries(Object.entries(this.open).filter(([k]) => k !== key)); }
    private readonly look = () => { const left = Object.entries(this.open).filter(([, w]) => !w.closed); if (left.length < Object.keys(this.open).length) this.open = Object.fromEntries(left); };
    private readonly hear = (e: MessageEvent) => {
        const m = e.data as { lens?: unknown; key?: unknown; own?: unknown; at?: unknown } | null, w = e.source as Window | null; if (m?.lens !== 'page' || typeof m.key !== 'string' || typeof m.at !== 'string' || !w) return;
        const address = this.address(m.key); if (!address || new URL(address).origin !== e.origin) return;
        this.at.set(m.key, m.at); if (m.own && !w.closed && this.open[m.key] !== w) this.open = { ...this.open, [m.key]: w };
    };
}
