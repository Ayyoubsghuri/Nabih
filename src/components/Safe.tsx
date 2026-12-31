import { Component, type ReactNode } from "react";
import { RotateCcw } from "lucide-react";

/** An error in one part of the page: this part says it and can be shown again. Without it React takes the whole page away. */
export class Safe extends Component<{ what?: string; children: ReactNode }, { error: string; at: number }> {
  state = { error: "", at: 0 };
  static getDerivedStateFromError = (e: unknown) => ({ error: e instanceof Error ? e.message : String(e) || "unknown error" });
  render() {
    const { error, at } = this.state;
    if (!error) return <div key={at} className="contents">{this.props.children}</div>;
    return (
      <div role="alert" className="flex h-full min-h-32 w-full flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-foreground">
        <p className="font-display text-base font-semibold">{this.props.what ?? "Nabih"} could not be shown</p>
        <p className="max-w-md break-words text-xs text-muted-foreground">{error.slice(0, 300)}</p>
        <button type="button" onClick={() => this.setState({ error: "", at: at + 1 })} className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-background hover:opacity-90"><RotateCcw className="h-3.5 w-3.5" />Show it again</button>
        {!this.props.what && <button type="button" onClick={() => window.location.reload()} className="cursor-pointer text-xs text-muted-foreground underline">Load Nabih again</button>}
      </div>
    );
  }
}
